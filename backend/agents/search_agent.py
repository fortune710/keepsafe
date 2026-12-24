from __future__ import annotations

from datetime import datetime
import json
from typing import Any, Awaitable, Callable, Dict, List, Optional

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.tools import tool
from pydantic import BaseModel
from utils.logging import Logger

from models import FriendSummary, SearchResult
from services.twelvelabs_ingestion import TwelveLabsClient
from config import settings
from database.tables import DatabaseTables
from agents.model_factory import AgentModel, ModelProvider
from config.pinecone_client import get_embedding_index
from config.supabase_client import get_supabase_client
from utils.datetime_utils import iso_to_unix_epoch


logger = Logger("SearchAgent")

StreamCallback = Callable[[Dict[str, Any]], Awaitable[None]]


@tool("route_search", description="Select which internal tools to use for a search query.")
def route_search(use_friends_tool: bool, use_search_tool: bool, use_metadata: bool) -> str:
    """Select which internal tools to activate for a search query."""
    return "ok"


class SearchAgent:
    """
    Gemini-powered search agent that can:
    - fetch a user's friends from Supabase
    - search Pinecone for semantically similar entries
    and then synthesize a user-friendly answer.
    """

    def __init__(self) -> None:
        self._model = AgentModel(ModelProvider.GEMINI).bind_tools([route_search])
        self._embedding_model = TwelveLabsClient(settings.TWELVELABS_API_KEY)
        self._pinecone_index = get_embedding_index()
        self._supabase = get_supabase_client()

    async def _decide_tools(self, query: str) -> Dict[str, bool]:
        """
        Ask Gemini which tools to use for a given query.
        The model must respond with strict JSON, e.g.:
        {
          "use_friends_tool": true,
          "use_search_tool": true,
          "use_metadata": true
        }
        """
        system_prompt = (
            "You are a routing assistant for a memory search app. "
            "Based on the user's query, decide which tools to use.\n\n"
            "Tools:\n"
            "- friends_tool: fetch the user's friends list (ids, usernames, emails)\n"
            "- search_tool: search Pinecone memories using semantic similarity\n\n"
            "Call the `route_search` tool with keys:\n"
            '{ "use_friends_tool": bool, "use_search_tool": bool, "use_metadata": bool }\n'
            "Do not include any other text."
        )

        messages = [
            SystemMessage(content=system_prompt),
            HumanMessage(content=f"User query: {query}"),
        ]

        try:
            ai_msg = await self._model.ainvoke(messages)
            tool_calls = getattr(ai_msg, "tool_calls", None) or []
            logger.info(
                "Search routing tool calls",
                {"phase": "routing", "tool_calls": tool_calls},
            )

            if tool_calls:
                args = tool_calls[0].get("args") or {}
                return {
                    "use_friends_tool": bool(args.get("use_friends_tool", True)),
                    "use_search_tool": bool(args.get("use_search_tool", True)),
                    "use_metadata": bool(args.get("use_metadata", True)),
                }
        except Exception as e:
            logger.warning(
                "Failed to parse routing tool call; using defaults.",
                {"phase": "routing", "error": str(e)},
            )

        # Sensible defaults: search memories and include metadata; friends optional.
        return {
            "use_friends_tool": True,
            "use_search_tool": True,
            "use_metadata": True,
        }

    async def _get_user_friends(self, user_id: str) -> List[FriendSummary]:
        """
        Fetch all accepted friends for a user and map to FriendSummary.
        """
        supabase = self._supabase

        # 1) Get accepted friendships where user is the requester.
        friendships_resp = (
            supabase.table("friendships")
            .select("user_id, friend_id")
            .or_(f"user_id.eq.{user_id},friend_id.eq.{user_id}")
            .eq("status", "accepted")
            .execute()
        )
        rows = getattr(friendships_resp, "data", None) or []
        friend_ids = []
        for row in rows:
            # If the current user is the requester, the friend is in friend_id
            if row.get("user_id") == user_id:
                friend_ids.append(row.get("friend_id"))
            # If the current user is the recipient, the friend is the requester
            elif row.get("friend_id") == user_id:
                friend_ids.append(row.get("user_id"))
        logger.info("Friend IDs", {"friend_ids": friend_ids})
        if not friend_ids:
            return []

        # 2) Fetch friend profile info.
        profiles_resp = (
            supabase.table("profiles")
            .select("id, username, email, full_name")
            .in_("id", friend_ids)
            .execute()
        )
        profiles_rows = getattr(profiles_resp, "data", None) or []

        friends: List[FriendSummary] = [
            FriendSummary(
                id=row["id"],
                username=row.get("username"),
                email=row.get("email"),
                full_name=row.get("full_name"),
            )
            for row in profiles_rows
        ]

        return friends

    async def _build_pinecone_filter(
        self,
        user_id: str,
        query: str,
        friends: List[FriendSummary],
    ) -> Dict[str, Any]:
        """
        Use Gemini (with the user's friends list as context) to derive a Pinecone
        metadata filter from the natural-language query.

        The filter is expressed in Pinecone's metadata filter syntax, e.g.:
        {
          "type": {"$in": ["photo", "video"]},
          "created_at": {"$gte": "...", "$lte": "..."},
          "shared_with": {"$in": ["friend-id-1", "friend-id-2"]}
        }
        """

        friends_lines = [
            f"{f.id} | {f.username or ''} | {getattr(f, 'full_name', '') or ''} | {f.email or ''}"
            for f in friends
        ]
        friends_block = "\n".join(friends_lines) or "None"

        current_date_time = datetime.now().isoformat()

        system_prompt = (
            "You are a filter extraction assistant for a memory search app.\n"
            "User entries have the following metadata fields in Pinecone:\n"
            "- type: one of 'photo', 'video', 'audio'\n"
            "- created_at: ISO 8601 timestamp string\n"
            "- user_id: owner id\n"
            "- shared_with: list of user ids who can see the entry\n"
            "- is_private: boolean\n"
            "- shared_with_everyone: boolean\n\n"
            "You are given the user's natural language query and a list of their friends "
            "(id, username, full_name, email). Infer any explicit filters the user is asking for.\n\n"
            "Supported filters:\n"
            "- types: which media types to include (photo/video/audio)\n"
            "- friend_ids: entries shared with specific friends (by id)\n"
            "- created_from / created_to: ISO timestamps delimiting a date range\n\n\n"
            "Important:\n"
            "ONLY include the created_from/created_to keys if the user has explicitly mentioned a specific timeline/ date range. (e.g. 'last week', 'last month', 'spring 2021', '2024-01-01', '2024-01-01 to 2024-01-01')\n\n"
            f"For reference, the current date and time is: {current_date_time}\n\n"
            "Return ONLY valid JSON with keys:\n"
            '{\n'
            '  "types": string[] | null,\n'
            '  "friend_ids": string[] | null,\n'
            '  "created_from": string | null,\n'
            '  "created_to": string | null\n'
            '}\n'
            "If a filter is not mentioned, use null. Do not include any other text."
        )

        user_prompt = (
            f"User query: {query}\n\n"
            f"Friends (id | username | full_name | email):\n{friends_block}\n"
        )

        class FilterConfig(BaseModel):
            types: Optional[List[str]] = None
            friend_ids: Optional[List[str]] = None
            created_from: Optional[str] = None
            created_to: Optional[str] = None

        structured_model = self._model.with_structured_output(
            schema=FilterConfig.model_json_schema(), method="json_schema"
        )

        try:
            cfg = await structured_model.ainvoke(
                [
                    SystemMessage(content=system_prompt),
                    HumanMessage(content=user_prompt),
                ]
            )
            if isinstance(cfg, FilterConfig):
                cfg = cfg.model_dump()
            logger.info(
                "Filter extraction structured output",
                {"phase": "filters", "structured": cfg},
            )
        except Exception as e:
            logger.warning(
                "Failed to parse filter JSON; using no filters.",
                {"phase": "filters", "error": str(e)},
            )
            return {}

        pinecone_filter: Dict[str, Any] = {}

        # Types -> metadata.type $in [...]
        types = cfg.get("types") or []
        if isinstance(types, list):
            normalized_types = [
                t for t in types if t in {"photo", "video", "audio"}
            ]
            if normalized_types:
                pinecone_filter["type"] = {"$in": normalized_types}

        # Date range -> metadata.created_at_epoch with $gte/$lte (numeric Unix epoch)
        created_from = cfg.get("created_from") or None
        created_to = cfg.get("created_to") or None
        if created_from or created_to:
            date_filter: Dict[str, Any] = {}
            if created_from:
                epoch_from = iso_to_unix_epoch(created_from)
                if epoch_from is not None:
                    date_filter["$gte"] = epoch_from
            if created_to:
                epoch_to = iso_to_unix_epoch(created_to)
                if epoch_to is not None:
                    date_filter["$lte"] = epoch_to
            if date_filter:
                pinecone_filter["created_at_epoch"] = date_filter

        # Friend ids -> metadata.shared_with $in [...]
        friend_ids = cfg.get("friend_ids") or []
        if isinstance(friend_ids, list) and friend_ids:
            pinecone_filter["shared_with"] = {"$in": friend_ids}

        logger.debug(
            "Derived Pinecone filter",
            {"phase": "filters", "pinecone_filter": pinecone_filter},
        )
        return pinecone_filter

    async def _search_pinecone(
        self,
        query: str,
        user_id: str,
        filters: Optional[Dict[str, Any]] = None,
        use_metadata: bool = True,
        top_k: int = 10,
    ) -> List[SearchResult]:
        """
        Search Pinecone for entries semantically similar to the query.
        Filters to entries visible to the given user.
        """
        embedding = await self._embedding_model.aembed_query(query)
        if not embedding:
            return []

        index = self._pinecone_index

        # Query with optional metadata filters; still enforce visibility rules in Python.
        query_kwargs: Dict[str, Any] = {
            "vector": embedding,
            "top_k": min(top_k * 5, 1000),
            "include_metadata": True,
        }
        visibility = {"$or": [
            {"user_id": {"$eq": user_id}},
            {"shared_with": {"$in": [user_id]}},
            {"shared_with_everyone": {"$eq": True}},
        ]}
        query_kwargs["filter"] = {"$and": [visibility, filters]} if filters else visibility

        response = index.query(**query_kwargs)

        matches = getattr(response, "matches", None) or []
        results: List[SearchResult] = []
        ids = list(dict.fromkeys(str((getattr(m, "metadata", {}) or {}).get("entry_id")) for m in matches
                                if (getattr(m, "metadata", {}) or {}).get("entry_id")))
        if not ids:
            return results
        rows = (self._supabase.table(DatabaseTables.VISIBLE_ENTRIES.value).select("*")
                .in_("id", ids).execute()).data or []
        current = {str(row["id"]): row for row in rows}
        seen = set()
        for match in matches:
            metadata = getattr(match, "metadata", {}) or {}
            entry_id = str(metadata.get("entry_id") or "")
            entry = current.get(entry_id)
            if not entry or entry_id in seen or entry.get("queue_status") != "complete":
                continue
            if metadata.get("ingestion_revision") != entry.get("ingestion_revision"):
                continue
            if not metadata.get("embedding_task_id") or metadata.get("embedding_task_id") != entry.get("embedding_task_id"):
                continue
            owner_id = entry.get("user_id")
            if not (owner_id == user_id or (not entry.get("is_private") and
                    (entry.get("shared_with_everyone") or user_id in (entry.get("shared_with") or [])))):
                continue
            seen.add(entry_id)
            results.append(SearchResult(
                entry_id=entry_id, user_id=owner_id, type=entry.get("type"),
                content_url=entry.get("content_url"), attachments=entry.get("attachments") or [],
                created_at=entry.get("created_at"), description=entry.get("text_content"),
            ))
            if len(results) >= top_k:
                break

        return results

    async def _summarize_for_user(
        self,
        user_id: str,
        query: str,
        friends: List[FriendSummary],
        results: List[SearchResult],
        send: StreamCallback,
    ) -> str:
        """
        Use Gemini to create a friendly answer summarizing friends and search results.
        """
        friends_section = [
            f"- {f.username or f.email or f.id} (id: {f.id})" for f in friends
        ]
        friends_text = "\n".join(friends_section) or "No friends were found."

        results_lines = []
        for r in results: 
            line = f"- {r.type} entry"
            if r.created_at:
                line += f" from {r.created_at}"
            if r.description:
                line += f": {r.description}"
            for attachment in r.attachments:
                if attachment.text:
                    line += f"; {attachment.text}"
                if attachment.location:
                    line += f"; location: {attachment.location}"
                if attachment.music_tag:
                    tag = attachment.music_tag
                    line += f"; music: {tag.title or ''} {tag.artist or ''}".rstrip()
            results_lines.append(line)
        results_text = "\n".join(results_lines) or "No matching entries were found."

        system_prompt = (
            "You are a helpful assistant for a personal memory app called KeepSafe.\n"
            "Summarize search results and related friend information in a warm, concise, "
            "and easy-to-understand way. Do not expose raw user or entry IDs unless useful; prefer "
            "human-friendly wording. Use only supplied entry details; never infer or describe the media content."
        )

        user_prompt = (
            f"User id: {user_id}\n"
            f"User query: {query}\n\n"
            f"Friends:\n{friends_text}\n\n"
            f"Search results:\n{results_text}\n\n"
            "Explain what you found, and, if nothing matched, suggest how the user "
            "could rephrase or broaden their search."
        )

        final_text = ""
        async for chunk in self._model.astream(
            [
                SystemMessage(content=system_prompt),
                HumanMessage(content=user_prompt),
            ]
        ):
            text = getattr(chunk, "text", None)
            if text is None:
                text = getattr(chunk, "content", "") or ""
            if not text:
                continue
            final_text += text
            logger.info(
                "Model response chunk",
                {"phase": "summary", "chunk_size": len(text)},
            )
            await send({"type": "delta", "text": text})

        return final_text

    async def run(
        self,
        user_id: str,
        query: str,
        send: StreamCallback,
    ) -> None:
        """
        Orchestrate the end-to-end agent flow and stream progress messages via `send`.
        """
        await send({"type": "status", "text": "Analyzing your query..."})
        routing = await self._decide_tools(query)

        use_friends = routing.get("use_friends_tool", True)
        use_search = routing.get("use_search_tool", True)
        use_metadata = routing.get("use_metadata", True)

        friends: List[FriendSummary] = []
        results: List[SearchResult] = []

        if use_friends:
            await send({"type": "status", "text": "Fetching your friends..."})
            try:
                friends = await self._get_user_friends(user_id)
                await send(
                    {
                        "type": "status",
                        "text": f"Found {len(friends)} friends linked to your account.",
                    }
                )
            except Exception as e:
                logger.error(
                    "Error fetching friends",
                    {"phase": "friends", "error": str(e)},
                )
                await send(
                    {
                        "type": "status",
                        "text": "I ran into an issue fetching your friends, but I'll continue the search.",
                    }
                )

        if use_search:
            # First, try to extract structured filters from the query.
            await send({"type": "status", "text": "Filtering your search..."})
            pinecone_filter: Dict[str, Any] = {}
            try:
                pinecone_filter = await self._build_pinecone_filter(
                    user_id=user_id,
                    query=query,
                    friends=friends,
                )
                if pinecone_filter:
                    await send(
                        {
                            "type": "status",
                            "text": "Applying requested filters to narrow the search.",
                        }
                    )
                else:
                    await send(
                        {
                            "type": "status",
                            "text": "No specific filters detected; searching across all of your visible memories.",
                        }
                    )
            except Exception as e:
                logger.error(
                    "Error deriving filters from query",
                    {"phase": "filters", "error": str(e)},
                )
                await send(
                    {
                        "type": "status",
                        "text": "I couldn't interpret filters from your query, so I'll search broadly.",
                    }
                )
                pinecone_filter = {}

            await send({"type": "status", "text": "Searching your memories..."})
            try:
                results = await self._search_pinecone(
                    query=query,
                    user_id=user_id,
                    filters=pinecone_filter or None,
                    use_metadata=use_metadata,
                )
                response_message = (
                    "Found something in your memories."
                    if len(results) > 0
                    else "No matching entries were found."
                )
                await send({"type": "status", "text": response_message})
            except Exception as e:
                logger.error(
                    "Error searching Pinecone",
                    {"phase": "search", "error": str(e)},
                )
                await send(
                    {
                        "type": "status",
                        "text": "I ran into an issue searching your memories.",
                    }
                )

        await send({"type": "status", "text": "Summarizing the results..."})
        try:
            summary = await self._summarize_for_user(
                user_id=user_id,
                query=query,
                friends=friends,
                results=results,
                send=send,
            )
        except Exception as e:
            logger.error(
                "Error generating summary with Gemini",
                {"phase": "summary", "error": str(e)},
            )
            summary = "I had trouble generating a detailed explanation, but the search has completed.\n\n"

        await send({"type": "final", "text": summary})

        # Optionally stream raw structured results as JSON for the frontend.
        if results:
            filtered_results = []
            for result in results:
                result_dict = result.model_dump()
                for field in ["description", "shared_with", "shared_with_everyone", "is_private"]:
                    result_dict.pop(field, None)
                filtered_results.append(result_dict)
            await send({"type": "results", "entries": filtered_results})


