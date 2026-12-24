-- Re-ingest relevant edits without a periodic entries scan. Claiming and sending
-- the new queue message occur in the same transaction as the edit.
CREATE OR REPLACE FUNCTION keepsafe_internal.enqueue_changed_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.ingestion_revision IS DISTINCT FROM OLD.ingestion_revision THEN
        UPDATE public.entries
           SET queue_status = 'ready', embedding_task_id = NULL, embedding_task_revision = NULL,
               embedding_submission_claim = NULL, embedding_submission_until = NULL
         WHERE id = NEW.id;
        PERFORM public.enqueue_entry_ingestion(NEW.id);
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION keepsafe_internal.enqueue_changed_entry() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enqueue_changed_entry AFTER UPDATE ON public.entries
    FOR EACH ROW EXECUTE FUNCTION keepsafe_internal.enqueue_changed_entry();

-- Entries in locked capsules are intentionally skipped by the webhook and backfill.
-- Queue them when the capsule becomes available.
CREATE OR REPLACE FUNCTION keepsafe_internal.enqueue_unlocked_capsule_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.status = 'unlocked' AND OLD.status IS DISTINCT FROM NEW.status
       AND EXISTS (SELECT 1 FROM public.entries WHERE id = NEW.entry_id AND queue_status = 'ready') THEN
        PERFORM public.enqueue_entry_ingestion(NEW.entry_id);
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION keepsafe_internal.enqueue_unlocked_capsule_entry() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enqueue_unlocked_capsule_entry AFTER UPDATE ON public.time_capsules
    FOR EACH ROW EXECUTE FUNCTION keepsafe_internal.enqueue_unlocked_capsule_entry();

-- A failed old revision must not reset a newer revision that is already queued.
CREATE OR REPLACE FUNCTION public.fail_entry_ingestion(p_entry_id uuid, p_revision bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.entries SET queue_status = 'failed',
      embedding_task_id = NULL, embedding_task_revision = NULL,
      embedding_submission_claim = NULL, embedding_submission_until = NULL
    WHERE id = p_entry_id AND queue_status = 'processing' AND ingestion_revision = p_revision
      AND (embedding_task_revision IS NULL OR embedding_task_revision = p_revision);
END $$;
REVOKE ALL ON FUNCTION public.fail_entry_ingestion(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_entry_ingestion(uuid, bigint) TO service_role;
