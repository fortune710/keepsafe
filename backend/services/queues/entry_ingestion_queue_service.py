from __future__ import annotations

from typing import Any, Dict, List, Optional
import asyncio
import json
import logging

from queue_constants import (
    ENTRY_INGESTION_BATCH_SIZE,
    ENTRY_INGESTION_CONCURRENCY,
    ENTRY_INGESTION_DEAD_QUEUE_NAME,
    ENTRY_INGESTION_DLQ_LIMIT,
    ENTRY_INGESTION_DLQ_NAME,
    ENTRY_INGESTION_QUEUE_NAME,
)
from services.entry_embedding_service import create_entry_embedding_service as create_ingestion_service, temporary_audio_path
from services.queue_service import QueueService
from config.supabase_client import get_supabase_client
from database.tables import DatabaseTables
from services.twelvelabs_ingestion import MediaSizeError

logger = logging.getLogger(__name__)


class EntryIngestionQueueService:
    """Queue-backed entry ingestion coordinator."""

    def __init__(self):
        self.supabase = get_supabase_client()
        self.queue_service = QueueService()
        self.queue_service.supabase = self.supabase
        self.ingestion_service = create_ingestion_service()
        self.queue_name = ENTRY_INGESTION_QUEUE_NAME
        self.dlq_name = ENTRY_INGESTION_DLQ_NAME
        self.dead_queue_name = ENTRY_INGESTION_DEAD_QUEUE_NAME
        self.batch_size = ENTRY_INGESTION_BATCH_SIZE
        self.dlq_limit = ENTRY_INGESTION_DLQ_LIMIT
        self.semaphore = asyncio.Semaphore(ENTRY_INGESTION_CONCURRENCY)

        logger.info(
            "EntryIngestionQueueService initialized",
            extra={
                "queue": self.queue_name,
                "dlq": self.dlq_name,
                "dead_queue": self.dead_queue_name,
                "batch_size": self.batch_size,
                "concurrency": ENTRY_INGESTION_CONCURRENCY,
                "dlq_limit": self.dlq_limit,
            },
        )

    async def enqueue_entry(self, entry: Dict[str, Any], operation: str = "upsert") -> bool:
        """Queue an entry for ingestion if it is not already queued."""
        entry_id = entry.get("id")
        if not entry_id:
            logger.warning(
                "Entry ingestion enqueue skipped: missing entry_id",
                extra={"operation": operation},
            )
            return False

        try:
            if operation != "upsert":
                raise ValueError("Unsupported entry ingestion operation")
            response = self.supabase.rpc("enqueue_entry_ingestion", {"p_entry_id": entry_id}).execute()
            if response.data is None:
                raise ValueError("Invalid entry ingestion enqueue response")
            logger.info(
                "Entry queued for ingestion",
                extra={"entry_id": entry_id, "operation": operation, "queue": self.queue_name},
            )
            return True
        except Exception as exc:
            logger.error(
                "Failed to enqueue entry ingestion job",
                extra={"entry_id": entry_id, "operation": operation, "error_type": type(exc).__name__},
            )
            return False

    async def process_queue(self, queue_name: Optional[str] = None) -> Dict[str, int]:
        """Process queued entry ingestion jobs."""
        stats = {
            "processed": 0,
            "succeeded": 0,
            "failed": 0,
            "moved_to_dlq": 0,
            "moved_to_dead": 0,
        }

        try:
            target_queue_name = queue_name or self.queue_name
            logger.info(
                "Starting entry ingestion queue processing",
                extra={"queue": target_queue_name, "batch_size": self.batch_size},
            )
            messages = self.queue_service.read_messages(
                queue_name=target_queue_name,
                batch_size=self.batch_size,
                visibility_timeout_seconds=300,
            )
            if not messages:
                logger.info(
                    "No entry ingestion messages available",
                    extra={"queue": target_queue_name},
                )
                return stats

            await asyncio.gather(*(self._process_message(message, stats, target_queue_name) for message in messages))
            logger.info(
                "Completed entry ingestion queue processing",
                extra={"queue": target_queue_name, "stats": stats},
            )
        except Exception as exc:
            logger.error(
                "Entry ingestion queue processing failed",
                extra={"queue": queue_name or self.queue_name, "error_type": type(exc).__name__},
            )

        return stats

    async def process_dlq(self) -> Dict[str, int]:
        """Process messages currently stored in the entry ingestion DLQ."""
        return await self.process_queue(queue_name=self.dlq_name)

    async def enqueue_ready_entries(self) -> None:
        """Incrementally enqueue new, changed and historical entries."""
        response = (self.supabase.table(DatabaseTables.VISIBLE_ENTRIES.value).select("id")
                    .eq("queue_status", "ready").order("created_at").order("id")
                    .limit(self.batch_size).execute())
        for entry in response.data or []:
            await self.enqueue_entry(entry)

    async def _process_message(
        self,
        message: Dict[str, Any],
        stats: Dict[str, int],
        source_queue_name: str,
    ) -> None:
        """Keep a message invisible even while it waits for an ingestion slot."""
        async def heartbeat() -> None:
            while True:
                await asyncio.sleep(60)
                try:
                    await asyncio.to_thread(self.queue_service.extend_entry_visibility,
                        queue_name=source_queue_name, message_id=message["msg_id"], seconds=300)
                except Exception:
                    logger.exception("Could not extend ingestion message visibility", extra={"message_id": message.get("msg_id")})

        heartbeat_task = asyncio.create_task(heartbeat())
        try:
            await self._process_message_inner(message, stats, source_queue_name)
        finally:
            heartbeat_task.cancel()
            await asyncio.gather(heartbeat_task, return_exceptions=True)

    async def _process_message_inner(
        self,
        message: Dict[str, Any],
        stats: Dict[str, int],
        source_queue_name: str,
    ) -> None:
        msg_id = message.get("msg_id")
        raw_message = message.get("message", "{}")
        msg_data = json.loads(raw_message) if isinstance(raw_message, str) else raw_message
        entry_id = msg_data.get("entry_id")
        operation = msg_data.get("operation", "upsert")
        failure_count = msg_data.get("failure_count", 0)

        stats["processed"] += 1

        if not msg_id or not entry_id:
            logger.warning(
                "Dropping invalid entry ingestion message",
                extra={"queue": source_queue_name, "msg_id": msg_id, "entry_id": entry_id},
            )
            if msg_id:
                self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
            stats["failed"] += 1
            return

        try:
            async with self.semaphore:
                entry = self._get_entry(entry_id)
                if not entry:
                    logger.info(
                        "Skipping queued ingestion because entry no longer exists",
                        extra={"queue": source_queue_name, "msg_id": msg_id, "entry_id": entry_id},
                    )
                    self._cleanup_temporary_audio(msg_data.get("temporary_object_path"))
                    self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
                    stats["succeeded"] += 1
                    return

                if operation != "upsert":
                    raise ValueError(f"Unsupported entry ingestion operation: {operation}")

                revision = entry.get("ingestion_revision", 0)
                msg_data["revision"] = revision
                if entry.get("queue_status") != "processing":
                    self._cleanup_temporary_audio(msg_data.get("temporary_object_path"))
                    self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
                    return
                claim = f"{source_queue_name}:{msg_id}"
                if not self._claim_submission(entry_id, revision, claim):
                    return
                try:
                    task_id = entry.get("embedding_task_id") if entry.get("embedding_task_revision") == revision else None
                    temp_path = temporary_audio_path(entry)
                    if msg_data.get("temporary_object_path") and msg_data["temporary_object_path"] != temp_path:
                        self._cleanup_temporary_audio(msg_data["temporary_object_path"])
                        msg_data.pop("temporary_object_path")
                    if temp_path:
                        msg_data["temporary_object_path"] = temp_path
                    if not task_id:
                        task_id = await self.ingestion_service.submit_entry(entry)
                        self._record_embedding_task(entry_id, revision, task_id, claim)
                    if not self._handoff_embedding_task(entry_id, revision, task_id, source_queue_name, msg_id, temp_path):
                        raise ValueError("Entry changed while handing off embedding task")
                except Exception:
                    try:
                        self._release_submission(entry_id, claim)
                    except Exception:
                        logger.error("Could not release submission claim", extra={"entry_id": entry_id})
                    raise
                stats["succeeded"] += 1
                return
        except MediaSizeError:
            logger.exception("Entry media rejected because its size is invalid", extra={"entry_id": entry_id})
            self._fail_revision(entry_id, revision)
            self._cleanup_temporary_audio(msg_data.get("temporary_object_path"))
            self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
            stats["failed"] += 1
        except Exception as exc:
            logger.error(
                "Entry ingestion job failed with exception",
                extra={"queue": source_queue_name, "msg_id": msg_id, "entry_id": entry_id, "error_type": type(exc).__name__},
            )
            await self._handle_failure(
                msg_id=msg_id,
                message_data=msg_data,
                failure_count=failure_count,
                source_queue_name=source_queue_name,
                stats=stats,
            )

    async def _handle_failure(
        self,
        *,
        msg_id: int,
        message_data: Dict[str, Any],
        failure_count: int,
        source_queue_name: str,
        stats: Dict[str, int],
    ) -> None:
        entry_id = message_data.get("entry_id")
        new_failure_count = failure_count + 1
        message_data["failure_count"] = new_failure_count

        try:
            if new_failure_count <= self.dlq_limit:
                response = self.queue_service.send_message(queue_name=self.dlq_name, message=message_data)
                if not self.queue_service.is_enqueue_response_valid(response):
                    raise ValueError(
                        f"Invalid entry ingestion DLQ enqueue response for entry_id={entry_id}: {getattr(response, 'data', None)}"
                )
                self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
                stats["moved_to_dlq"] += 1
                logger.warning(
                    "Entry ingestion job moved to DLQ",
                    extra={
                        "source_queue": source_queue_name,
                        "dlq": self.dlq_name,
                        "msg_id": msg_id,
                        "entry_id": entry_id,
                        "failure_count": new_failure_count,
                    },
                )
            else:
                revision = message_data.get("revision")
                if revision is None:
                    current = self._get_entry(entry_id)
                    if not current:
                        self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
                        return
                    revision = current.get("ingestion_revision", 0)
                response = self.queue_service.send_message(queue_name=self.dead_queue_name, message=message_data)
                if not self.queue_service.is_enqueue_response_valid(response):
                    raise ValueError("Failed to enqueue dead ingestion message")
                self._fail_revision(entry_id, revision)
                self._cleanup_temporary_audio(message_data.get("temporary_object_path"))
                self.queue_service.delete_message(queue_name=source_queue_name, message_id=msg_id)
                stats["moved_to_dead"] += 1
                logger.error(
                    "Entry ingestion job moved to dead queue after DLQ limit",
                    extra={
                        "queue": source_queue_name,
                        "dead_queue": self.dead_queue_name,
                        "msg_id": msg_id,
                        "entry_id": entry_id,
                        "failure_count": new_failure_count,
                    },
                )
        except Exception as exc:
            logger.error(
                "Failed to handle entry ingestion failure",
                extra={
                    "queue": source_queue_name,
                    "msg_id": msg_id,
                    "entry_id": entry_id,
                    "error_type": type(exc).__name__,
                },
            )
        finally:
            stats["failed"] += 1

    def _get_entry(self, entry_id: str) -> Optional[Dict[str, Any]]:
        """Fetch the latest entry state from the database."""
        try:
            response = self.supabase.table(DatabaseTables.ENTRIES.value).select("*").eq("id", entry_id).maybe_single().execute()
            return response.data if response and response.data else None
        except Exception as exc:
            logger.error(
                "Failed to fetch entry for ingestion",
                extra={"entry_id": entry_id, "error_type": type(exc).__name__},
            )
            raise

    def _record_embedding_task(self, entry_id: str, revision: int, task_id: str, claim: str) -> None:
        """Persist the provider task before handing the message to the status queue."""
        response = (self.supabase.table(DatabaseTables.ENTRIES.value)
                    .update({"embedding_task_id": task_id, "embedding_task_revision": revision})
                    .eq("id", entry_id).eq("ingestion_revision", revision)
                    .eq("embedding_submission_claim", claim)
                    .eq("queue_status", "processing").execute())
        if not response.data:
            raise ValueError("Entry changed while creating embedding task")

    def _claim_submission(self, entry_id: str, revision: int, claim: str) -> bool:
        response = self.supabase.rpc("claim_entry_submission", {
            "p_entry_id": entry_id, "p_revision": revision, "p_claim": claim,
        }).execute()
        return response.data is True

    def _release_submission(self, entry_id: str, claim: str) -> None:
        self.supabase.rpc("release_entry_submission", {"p_entry_id": entry_id, "p_claim": claim}).execute()

    def _handoff_embedding_task(self, entry_id: str, revision: int, task_id: str,
                                source_queue: str, message_id: int, temp_path: str | None) -> bool:
        """Publish the poll message and remove its source in one transaction."""
        response = self.supabase.rpc("handoff_entry_embedding", {
            "p_entry_id": entry_id, "p_revision": revision, "p_task_id": task_id,
            "p_source_queue": source_queue, "p_message_id": message_id, "p_temp_path": temp_path,
        }).execute()
        return response.data is True

    def _fail_revision(self, entry_id: str, revision: int) -> None:
        """Fail the attempted revision or make a newer revision eligible."""
        self.supabase.rpc("fail_entry_ingestion", {"p_entry_id": entry_id, "p_revision": revision}).execute()

    def _cleanup_temporary_audio(self, path: str | None) -> None:
        if path:
            try:
                self.supabase.storage.from_("keepsafe-ingestion-temp").remove([path])
            except Exception:
                logger.error("Could not remove temporary audio object")
