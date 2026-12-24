"""One-shot, bounded scan to enqueue entries missed by normal webhook delivery."""

import asyncio
import logging

from database.tables import DatabaseTables

logger = logging.getLogger(__name__)


class EntryBackfillService:
    def __init__(self, supabase, *, batch_size: int):
        self.supabase = supabase
        self.batch_size = batch_size

    def _page(self, cursor):
        query = (self.supabase.table(DatabaseTables.VISIBLE_ENTRIES.value).select("id")
                 .in_("queue_status", ["ready", "failed"]).order("id"))
        if cursor is not None:
            query = query.gt("id", cursor)
        response = query.limit(self.batch_size).execute()
        if response.data is None:
            raise ValueError("Invalid entry backfill query response")
        return response.data

    def _claim(self, entry_id):
        response = self.supabase.rpc("enqueue_entry_ingestion", {"p_entry_id": entry_id}).execute()
        if response.data not in (True, False):
            raise ValueError("Invalid entry ingestion enqueue response")
        return response.data is True

    async def run(self):
        counts = {"scanned": 0, "queued": 0, "skipped": 0}
        cursor = None
        while True:
            entries = await asyncio.to_thread(self._page, cursor)
            if not entries:
                logger.info("Entry startup backfill completed", extra=counts)
                return counts
            for entry in entries:
                entry_id = entry["id"]
                queued = await asyncio.to_thread(self._claim, entry_id)
                counts["scanned"] += 1
                counts["queued" if queued else "skipped"] += 1
                cursor = entry_id
