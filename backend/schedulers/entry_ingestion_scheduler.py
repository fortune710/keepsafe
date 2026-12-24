import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger

from queue_constants import ENTRY_INGESTION_INTERVAL_MINUTES
from services.queues.entry_ingestion_queue_service import EntryIngestionQueueService
from services.queues.embedding_status_queue_service import EmbeddingStatusQueueService, EntryEmbeddingRepository
from config.pinecone_client import get_embedding_index
from config import settings
from services.entry_backfill_service import EntryBackfillService
logger = logging.getLogger(__name__)


class EntryIngestionScheduler:
    """Scheduler for processing queued entry ingestion jobs."""

    def __init__(self):
        self.scheduler = AsyncIOScheduler()
        self.entry_ingestion_service = EntryIngestionQueueService()
        self.interval_minutes = ENTRY_INGESTION_INTERVAL_MINUTES
        self.is_running = False

    def start(self):
        if self.is_running:
            logger.warning("Entry ingestion scheduler is already running", extra={"job_id": "process_entry_ingestion_queue"})
            return

        self.scheduler.add_job(
            self._process_queue_job,
            trigger=IntervalTrigger(minutes=self.interval_minutes),
            id="process_entry_ingestion_queue",
            name="Process Entry Ingestion Queue",
            replace_existing=True,
            misfire_grace_time=60,
            coalesce=True,
        )
        self.scheduler.add_job(
            self._process_status_job,
            trigger=IntervalTrigger(minutes=self.interval_minutes),
            id="process_embedding_status_queue",
            name="Process Embedding Status Queue",
            replace_existing=True,
            misfire_grace_time=60,
            coalesce=True,
        )
        if settings.ENTRY_BACKFILL_ENABLED:
            self.scheduler.add_job(
                self._run_backfill, trigger="date", id="entry_startup_backfill",
                name="Enqueue existing entries for ingestion", replace_existing=True,
                misfire_grace_time=None,
            )
        self.scheduler.start()
        self.is_running = True
        logger.info(
            "Entry ingestion scheduler started",
            extra={"job_id": "process_entry_ingestion_queue", "interval_minutes": self.interval_minutes},
        )

    def stop(self):
        if not self.is_running:
            logger.warning("Entry ingestion scheduler is not running", extra={"job_id": "process_entry_ingestion_queue"})
            return

        self.scheduler.shutdown(wait=True)
        self.is_running = False
        logger.info("Entry ingestion scheduler stopped", extra={"job_id": "process_entry_ingestion_queue"})

    async def _process_queue_job(self):
        try:
            logger.info("Starting scheduled entry ingestion queue processing", extra={"job_id": "process_entry_ingestion_queue"})
            await self.entry_ingestion_service.process_dlq()
            stats = await self.entry_ingestion_service.process_queue()
            logger.info("Scheduled entry ingestion processing completed", extra={"job_id": "process_entry_ingestion_queue", "stats": stats})
        except Exception:
            logger.exception("Scheduled entry ingestion processing failed", extra={"job_id": "process_entry_ingestion_queue"})

    async def _run_backfill(self):
        try:
            await EntryBackfillService(
                self.entry_ingestion_service.supabase, batch_size=settings.ENTRY_BACKFILL_BATCH_SIZE
            ).run()
        except Exception:
            logger.exception("Entry startup backfill failed")

    async def _process_status_job(self):
        """Poll provider tasks independently of potentially slow submissions."""
        try:
            class LazyIndex:
                def upsert(self, **kwargs):
                    return get_embedding_index().upsert(**kwargs)

                def delete(self, **kwargs):
                    return get_embedding_index().delete(**kwargs)

            service = self.entry_ingestion_service
            status_service = EmbeddingStatusQueueService(
                queue=service.queue_service,
                provider=service.ingestion_service,
                repository=EntryEmbeddingRepository(service.supabase),
                index=LazyIndex(),
            )
            await status_service.process_queue()
        except Exception:
            logger.exception("Scheduled embedding status processing failed", extra={"job_id": "process_embedding_status_queue"})
