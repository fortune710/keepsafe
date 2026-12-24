from unittest.mock import AsyncMock, MagicMock

import pytest

from schedulers.entry_ingestion_scheduler import EntryIngestionScheduler


@pytest.mark.asyncio
async def test_startup_backfill_pages_once_including_failed_and_stops():
    from services.entry_backfill_service import EntryBackfillService

    supabase = MagicMock()
    query = supabase.table.return_value.select.return_value.in_.return_value.order.return_value
    query.limit.return_value.execute.return_value.data = [{"id": "a"}, {"id": "b"}]
    query.gt.return_value.limit.return_value.execute.return_value.data = [{"id": "c"}]
    query.gt.return_value.limit.return_value.execute.side_effect = [MagicMock(data=[{"id": "c"}]), MagicMock(data=[])]
    supabase.rpc.return_value.execute.side_effect = [MagicMock(data=True), MagicMock(data=False), MagicMock(data=True)]
    result = await EntryBackfillService(supabase, batch_size=2).run()
    assert result == {"scanned": 3, "queued": 2, "skipped": 1}
    assert supabase.rpc.call_count == 3
    supabase.table.return_value.select.return_value.in_.assert_called_with("queue_status", ["ready", "failed"])
    assert query.gt.call_args_list[0].args == ("id", "b")


@pytest.mark.asyncio
async def test_startup_backfill_empty_exits():
    from services.entry_backfill_service import EntryBackfillService

    supabase = MagicMock()
    supabase.table.return_value.select.return_value.in_.return_value.order.return_value.limit.return_value.execute.return_value.data = []
    assert await EntryBackfillService(supabase, batch_size=2).run() == {"scanned": 0, "queued": 0, "skipped": 0}
    supabase.rpc.assert_not_called()


def test_backfill_scheduled_only_when_enabled(monkeypatch):
    from schedulers import entry_ingestion_scheduler as module

    scheduler = EntryIngestionScheduler.__new__(EntryIngestionScheduler)
    scheduler.scheduler = MagicMock()
    scheduler.interval_minutes = 1
    scheduler.is_running = False
    monkeypatch.setattr(module.settings, "ENTRY_BACKFILL_ENABLED", False, raising=False)
    scheduler.start()
    assert not any(call.kwargs.get("id") == "entry_startup_backfill" for call in scheduler.scheduler.add_job.call_args_list)
    scheduler.is_running = False
    scheduler.scheduler.reset_mock()
    monkeypatch.setattr(module.settings, "ENTRY_BACKFILL_ENABLED", True, raising=False)
    scheduler.start()
    assert sum(call.kwargs.get("id") == "entry_startup_backfill" for call in scheduler.scheduler.add_job.call_args_list) == 1


@pytest.mark.asyncio
async def test_backfill_stops_and_propagates_queue_errors():
    from services.entry_backfill_service import EntryBackfillService

    supabase = MagicMock()
    query = supabase.table.return_value.select.return_value.in_.return_value.order.return_value
    query.limit.return_value.execute.return_value.data = [{"id": "a"}]
    supabase.rpc.return_value.execute.side_effect = RuntimeError("queue unavailable")
    with pytest.raises(RuntimeError, match="queue unavailable"):
        await EntryBackfillService(supabase, batch_size=2).run()
    assert supabase.rpc.call_count == 1


@pytest.mark.asyncio
async def test_backfill_job_uses_configured_batch_size(monkeypatch):
    from schedulers import entry_ingestion_scheduler as module

    scheduler = EntryIngestionScheduler.__new__(EntryIngestionScheduler)
    scheduler.entry_ingestion_service = MagicMock()
    service = MagicMock()
    service.run = AsyncMock()
    factory = MagicMock(return_value=service)
    monkeypatch.setattr(module, "EntryBackfillService", factory)
    monkeypatch.setattr(module.settings, "ENTRY_BACKFILL_BATCH_SIZE", 42)
    await scheduler._run_backfill()
    factory.assert_called_once_with(scheduler.entry_ingestion_service.supabase, batch_size=42)
    service.run.assert_awaited_once()
