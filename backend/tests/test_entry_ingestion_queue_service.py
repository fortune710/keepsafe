import json
import os
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest

CURRENT_DIR = os.path.dirname(__file__)
BACKEND_DIR = os.path.abspath(os.path.join(CURRENT_DIR, os.pardir))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from services.queues.entry_ingestion_queue_service import EntryIngestionQueueService


@pytest.fixture
def mock_supabase_client():
    return MagicMock()


@pytest.fixture
def service(monkeypatch, mock_supabase_client):
    from services.queues import entry_ingestion_queue_service as service_module

    monkeypatch.setattr(service_module, "get_supabase_client", lambda: mock_supabase_client)
    monkeypatch.setattr(service_module, "QueueService", MagicMock)
    monkeypatch.setattr(service_module, "create_ingestion_service", MagicMock)

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(service_module, "ENTRY_INGESTION_BATCH_SIZE", 10)
        mp.setattr(service_module, "ENTRY_INGESTION_DLQ_LIMIT", 3)
        mp.setattr(service_module, "ENTRY_INGESTION_CONCURRENCY", 2)
        svc = EntryIngestionQueueService()

    svc.queue_service = MagicMock()
    svc.supabase.rpc.return_value.execute.return_value.data = True
    svc.ingestion_service = MagicMock()
    svc.ingestion_service.submit_entry = AsyncMock(return_value="task-1")
    return svc


@pytest.mark.asyncio
async def test_enqueue_entry_claims_and_sends_atomically(service, mock_supabase_client):
    entry = {"id": "entry-1", "queue_status": "ready"}
    mock_supabase_client.rpc.return_value.execute.return_value.data = True

    result = await service.enqueue_entry(entry)

    assert result is True
    mock_supabase_client.rpc.assert_called_once_with("enqueue_entry_ingestion", {"p_entry_id": "entry-1"})


@pytest.mark.asyncio
async def test_enqueue_entry_skips_when_already_enqueued(service):
    service.supabase.rpc.return_value.execute.return_value.data = False
    result = await service.enqueue_entry({"id": "entry-1", "queue_status": "processing"})

    assert result is True
    service.queue_service.send_message.assert_not_called()


@pytest.mark.asyncio
async def test_enqueue_entry_reports_atomic_claim_failure(service):
    service.supabase.rpc.side_effect = RuntimeError("queue unavailable")

    result = await service.enqueue_entry({"id": "entry-1"})

    assert result is False
    service.queue_service.send_message.assert_not_called()


@pytest.mark.asyncio
async def test_process_queue_submits_latest_entry_and_queues_status_check(service, mock_supabase_client):
    service.queue_service.read_messages.return_value = [
        {"msg_id": 7, "message": json.dumps({"entry_id": "entry-1", "operation": "upsert", "failure_count": 0})}
    ]
    mock_supabase_client.table.return_value.select.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
        "id": "entry-1",
        "queue_status": "processing",
        "content_url": "https://example.com/file.jpg",
        "type": "photo",
        "user_id": "user-1",
        "shared_with": [],
        "attachments": [],
    }

    stats = await service.process_queue()

    assert stats == {"processed": 1, "succeeded": 1, "failed": 0, "moved_to_dlq": 0, "moved_to_dead": 0}
    service.ingestion_service.submit_entry.assert_awaited_once()
    assert service.supabase.rpc.call_args.args[0] == "handoff_entry_embedding"
    service.queue_service.delete_message.assert_not_called()
    mock_supabase_client.table.return_value.update.assert_called_once_with(
        {"embedding_task_id": "task-1", "embedding_task_revision": 0}
    )


@pytest.mark.asyncio
async def test_process_queue_moves_failed_message_to_dlq(service, mock_supabase_client):
    service.queue_service.read_messages.return_value = [
        {"msg_id": 8, "message": json.dumps({"entry_id": "entry-2", "operation": "upsert", "failure_count": 0})}
    ]
    mock_supabase_client.table.return_value.select.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
        "id": "entry-2",
        "queue_status": "processing",
        "content_url": "https://example.com/file.jpg",
        "type": "photo",
        "user_id": "user-1",
        "shared_with": [],
        "attachments": [],
    }
    service.ingestion_service.submit_entry = AsyncMock(side_effect=RuntimeError("provider unavailable"))

    stats = await service.process_queue()

    assert stats["processed"] == 1
    assert stats["failed"] == 1
    assert stats["moved_to_dlq"] == 1
    service.queue_service.delete_message.assert_called_once_with(queue_name="entry_ingestion_queue", message_id=8)
    service.queue_service.send_message.assert_called_once_with(
        queue_name="entry_ingestion_dlq",
        message={"entry_id": "entry-2", "operation": "upsert", "failure_count": 1, "revision": 0},
    )


@pytest.mark.asyncio
async def test_process_queue_moves_to_dead_queue_after_dlq_limit(service, mock_supabase_client):
    service.queue_service.read_messages.return_value = [
        {"msg_id": 9, "message": json.dumps({"entry_id": "entry-3", "operation": "upsert", "failure_count": 3})}
    ]
    mock_supabase_client.table.return_value.select.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
        "id": "entry-3",
        "queue_status": "processing",
        "content_url": "https://example.com/file.jpg",
        "type": "photo",
        "user_id": "user-1",
        "shared_with": [],
        "attachments": [],
    }
    service.ingestion_service.submit_entry = AsyncMock(side_effect=RuntimeError("provider unavailable"))

    stats = await service.process_queue()

    assert stats["moved_to_dead"] == 1
    service.queue_service.send_message.assert_called_with(
        queue_name="entry_ingestion_dead_queue",
        message={"entry_id": "entry-3", "operation": "upsert", "failure_count": 4, "revision": 0},
    )
    service.queue_service.delete_message.assert_called_with(
        queue_name="entry_ingestion_queue",
        message_id=9,
    )
    mock_supabase_client.rpc.assert_called_with("fail_entry_ingestion", {"p_entry_id": "entry-3", "p_revision": 0})


@pytest.mark.asyncio
async def test_process_dlq_uses_explicit_queue_without_mutating_default(service):
    service.queue_service.read_messages.return_value = []

    original_queue_name = service.queue_name
    stats = await service.process_dlq()

    assert stats == {"processed": 0, "succeeded": 0, "failed": 0, "moved_to_dlq": 0, "moved_to_dead": 0}
    service.queue_service.read_messages.assert_called_once_with(
        queue_name="entry_ingestion_dlq",
        batch_size=service.batch_size,
        visibility_timeout_seconds=300,
    )
    assert service.queue_name == original_queue_name
