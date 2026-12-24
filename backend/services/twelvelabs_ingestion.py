"""Shared validation and metadata for multimodal entry ingestion."""

import json
from typing import Any
from urllib.parse import quote, unquote, urlsplit

import httpx

from utils.datetime_utils import iso_to_unix_epoch


class TwelveLabsClient:
    """Submit and retrieve Marengo embeddings without blocking the event loop."""

    def __init__(self, api_key: str, *, transport: Any = None):
        if not api_key:
            raise ValueError("TWELVELABS_API_KEY must be set")
        self._api_key = api_key
        self._transport = transport

    async def _request(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        headers = {"x-api-key": self._api_key}
        try:
            if self._transport is not None:
                response = await getattr(self._transport, method)(path, headers=headers, **kwargs)
            else:
                async with httpx.AsyncClient(base_url="https://api.twelvelabs.io/v1.3", timeout=60) as client:
                    response = await getattr(client, method)(path, headers=headers, **kwargs)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
            raise RuntimeError(f"TwelveLabs request failed (status={status})") from None
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Invalid TwelveLabs response")
        return data

    async def submit_media(self, media_type: str, url: str) -> str:
        kind = {"photo": "image", "audio": "audio", "video": "video"}.get(media_type)
        if not kind:
            raise ValueError("Unsupported media type")
        payload = {"input_type": kind, "model_name": "marengo3.5", kind: {"media_source": {"url": url}}}
        data = await self._request("post", "/embed-v2/tasks", json=payload)
        task_id = data.get("_id")
        if not isinstance(task_id, str) or not task_id:
            raise ValueError("TwelveLabs response did not contain a task ID")
        return task_id

    async def get_task(self, task_id: str) -> dict[str, Any]:
        if not task_id:
            raise ValueError("Missing embedding task ID")
        return await self._request("get", f"/embed-v2/tasks/{quote(task_id, safe='')}")

    async def aembed_query(self, text: str) -> list[float]:
        data = await self._request("post", "/embed-v2", json={
            "input_type": "multi_input", "model_name": "marengo3.5",
            "multi_input": {"input_text": text},
        })
        embeddings = data.get("data") or []
        if not embeddings or not embeddings[0].get("embedding"):
            raise ValueError("TwelveLabs returned no embedding")
        return embeddings[0]["embedding"]


class MediaSizeError(ValueError):
    """The source is too large or its size cannot be verified."""


def validate_media_size(media_type: str, size: int | None) -> None:
    """Reject unknown sizes and files beyond the provider's direct URL limits."""
    limits = {"photo": 32_000_000, "video": 4_000_000_000, "audio": 4_000_000_000}
    if media_type not in limits:
        raise ValueError("Unsupported media type")
    if not isinstance(size, int) or isinstance(size, bool) or size <= 0 or size > limits[media_type]:
        raise MediaSizeError("Invalid or unsupported media size")


def validate_storage_url(url: str, supabase_url: str) -> None:
    """Limit media requests to storage objects on the configured Supabase origin."""
    try:
        target = urlsplit(url)
        origin = urlsplit(supabase_url)
        path = unquote(target.path)
        trusted_path = path.startswith(("/storage/v1/object/public/", "/storage/v1/object/sign/"))
        valid = (
            target.scheme == origin.scheme == "https"
            and target.hostname == origin.hostname
            and target.port == origin.port
            and target.username is None and target.password is None
            and trusted_path and "\\" not in path
            and all(part not in (".", "..") for part in path.split("/"))
        )
    except ValueError:
        valid = False
    if not valid:
        raise ValueError("Media URL is not an allowed storage object")


async def inspect_media_size(url: str, media_type: str, supabase_url: str, *, transport: Any = None) -> int:
    """Inspect a trusted storage object's length without downloading its contents."""
    validate_storage_url(url, supabase_url)
    try:
        if transport is not None:
            response = await transport.head(url, follow_redirects=False)
        else:
            async with httpx.AsyncClient(timeout=30, follow_redirects=False) as client:
                response = await client.head(url, follow_redirects=False)
        response.raise_for_status()
    except httpx.HTTPError:
        raise RuntimeError("Media size inspection failed") from None
    try:
        size = int(response.headers.get("content-length", ""))
    except (ValueError, TypeError):
        size = None
    validate_media_size(media_type, size)
    assert size is not None
    return size


def attachment_text(attachments: list[dict[str, Any]] | None) -> str:
    """Combine user-provided attachment details into searchable text."""
    lines = []
    for attachment in attachments or []:
        kind = attachment.get("type")
        if kind == "text" and attachment.get("text"):
            lines.append(str(attachment["text"]))
        elif kind == "music":
            tag = attachment.get("music_tag") or {}
            lines.extend(str(tag[key]) for key in ("title", "artist") if tag.get(key))
        elif kind == "location" and attachment.get("location"):
            lines.append(str(attachment["location"]))
        elif kind == "sticker":
            lines.append("Sticker")
    return "\n".join(lines)


def chunk_attachment_text(text: str, max_bytes: int = 1800) -> list[str]:
    """Preserve all text while bounding each request to a conservative UTF-8 size."""
    chunks: list[str] = []
    current: list[str] = []
    length = 0
    for char in text:
        char_size = len(char.encode("utf-8"))
        if current and length + char_size > max_bytes:
            chunks.append("".join(current))
            current, length = [], 0
        current.append(char)
        length += char_size
    if current:
        chunks.append("".join(current))
    return chunks


def entry_text(entry: dict[str, Any]) -> str:
    """Combine the entry caption, tags and attachment details for text search."""
    parts = []
    for key in ("text_content", "music_tag", "location_tag"):
        value = entry.get(key)
        if value:
            parts.append(value if isinstance(value, str) else json.dumps(value, ensure_ascii=False))
    attached = attachment_text(entry.get("attachments"))
    if attached:
        parts.append(attached)
    return "\n".join(parts)


def vector_metadata(entry: dict[str, Any], *, kind: str, start: float | None = None, end: float | None = None) -> dict[str, Any]:
    """Build entry visibility and source metadata for a media or attachment vector."""
    shared_with = list(entry.get("shared_with") or [])
    owner = entry.get("user_id")
    if owner and owner not in shared_with:
        shared_with.append(owner)
    created_at = entry.get("created_at")
    values = {
        "entry_id": entry.get("id"), "user_id": owner, "type": entry.get("type"),
        "content_url": entry.get("content_url"), "shared_with": shared_with,
        "is_private": entry.get("is_private"), "shared_with_everyone": entry.get("shared_with_everyone"),
        "created_at": created_at, "created_at_epoch": iso_to_unix_epoch(created_at) if created_at else None,
        "attachments_json": json.dumps(entry["attachments"]) if entry.get("attachments") else None,
        "embedding_kind": kind, "embedding_model": "marengo3.5", "start_seconds": start, "end_seconds": end,
    }
    return {key: value for key, value in values.items() if value is not None}
