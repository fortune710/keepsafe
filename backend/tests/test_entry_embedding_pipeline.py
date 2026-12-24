"""Behavioral checks for handing an entry from submission to status polling."""

from unittest.mock import AsyncMock, MagicMock

import pytest

from services.queues.entry_ingestion_queue_service import EntryIngestionQueueService


@pytest.mark.asyncio
async def test_entry_claim_and_enqueue_are_one_database_operation():
    service = EntryIngestionQueueService.__new__(EntryIngestionQueueService)
    service.supabase = MagicMock()
    service.supabase.rpc.return_value.execute.return_value.data = True
    service.queue_service = MagicMock()
    service.queue_name = "entry_ingestion_queue"
    assert await service.enqueue_entry({"id": "entry-1"})
    service.supabase.rpc.assert_called_once_with("enqueue_entry_ingestion", {"p_entry_id": "entry-1"})
    service.queue_service.send_message.assert_not_called()


@pytest.mark.asyncio
async def test_submission_queues_task_before_acknowledging_entry():
    service = EntryIngestionQueueService.__new__(EntryIngestionQueueService)
    service.queue_service = MagicMock()
    service.queue_service.is_enqueue_response_valid.return_value = True
    service.ingestion_service = MagicMock()
    service.ingestion_service.submit_entry = AsyncMock(return_value="task-123")
    service._get_entry = MagicMock(return_value={"id": "entry-1", "ingestion_revision": 4, "queue_status": "processing"})
    service._record_embedding_task = MagicMock()
    service._handoff_embedding_task = MagicMock(return_value=True)
    service._claim_submission = MagicMock(return_value=True)
    service._release_submission = MagicMock()
    service.semaphore = __import__("asyncio").Semaphore(1)
    stats = {"processed": 0, "succeeded": 0, "failed": 0, "moved_to_dlq": 0, "moved_to_dead": 0}

    await service._process_message({"msg_id": 1, "message": {"entry_id": "entry-1"}}, stats, "entry_ingestion_queue")

    service._record_embedding_task.assert_called_once_with("entry-1", 4, "task-123", "entry_ingestion_queue:1")
    service._handoff_embedding_task.assert_called_once_with("entry-1", 4, "task-123", "entry_ingestion_queue", 1, None)
    service.queue_service.delete_message.assert_not_called()


@pytest.mark.asyncio
async def test_status_queue_leaves_processing_task_for_later():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue = MagicMock()
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "processing"})
    repository = MagicMock()
    repository.get_entry.return_value = {"id": "entry-1", "ingestion_revision": 4, "queue_status": "processing", "embedding_task_id": "task-1"}
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=MagicMock())
    await service.process_message({"msg_id": 2, "message": {"entry_id": "entry-1", "task_id": "task-1", "revision": 4}})
    queue.delete_message.assert_not_called()


@pytest.mark.asyncio
async def test_status_queue_persists_media_and_attachment_before_completion():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {
        "id": "entry-1", "user_id": "owner", "type": "photo", "content_url": "https://example.test/a.jpg",
        "ingestion_revision": 4, "queue_status": "processing", "embedding_task_id": "task-1", "attachments": [{"type": "text", "text": "Beach"}],
    }
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "ready", "data": [{"embedding": [0.1, 0.2], "embedding_option": "visual"}]})
    provider.aembed_query = AsyncMock(return_value=[0.3, 0.4])
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)

    await service.process_message({"msg_id": 2, "message": {"entry_id": "entry-1", "task_id": "task-1", "revision": 4}})

    vectors = index.upsert.call_args.kwargs["vectors"]
    assert len(vectors) == 2
    assert {v["metadata"]["embedding_kind"] for v in vectors} == {"visual", "attachments"}
    repository.complete.assert_called_once_with("entry-1", 4, "task-1")
    queue.delete_message.assert_called_once()


@pytest.mark.asyncio
async def test_search_deduplicates_segments_and_checks_current_entry_visibility():
    from types import SimpleNamespace
    from agents.search_agent import SearchAgent

    agent = SearchAgent.__new__(SearchAgent)
    agent._embedding_model = MagicMock()
    agent._embedding_model.aembed_query = AsyncMock(return_value=[0.1, 0.2])
    agent._pinecone_index = MagicMock()
    agent._pinecone_index.query.return_value.matches = [
        SimpleNamespace(metadata={"entry_id": "e1", "user_id": "owner", "type": "photo", "ingestion_revision": 2, "embedding_task_id": "task-1"}),
        SimpleNamespace(metadata={"entry_id": "e1", "user_id": "owner", "type": "photo", "ingestion_revision": 2, "embedding_task_id": "task-1"}),
        SimpleNamespace(metadata={"entry_id": "e2", "user_id": "viewer", "type": "photo", "ingestion_revision": 1, "embedding_task_id": "task-2"}),
    ]
    agent._supabase = MagicMock()
    agent._supabase.table.return_value.select.return_value.in_.return_value.execute.return_value.data = [
        {"id": "e1", "user_id": "owner", "type": "photo", "ingestion_revision": 2, "embedding_task_id": "task-1", "queue_status": "complete", "shared_with": ["viewer"], "attachments": []},
        {"id": "e2", "user_id": "other", "type": "photo", "ingestion_revision": 1, "embedding_task_id": "task-2", "queue_status": "complete", "shared_with": [], "attachments": []},
    ]
    results = await agent._search_pinecone("beach", "viewer")
    assert [item.entry_id for item in results] == ["e1"]
    agent._supabase.table.assert_called_once_with("visible_entries")
    assert agent._pinecone_index.query.call_args.kwargs["filter"] == {"$or": [
        {"user_id": {"$eq": "viewer"}}, {"shared_with": {"$in": ["viewer"]}},
        {"shared_with_everyone": {"$eq": True}},
    ]}


@pytest.mark.asyncio
async def test_m4a_is_converted_before_provider_submission(monkeypatch):
    from services import entry_embedding_service as module

    monkeypatch.setattr(module, "inspect_media_size", AsyncMock(return_value=5000))
    service = module.EntryEmbeddingService()
    service._client = MagicMock()
    service._client.submit_media = AsyncMock(return_value="task-1")
    service._convert_audio = AsyncMock(return_value="https://signed.test/converted.mp3")
    entry = {"id": "e1", "user_id": "u1", "type": "audio", "content_url": "https://storage.test/media.m4a", "ingestion_revision": 1}

    assert await service.submit_entry(entry) == "task-1"
    service._convert_audio.assert_awaited_once_with(entry, entry["content_url"])
    service._client.submit_media.assert_awaited_once_with("audio", "https://signed.test/converted.mp3")


@pytest.mark.asyncio
async def test_conversion_uploads_to_private_bucket_and_returns_signed_url(monkeypatch):
    from pathlib import Path
    from types import SimpleNamespace
    from services import entry_embedding_service as module

    class FakeResponse:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): return False
        def raise_for_status(self): pass
        async def aiter_bytes(self): yield b"test input"

    class FakeClient:
        def __init__(self, **_): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *_): return False
        def stream(self, *_): return FakeResponse()

    async def fake_ffmpeg(*args, **_):
        Path(args[-1]).write_bytes(b"test output")
        return SimpleNamespace(returncode=0, communicate=AsyncMock(return_value=(b"", b"")))

    bucket = MagicMock()
    bucket.create_signed_url.return_value = {"signedURL": "https://signed.test/temporary"}
    storage = MagicMock()
    storage.storage.from_.return_value = bucket
    monkeypatch.setattr(module.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(module.asyncio, "create_subprocess_exec", fake_ffmpeg)
    monkeypatch.setattr(module, "get_supabase_client", lambda: storage)
    monkeypatch.setattr(module.shutil, "disk_usage", lambda _: SimpleNamespace(free=1_000_000_000))
    entry = {"id": "e1", "user_id": "u1", "type": "audio", "content_url": "https://storage.test/a.m4a", "ingestion_revision": 1}
    url = await module.EntryEmbeddingService()._convert_audio(entry, entry["content_url"])
    assert url == "https://signed.test/temporary"
    storage.storage.from_.assert_called_once_with("keepsafe-ingestion-temp")
    assert bucket.upload.call_args.args[0] == "u1/e1-1.mp3"
    bucket.create_signed_url.assert_called_once_with("u1/e1-1.mp3", 604800)


@pytest.mark.asyncio
async def test_oversized_media_does_not_reach_provider(monkeypatch):
    from services import entry_embedding_service as module
    from services.twelvelabs_ingestion import MediaSizeError

    monkeypatch.setattr(module, "inspect_media_size", AsyncMock(side_effect=MediaSizeError("size too large")))
    service = module.EntryEmbeddingService()
    service._client = MagicMock()
    service._client.submit_media = AsyncMock()
    with pytest.raises(MediaSizeError):
        await service.submit_entry({"type": "photo", "content_url": "https://storage.test/p.jpg"})
    service._client.submit_media.assert_not_awaited()


@pytest.mark.asyncio
async def test_oversized_entry_is_failed_without_retrying_it():
    import asyncio
    from services.twelvelabs_ingestion import MediaSizeError

    service = EntryIngestionQueueService.__new__(EntryIngestionQueueService)
    service.queue_service = MagicMock()
    service.ingestion_service = MagicMock()
    service.ingestion_service.submit_entry = AsyncMock(side_effect=MediaSizeError("size too large"))
    service._get_entry = MagicMock(return_value={"id": "e1", "ingestion_revision": 3, "queue_status": "processing"})
    service._fail_revision = MagicMock()
    service._claim_submission = MagicMock(return_value=True)
    service._release_submission = MagicMock()
    service.semaphore = asyncio.Semaphore(1)
    stats = {"processed": 0, "succeeded": 0, "failed": 0, "moved_to_dlq": 0, "moved_to_dead": 0}
    await service._process_message({"msg_id": 1, "message": {"entry_id": "e1"}}, stats, "entry_ingestion_queue")
    service._fail_revision.assert_called_once_with("e1", 3)
    service.queue_service.send_message.assert_not_called()
    service.queue_service.delete_message.assert_called_once()


@pytest.mark.asyncio
async def test_duplicate_message_cannot_submit_while_another_worker_holds_claim():
    import asyncio
    service = EntryIngestionQueueService.__new__(EntryIngestionQueueService)
    service.queue_service = MagicMock()
    service.ingestion_service = MagicMock()
    service.ingestion_service.submit_entry = AsyncMock()
    service._get_entry = MagicMock(return_value={"id": "e1", "ingestion_revision": 3, "queue_status": "processing"})
    service._claim_submission = MagicMock(return_value=False)
    service.semaphore = asyncio.Semaphore(1)
    stats = {"processed": 0, "succeeded": 0, "failed": 0, "moved_to_dlq": 0, "moved_to_dead": 0}
    await service._process_message({"msg_id": 2, "message": {"entry_id": "e1"}}, stats, "entry_ingestion_queue")
    service.ingestion_service.submit_entry.assert_not_awaited()
    service.queue_service.delete_message.assert_not_called()


@pytest.mark.asyncio
async def test_status_failure_does_not_mark_entry_complete():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "ingestion_revision": 3, "embedding_task_id": "task-1", "queue_status": "processing"}
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "failed", "error": {"message": "provider failed"}})
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    repository.fail.assert_called_once_with("e1", 3, "task-1")
    repository.complete.assert_not_called()
    index.upsert.assert_not_called()


@pytest.mark.asyncio
async def test_expired_task_is_failed_without_polling():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "ingestion_revision": 3, "embedding_task_id": "task-1", "queue_status": "processing"}
    provider = MagicMock()
    provider.get_task = AsyncMock()
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1", "submitted_at": "2020-01-01T00:00:00Z"}})
    repository.fail.assert_called_once_with("e1", 3, "task-1")
    provider.get_task.assert_not_awaited()
    queue.delete_message.assert_called_once()


@pytest.mark.asyncio
async def test_stale_task_is_not_written_to_index():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "ingestion_revision": 4, "embedding_task_id": "task-1", "queue_status": "processing"}
    provider = MagicMock()
    provider.get_task = AsyncMock()
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    repository.requeue_stale.assert_called_once_with("e1", 3)
    provider.get_task.assert_not_awaited()
    index.upsert.assert_not_called()


@pytest.mark.asyncio
async def test_deleted_entry_during_upsert_removes_written_vectors():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    entry = {"id": "e1", "user_id": "owner", "type": "photo", "queue_status": "processing", "ingestion_revision": 3, "embedding_task_id": "task-1"}
    repository.get_entry.side_effect = [entry, None]
    repository.complete.return_value = False
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "ready", "data": [{"embedding": [0.1], "embedding_option": "visual"}]})
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    index.delete.assert_called_once_with(ids=["e1:3:task-1:media:0"])


@pytest.mark.asyncio
async def test_pinecone_failure_does_not_complete_or_acknowledge_task():
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "user_id": "owner", "type": "photo", "queue_status": "processing", "ingestion_revision": 3, "embedding_task_id": "task-1"}
    index.upsert.side_effect = RuntimeError("index unavailable")
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "ready", "data": [{"embedding": [0.1], "embedding_option": "visual"}]})
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    with pytest.raises(RuntimeError, match="index unavailable"):
        await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    repository.complete.assert_not_called()
    queue.delete_message.assert_not_called()


@pytest.mark.asyncio
async def test_completion_logs_media_and_attachment_counts_only_after_entry_completes(caplog):
    import logging
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "type": "photo", "queue_status": "processing", "ingestion_revision": 3, "embedding_task_id": "task-1", "attachments": [{"type": "text", "text": "Beach"}]}
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "ready", "data": [{"embedding": [0.1]}]})
    provider.aembed_query = AsyncMock(return_value=[0.2])
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    with caplog.at_level(logging.INFO):
        await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    records = [record for record in caplog.records if record.getMessage() == "Entry embeddings completed"]
    assert len(records) == 1
    assert (records[0].entry_id, records[0].task_id, records[0].media_vector_count, records[0].attachment_vector_count) == ("e1", "task-1", 1, 1)
    repository.complete.assert_called_once()


@pytest.mark.asyncio
async def test_no_completion_log_when_upsert_fails(caplog):
    import logging
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    repository.get_entry.return_value = {"id": "e1", "type": "photo", "queue_status": "processing", "ingestion_revision": 3, "embedding_task_id": "task-1"}
    index.upsert.side_effect = RuntimeError("index unavailable")
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "ready", "data": [{"embedding": [0.1]}]})
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    with caplog.at_level(logging.INFO), pytest.raises(RuntimeError):
        await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    assert not any(record.getMessage() == "Entry embeddings completed" for record in caplog.records)


@pytest.mark.asyncio
@pytest.mark.parametrize("serialized", [False, True])
async def test_status_worker_failure_logs_entry_and_task_ids(caplog, serialized):
    import json
    import logging
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    payload = {"entry_id": "e1", "revision": 3, "task_id": "task-1"}
    queue, repository, provider = MagicMock(), MagicMock(), MagicMock()
    queue.read_messages.return_value = [{"msg_id": 7, "message": json.dumps(payload) if serialized else payload}]
    repository.get_entry.side_effect = RuntimeError("database unavailable")
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=MagicMock())
    with caplog.at_level(logging.ERROR):
        await service.process_queue()
    record = next(record for record in caplog.records if record.getMessage() == "Embedding status processing failed")
    assert (record.entry_id, record.task_id, record.message_id, record.error_type) == ("e1", "task-1", 7, "RuntimeError")


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", ["processing", "stale"])
async def test_no_completion_log_for_processing_or_stale_task(caplog, outcome):
    import logging
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue, repository, index = MagicMock(), MagicMock(), MagicMock()
    entry = {"id": "e1", "type": "photo", "queue_status": "processing", "ingestion_revision": 3, "embedding_task_id": "task-1"}
    repository.get_entry.side_effect = [entry, None] if outcome == "stale" else None
    if outcome == "processing":
        repository.get_entry.return_value = entry
    repository.complete.return_value = False
    provider = MagicMock()
    provider.get_task = AsyncMock(return_value={"status": "processing"} if outcome == "processing" else {"status": "ready", "data": [{"embedding": [0.1]}]})
    service = EmbeddingStatusQueueService(queue=queue, provider=provider, repository=repository, index=index)
    with caplog.at_level(logging.INFO):
        await service.process_message({"msg_id": 1, "message": {"entry_id": "e1", "revision": 3, "task_id": "task-1"}})
    assert not any(record.getMessage() == "Entry embeddings completed" for record in caplog.records)


@pytest.mark.asyncio
async def test_malformed_status_message_still_logs_failure(caplog):
    import logging
    from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService

    queue = MagicMock()
    queue.read_messages.return_value = [{"msg_id": 7, "message": "{invalid"}]
    service = EmbeddingStatusQueueService(queue=queue, provider=MagicMock(), repository=MagicMock(), index=MagicMock())
    with caplog.at_level(logging.ERROR):
        await service.process_queue()
    record = next(record for record in caplog.records if record.getMessage() == "Embedding status processing failed")
    assert record.message_id == 7
    assert record.entry_id is None and record.task_id is None
