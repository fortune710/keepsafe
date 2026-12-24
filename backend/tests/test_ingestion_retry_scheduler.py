from unittest.mock import AsyncMock

import pytest

from schedulers.entry_ingestion_scheduler import EntryIngestionScheduler


@pytest.mark.asyncio
async def test_scheduler_retries_dead_letter_queue(monkeypatch):
    from schedulers import entry_ingestion_scheduler

    status = AsyncMock()
    monkeypatch.setattr(entry_ingestion_scheduler, "EmbeddingStatusQueueService", lambda **_: status)
    scheduler = EntryIngestionScheduler.__new__(EntryIngestionScheduler)
    scheduler.entry_ingestion_service = AsyncMock()
    await scheduler._process_queue_job()
    scheduler.entry_ingestion_service.process_dlq.assert_awaited_once()
    scheduler.entry_ingestion_service.enqueue_ready_entries.assert_awaited_once()
    status.process_queue.assert_not_awaited()
    await scheduler._process_status_job()
    status.process_queue.assert_awaited_once()
