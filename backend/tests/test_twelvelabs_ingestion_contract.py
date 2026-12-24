import pytest


def test_media_limits_enforce_type_specific_boundaries():
    from services.twelvelabs_ingestion import validate_media_size

    validate_media_size("photo", 32_000_000)
    validate_media_size("video", 4_000_000_000)
    with pytest.raises(ValueError, match="size"):
        validate_media_size("photo", 32_000_001)
    with pytest.raises(ValueError, match="size"):
        validate_media_size("audio", 4_000_000_001)
    with pytest.raises(ValueError, match="size"):
        validate_media_size("video", None)


def test_attachment_text_combines_actual_content():
    from services.twelvelabs_ingestion import attachment_text

    result = attachment_text([
        {"type": "text", "text": "At the beach"},
        {"type": "music", "music_tag": {"title": "Song", "artist": "Artist"}},
        {"type": "location", "location": "Lagos"},
    ])
    assert "At the beach" in result
    assert "Song" in result and "Artist" in result
    assert "Lagos" in result


def test_long_attachment_text_is_split_without_losing_unicode():
    from services.twelvelabs_ingestion import chunk_attachment_text

    original = "A diary entry 🌴 " * 500
    chunks = chunk_attachment_text(original)
    assert len(chunks) > 1
    assert "".join(chunks) == original
    assert all(len(chunk.encode("utf-8")) <= 1800 for chunk in chunks)


def test_entry_text_includes_caption_and_top_level_tags():
    from services.twelvelabs_ingestion import entry_text

    combined = entry_text({"text_content": "At home", "location_tag": "Lagos", "music_tag": "Song by Artist", "attachments": [{"type": "text", "text": "Family"}]})
    assert all(value in combined for value in ("At home", "Lagos", "Song by Artist", "Family"))


def test_vector_metadata_preserves_entry_and_identifies_segment():
    from services.twelvelabs_ingestion import vector_metadata

    entry = {"id": "entry-1", "user_id": "owner", "type": "video", "content_url": "https://example.test/video", "shared_with": ["friend"], "attachments": [], "created_at": "2026-01-01T00:00:00Z"}
    metadata = vector_metadata(entry, kind="visual", start=1.0, end=3.0)
    assert metadata["entry_id"] == "entry-1"
    assert metadata["user_id"] == "owner"
    assert metadata["shared_with"] == ["friend", "owner"]
    assert metadata["embedding_kind"] == "visual"
    assert metadata["start_seconds"] == 1.0
    assert metadata["end_seconds"] == 3.0
    assert "description" not in metadata


@pytest.mark.asyncio
async def test_submit_photo_uses_direct_url_and_returns_task_id():
    from unittest.mock import AsyncMock, MagicMock
    from services.twelvelabs_ingestion import TwelveLabsClient

    response = MagicMock()
    response.json.return_value = {"_id": "task-1", "status": "processing"}
    transport = AsyncMock()
    transport.post.return_value = response
    client = TwelveLabsClient("key", transport=transport)

    assert await client.submit_media("photo", "https://example.test/photo.jpg") == "task-1"
    payload = transport.post.call_args.kwargs["json"]
    assert payload["input_type"] == "image"
    assert payload["image"]["media_source"] == {"url": "https://example.test/photo.jpg"}
    assert payload["model_name"] == "marengo3.5"


@pytest.mark.asyncio
async def test_poll_preserves_ready_results():
    from unittest.mock import AsyncMock, MagicMock
    from services.twelvelabs_ingestion import TwelveLabsClient

    response = MagicMock()
    response.json.return_value = {"status": "ready", "data": [{"embedding": [0.1, 0.2]}]}
    transport = AsyncMock()
    transport.get.return_value = response
    client = TwelveLabsClient("key", transport=transport)
    result = await client.get_task("task-1")
    assert result["data"][0]["embedding"] == [0.1, 0.2]


@pytest.mark.parametrize("url", [
    "http://storage.example.test/storage/v1/object/public/media/file.mp4",
    "https://storage.example.test.evil.test/storage/v1/object/public/media/file.mp4",
    "https://user@storage.example.test/storage/v1/object/public/media/file.mp4",
    "https://storage.example.test/unrelated/path",
])
def test_media_size_check_rejects_untrusted_sources(url):
    from services.twelvelabs_ingestion import validate_storage_url

    with pytest.raises(ValueError):
        validate_storage_url(url, "https://storage.example.test")


def test_media_size_check_accepts_configured_storage_url():
    from services.twelvelabs_ingestion import validate_storage_url

    validate_storage_url(
        "https://storage.example.test/storage/v1/object/public/media/entry.mp4",
        "https://storage.example.test",
    )


def test_settings_load_twelvelabs_api_key(monkeypatch):
    import importlib
    import config

    with monkeypatch.context() as env:
        env.setenv("TWELVELABS_API_KEY", "test-key")
        assert importlib.reload(config).settings.TWELVELABS_API_KEY == "test-key"
    importlib.reload(config)


@pytest.mark.asyncio
async def test_inspect_media_rejects_unknown_or_oversized_length():
    from unittest.mock import AsyncMock, MagicMock
    from services.twelvelabs_ingestion import inspect_media_size

    response = MagicMock()
    transport = AsyncMock()
    transport.head.return_value = response
    url = "https://storage.example.test/storage/v1/object/public/media/p.jpg"
    response.headers = {}
    with pytest.raises(ValueError, match="size"):
        await inspect_media_size(url, "photo", "https://storage.example.test", transport=transport)
    response.headers = {"content-length": "32000001"}
    with pytest.raises(ValueError, match="size"):
        await inspect_media_size(url, "photo", "https://storage.example.test", transport=transport)
    response.headers = {"content-length": "32000000"}
    assert await inspect_media_size(url, "photo", "https://storage.example.test", transport=transport) == 32_000_000
    assert transport.head.call_args.kwargs["follow_redirects"] is False


def test_embedding_index_uses_new_model_dimensions(monkeypatch):
    from unittest.mock import MagicMock
    from config import pinecone_client

    client = MagicMock()
    client.list_indexes.return_value = []
    monkeypatch.setattr(pinecone_client, "get_pinecone_client", lambda: client)
    monkeypatch.setattr(pinecone_client.settings, "TWELVELABS_PINECONE_INDEX_NAME", "entries-marengo", raising=False)
    pinecone_client.get_embedding_index()
    assert client.create_index.call_args.kwargs["dimension"] == 512
    assert client.create_index.call_args.kwargs["name"] == "entries-marengo"


def test_embedding_index_rejects_existing_wrong_dimensions(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import MagicMock
    from config import pinecone_client

    client = MagicMock()
    client.list_indexes.return_value = [SimpleNamespace(name="entries-marengo")]
    client.describe_index.return_value.dimension = 768
    monkeypatch.setattr(pinecone_client, "get_pinecone_client", lambda: client)
    monkeypatch.setattr(pinecone_client.settings, "TWELVELABS_PINECONE_INDEX_NAME", "entries-marengo", raising=False)
    with pytest.raises(ValueError, match="512"):
        pinecone_client.get_embedding_index()
    client.Index.assert_not_called()
