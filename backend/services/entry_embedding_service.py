"""Submit entry media for TwelveLabs embedding and manage its vector index."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
import shutil
import tempfile
from urllib.parse import urlsplit

import httpx

from config import settings
from config.pinecone_client import get_embedding_index
from config.supabase_client import get_supabase_client
from services.twelvelabs_ingestion import MediaSizeError, TwelveLabsClient, inspect_media_size, validate_media_size


def temporary_audio_path(entry: dict) -> str | None:
    """Return the deterministic temporary object path when conversion is needed."""
    url = entry.get("content_url") or ""
    if entry.get("type") != "audio" or not urlsplit(url).path.lower().endswith((".m4a", ".mp4", ".aac")):
        return None
    return f"{entry['user_id']}/{entry['id']}-{entry['ingestion_revision']}.mp3"


class EntryEmbeddingService:
    """Submit a direct media URL after validating its size and preparing audio."""

    def __init__(self):
        self._client = None

    @property
    def client(self):
        if self._client is None:
            self._client = TwelveLabsClient(settings.TWELVELABS_API_KEY)
        return self._client

    async def submit_entry(self, entry: dict) -> str:
        media_type, url = entry.get("type"), entry.get("content_url")
        if not isinstance(url, str) or not media_type:
            raise ValueError("Entry media is missing")
        await inspect_media_size(url, media_type, settings.SUPABASE_URL)
        if temporary_audio_path(entry):
            url = await self._convert_audio(entry, url)
        return await self.client.submit_media(media_type, url)

    async def get_task(self, task_id: str) -> dict:
        return await self.client.get_task(task_id)

    async def aembed_query(self, text: str) -> list[float]:
        return await self.client.aembed_query(text)

    async def _convert_audio(self, entry: dict, source_url: str) -> str:
        """Stream a source to disk, convert to MP3 and upload a temporary object."""
        object_path = temporary_audio_path(entry)
        if not object_path:
            raise ValueError("Audio does not require conversion")
        with tempfile.TemporaryDirectory(prefix="keepsafe-embedding-") as tempdir:
            source = Path(tempdir) / "source.m4a"
            output = Path(tempdir) / "converted.mp3"
            size = 0
            async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=10), follow_redirects=False) as client:
                async with client.stream("GET", source_url) as response:
                    response.raise_for_status()
                    with source.open("wb") as target:
                        async for chunk in response.aiter_bytes():
                            size += len(chunk)
                            validate_media_size("audio", size)
                            if shutil.disk_usage(tempdir).free < 128_000_000:
                                raise OSError("Insufficient temporary storage for audio conversion")
                            target.write(chunk)
            proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-nostdin", "-v", "error", "-i", str(source), "-vn", "-codec:a", "libmp3lame",
                "-y", str(output), stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
            )
            async def watch_output():
                while proc.returncode is None:
                    if (output.exists() and output.stat().st_size > 4_000_000_000) or shutil.disk_usage(tempdir).free < 128_000_000:
                        proc.kill()
                        return False
                    await asyncio.sleep(1)
                return True

            watcher = asyncio.create_task(watch_output())
            try:
                await asyncio.wait_for(proc.communicate(), timeout=3600)
                if watcher.done() and not watcher.result():
                    raise MediaSizeError("Converted audio exceeds temporary storage limits")
            except asyncio.TimeoutError as exc:
                proc.kill()
                await proc.wait()
                raise ValueError("Audio conversion timed out") from exc
            finally:
                watcher.cancel()
                await asyncio.gather(watcher, return_exceptions=True)
            if proc.returncode:
                raise ValueError("Audio conversion failed")
            validate_media_size("audio", os.path.getsize(output))
            bucket = get_supabase_client().storage.from_("keepsafe-ingestion-temp")
            await asyncio.to_thread(bucket.upload, object_path, str(output), {"content-type": "audio/mpeg", "upsert": "true"})
            result = await asyncio.to_thread(bucket.create_signed_url, object_path, 604800)
            signed_url = result.get("signedURL") or result.get("signedUrl")
            if not signed_url:
                raise ValueError("Failed to create temporary audio URL")
            return signed_url

    async def delete_entry(self, entry_id: str) -> bool:
        try:
            index = await asyncio.to_thread(get_embedding_index)
            await asyncio.to_thread(index.delete, filter={"entry_id": {"$eq": entry_id}})
            return True
        except Exception:
            return False


def create_entry_embedding_service() -> EntryEmbeddingService:
    return EntryEmbeddingService()
