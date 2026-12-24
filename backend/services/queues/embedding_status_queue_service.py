"""Poll asynchronous embedding tasks and persist their search vectors."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
from typing import Any

from services.twelvelabs_ingestion import chunk_attachment_text, entry_text, vector_metadata

logger = logging.getLogger(__name__)
QUEUE_NAME = "embedding_processing_status"


def _message_log_context(message: dict[str, Any]) -> dict[str, Any]:
    """Extract safe identifiers even if a queue payload is malformed."""
    payload = message.get("message")
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except (TypeError, ValueError):
            payload = None
    if not isinstance(payload, dict):
        payload = {}
    return {
        "message_id": message.get("msg_id"),
        "entry_id": payload.get("entry_id"),
        "task_id": payload.get("task_id"),
    }


class EntryEmbeddingRepository:
    """Guard entry transitions with both task identity and revision."""

    def __init__(self, supabase: Any):
        self.supabase = supabase

    def get_entry(self, entry_id: str) -> dict[str, Any] | None:
        from database.tables import DatabaseTables
        response = (self.supabase.table(DatabaseTables.ENTRIES.value).select("*").eq("id", entry_id)
                    .maybe_single().execute())
        return response.data if response else None

    def cleanup_temp(self, path: str) -> None:
        self.supabase.storage.from_("keepsafe-ingestion-temp").remove([path])

    def complete(self, entry_id: str, revision: int, task_id: str) -> bool:
        return self._finish(entry_id, revision, task_id, "complete")

    def fail(self, entry_id: str, revision: int, task_id: str) -> bool:
        return self._finish(entry_id, revision, task_id, "failed")

    def _finish(self, entry_id: str, revision: int, task_id: str, status: str) -> bool:
        from database.tables import DatabaseTables
        response = (self.supabase.table(DatabaseTables.ENTRIES.value)
                    .update({"queue_status": status})
                    .eq("id", entry_id).eq("ingestion_revision", revision)
                    .eq("embedding_task_id", task_id).eq("queue_status", "processing").execute())
        return bool(response.data)

    def requeue_stale(self, entry_id: str, revision: int) -> None:
        from database.tables import DatabaseTables
        (self.supabase.table(DatabaseTables.ENTRIES.value)
         .update({"queue_status": "ready", "embedding_task_id": None, "embedding_task_revision": None})
         .eq("id", entry_id).eq("embedding_task_revision", revision).eq("queue_status", "processing")
         .is_("embedding_submission_claim", "null").execute())


class EmbeddingStatusQueueService:
    """Process status messages; invisible messages are retried by the queue."""

    def __init__(self, *, queue: Any, provider: Any, repository: Any, index: Any):
        self.queue = queue
        self.provider = provider
        self.repository = repository
        self.index = index

    async def process_queue(self) -> None:
        messages = await asyncio.to_thread(
            self.queue.read_messages, queue_name=QUEUE_NAME, batch_size=20, visibility_timeout_seconds=60
        )
        semaphore = asyncio.Semaphore(5)

        async def handle(message):
            async def heartbeat():
                while True:
                    await asyncio.sleep(20)
                    try:
                        await asyncio.to_thread(self.queue.extend_entry_visibility,
                            queue_name=QUEUE_NAME, message_id=message["msg_id"], seconds=60)
                    except Exception:
                        logger.exception("Could not extend status message visibility", extra=_message_log_context(message))

            task = asyncio.create_task(heartbeat())
            try:
                async with semaphore:
                    await self.process_message(message)
            except Exception as exc:
                logger.error("Embedding status processing failed", extra={**_message_log_context(message), "error_type": type(exc).__name__})
                try:
                    payload = message.get("message") or {}
                    if isinstance(payload, str):
                        payload = json.loads(payload)
                    failures = int(payload.get("failure_count", 0)) + 1
                    if failures > 3:
                        if payload.get("temporary_object_path"):
                            await asyncio.to_thread(self.repository.cleanup_temp, payload["temporary_object_path"])
                        self.repository.fail(payload["entry_id"], payload["revision"], payload["task_id"])
                    else:
                        payload["failure_count"] = failures
                        response = self.queue.send_message(queue_name=QUEUE_NAME, message=payload)
                        if not self.queue.is_enqueue_response_valid(response):
                            raise RuntimeError("Could not retry embedding status")
                    self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message["msg_id"])
                except Exception as exc:
                    logger.error("Failed to reschedule embedding status", extra={**_message_log_context(message), "error_type": type(exc).__name__})
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

        await asyncio.gather(*(handle(message) for message in messages))

    async def process_message(self, message: dict[str, Any]) -> None:
        payload = message.get("message") or {}
        if isinstance(payload, str):
            payload = json.loads(payload)
        message_id = message["msg_id"]
        entry_id, task_id, revision = payload["entry_id"], payload["task_id"], payload["revision"]
        async def cleanup_temp():
            if payload.get("temporary_object_path"):
                await asyncio.to_thread(self.repository.cleanup_temp, payload["temporary_object_path"])

        entry = self.repository.get_entry(entry_id)
        if not entry:
            await cleanup_temp()
            self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return
        if entry.get("ingestion_revision") != revision:
            await cleanup_temp()
            self.repository.requeue_stale(entry_id, revision)
            self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return
        if entry.get("queue_status") != "processing":
            await cleanup_temp()
            self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return
        if entry.get("embedding_task_id") != task_id:
            self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return

        submitted_at = payload.get("submitted_at")
        if submitted_at:
            submitted = datetime.fromisoformat(submitted_at.replace("Z", "+00:00"))
            if datetime.now(timezone.utc) - submitted >= timedelta(days=6, hours=23):
                await cleanup_temp()
                self.repository.fail(entry_id, revision, task_id)
                logger.error("Embedding provider task expired", extra={"entry_id": entry_id, "task_id": task_id})
                self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
                return

        task = await self.provider.get_task(task_id)
        if task.get("status") == "processing":
            created_at = task.get("created_at")
            if created_at:
                created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
                if datetime.now(timezone.utc) - created >= timedelta(days=6, hours=23):
                    await cleanup_temp()
                    self.repository.fail(entry_id, revision, task_id)
                    logger.error("Embedding provider task expired", extra={"entry_id": entry_id, "task_id": task_id})
                    self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return
        if task.get("status") == "failed":
            await cleanup_temp()
            self.repository.fail(entry_id, revision, task_id)
            logger.error("Embedding provider task failed", extra={"entry_id": entry_id, "task_id": task_id})
            self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
            return
        if task.get("status") != "ready" or not task.get("data"):
            raise ValueError("Embedding task returned no vectors")

        vectors = []
        for number, item in enumerate(task["data"]):
            values = item.get("embedding")
            if not values:
                raise ValueError("Embedding task returned an empty vector")
            kind = item.get("embedding_option") or "visual"
            metadata = vector_metadata(entry, kind=kind, start=item.get("start_sec"), end=item.get("end_sec"))
            metadata["ingestion_revision"] = revision
            metadata["embedding_task_id"] = task_id
            metadata["embedding_scope"] = item.get("embedding_scope") or "asset"
            metadata["embedding_segment_index"] = number
            vectors.append({"id": f"{entry_id}:{revision}:{task_id}:media:{number}", "values": values, "metadata": metadata})

        media_vector_count = len(vectors)
        text = entry_text(entry)
        for number, text_chunk in enumerate(chunk_attachment_text(text)):
            values = await self.provider.aembed_query(text_chunk)
            metadata = vector_metadata(entry, kind="attachments")
            metadata["ingestion_revision"] = revision
            metadata["embedding_task_id"] = task_id
            metadata["embedding_scope"] = "asset"
            metadata["embedding_segment_index"] = number
            vectors.append({"id": f"{entry_id}:{revision}:{task_id}:attachments:{number}", "values": values, "metadata": metadata})

        for offset in range(0, len(vectors), 100):
            await asyncio.to_thread(self.index.upsert, vectors=vectors[offset:offset + 100])
        await cleanup_temp()
        if not self.repository.complete(entry_id, revision, task_id):
            latest = self.repository.get_entry(entry_id)
            already_complete = (latest and latest.get("queue_status") == "complete"
                                and latest.get("ingestion_revision") == revision
                                and latest.get("embedding_task_id") == task_id)
            if not already_complete:
                for offset in range(0, len(vectors), 100):
                    ids = [vector["id"] for vector in vectors[offset:offset + 100]]
                    await asyncio.to_thread(self.index.delete, ids=ids)
            self.repository.requeue_stale(entry_id, revision)
        else:
            try:
                await asyncio.to_thread(self.index.delete, filter={"$and": [
                    {"entry_id": {"$eq": entry_id}},
                    {"$or": [{"ingestion_revision": {"$lt": revision}},
                              {"$and": [{"ingestion_revision": {"$eq": revision}},
                                        {"embedding_task_id": {"$ne": task_id}}]}]},
                ]})
            except Exception as exc:
                logger.error("Could not remove obsolete entry vectors", extra={"entry_id": entry_id, "task_id": task_id, "error_type": type(exc).__name__})
            logger.info(
                "Entry embeddings completed",
                extra={"entry_id": entry_id, "task_id": task_id, "revision": revision,
                       "media_vector_count": media_vector_count,
                       "attachment_vector_count": len(vectors) - media_vector_count},
            )
        self.queue.delete_message(queue_name=QUEUE_NAME, message_id=message_id)
