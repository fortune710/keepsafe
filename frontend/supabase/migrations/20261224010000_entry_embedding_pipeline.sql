-- Recreate the dependent view after replacing its legacy queue column.
DROP VIEW IF EXISTS public.visible_entries;

-- Track an entry through submission and asynchronous embedding completion.
ALTER TABLE public.entries
    ADD COLUMN IF NOT EXISTS queue_status text NOT NULL DEFAULT 'ready',
    ADD COLUMN IF NOT EXISTS ingestion_revision bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS embedding_task_id text,
    ADD COLUMN IF NOT EXISTS embedding_task_revision bigint,
    ADD COLUMN IF NOT EXISTS embedding_submission_claim text,
    ADD COLUMN IF NOT EXISTS embedding_submission_until timestamptz;

ALTER TABLE public.entries ADD CONSTRAINT entries_queue_status_check
    CHECK (queue_status IN ('ready', 'processing', 'failed', 'complete'));
CREATE INDEX entries_ready_ingestion_idx ON public.entries (created_at, id) WHERE queue_status = 'ready';

-- Existing messages remain valid. A backfill claims rows atomically after deployment.
UPDATE public.entries SET queue_status = 'ready';
ALTER TABLE public.entries DROP COLUMN IF EXISTS is_enqueued;

CREATE VIEW public.visible_entries WITH (security_invoker = true) AS
    SELECT e.* FROM public.entries e WHERE NOT EXISTS (
        SELECT 1 FROM public.time_capsules tc WHERE tc.entry_id = e.id AND tc.status <> 'unlocked'
    );
GRANT SELECT ON public.visible_entries TO authenticated, anon, service_role;

-- Converted recordings are accessible only through short-lived signed URLs.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('keepsafe-ingestion-temp', 'keepsafe-ingestion-temp', false, 4000000000, ARRAY['audio/mpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$ BEGIN
    PERFORM pgmq.create('embedding_processing_status');
EXCEPTION WHEN duplicate_table OR unique_violation THEN NULL;
END $$;

DO $$ BEGIN
    PERFORM pgmq.create('entry_ingestion_queue');
EXCEPTION WHEN duplicate_table OR unique_violation THEN NULL;
END $$;

DO $$ BEGIN
    PERFORM pgmq.create('entry_ingestion_dlq');
EXCEPTION WHEN duplicate_table OR unique_violation THEN NULL;
END $$;

DO $$ BEGIN
    PERFORM pgmq.create('entry_ingestion_dead_queue');
EXCEPTION WHEN duplicate_table OR unique_violation THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.enqueue_entry_ingestion(p_entry_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE claimed_id uuid;
BEGIN
    UPDATE public.entries
       SET queue_status = 'processing', embedding_task_id = NULL, embedding_task_revision = NULL,
           embedding_submission_claim = NULL, embedding_submission_until = NULL
     WHERE id = p_entry_id AND queue_status IN ('ready', 'failed')
       AND NOT EXISTS (SELECT 1 FROM public.time_capsules tc WHERE tc.entry_id = p_entry_id AND tc.status <> 'unlocked')
     RETURNING id INTO claimed_id;
    IF claimed_id IS NULL THEN RETURN false; END IF;
    PERFORM pgmq.send('entry_ingestion_queue', jsonb_build_object(
        'entry_id', p_entry_id, 'operation', 'upsert', 'failure_count', 0));
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.enqueue_entry_ingestion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_entry_ingestion(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_entry_submission(p_entry_id uuid, p_revision bigint, p_claim text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE claimed uuid;
BEGIN
    UPDATE public.entries SET embedding_submission_claim = p_claim,
      embedding_submission_until = clock_timestamp() + interval '5 minutes'
    WHERE id = p_entry_id AND queue_status = 'processing' AND ingestion_revision = p_revision
      AND NOT EXISTS (SELECT 1 FROM public.time_capsules tc WHERE tc.entry_id = p_entry_id AND tc.status <> 'unlocked')
      AND (embedding_submission_claim IS NULL OR embedding_submission_until < clock_timestamp())
    RETURNING id INTO claimed;
    RETURN claimed IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.claim_entry_submission(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_entry_submission(uuid, bigint, text) TO service_role;

CREATE OR REPLACE FUNCTION public.release_entry_submission(p_entry_id uuid, p_claim text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.entries SET embedding_submission_claim = NULL, embedding_submission_until = NULL
  WHERE id = p_entry_id AND embedding_submission_claim = p_claim;
$$;
REVOKE ALL ON FUNCTION public.release_entry_submission(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_entry_submission(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.handoff_entry_embedding(
    p_entry_id uuid, p_revision bigint, p_task_id text, p_source_queue text,
    p_message_id bigint, p_temp_path text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE payload jsonb;
BEGIN
    IF p_source_queue NOT IN ('entry_ingestion_queue', 'entry_ingestion_dlq') THEN
        RAISE EXCEPTION 'Invalid source queue';
    END IF;
    PERFORM 1 FROM public.entries WHERE id = p_entry_id AND queue_status = 'processing'
        AND ingestion_revision = p_revision AND embedding_task_id = p_task_id
        AND embedding_submission_claim = p_source_queue || ':' || p_message_id::text FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    payload := jsonb_build_object('entry_id', p_entry_id, 'revision', p_revision,
                                  'task_id', p_task_id, 'failure_count', 0, 'submitted_at', clock_timestamp());
    IF p_temp_path IS NOT NULL THEN
        payload := payload || jsonb_build_object('temporary_object_path', p_temp_path);
    END IF;
    PERFORM pgmq.send('embedding_processing_status', payload);
    IF NOT pgmq.delete(p_source_queue, p_message_id) THEN
        RAISE EXCEPTION 'Source message missing';
    END IF;
    UPDATE public.entries SET embedding_submission_claim = NULL, embedding_submission_until = NULL
      WHERE id = p_entry_id;
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.handoff_entry_embedding(uuid, bigint, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handoff_entry_embedding(uuid, bigint, text, text, bigint, text) TO service_role;

CREATE OR REPLACE FUNCTION public.fail_entry_ingestion(p_entry_id uuid, p_revision bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.entries SET
      queue_status = CASE WHEN ingestion_revision = p_revision THEN 'failed' ELSE 'ready' END,
      embedding_task_id = NULL, embedding_task_revision = NULL,
      embedding_submission_claim = NULL, embedding_submission_until = NULL
    WHERE id = p_entry_id AND queue_status = 'processing'
      AND (embedding_task_revision IS NULL OR embedding_task_revision = p_revision);
END $$;
REVOKE ALL ON FUNCTION public.fail_entry_ingestion(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_entry_ingestion(uuid, bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_entry_queue_visibility(p_queue_name text, p_message_id bigint, p_seconds integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF p_queue_name NOT IN ('entry_ingestion_queue', 'entry_ingestion_dlq', 'embedding_processing_status')
       OR p_seconds < 1 OR p_seconds > 3600 THEN
        RAISE EXCEPTION 'Invalid queue visibility request';
    END IF;
    PERFORM pgmq.set_vt(p_queue_name, p_message_id, p_seconds);
    UPDATE public.entries SET embedding_submission_until = clock_timestamp() + make_interval(secs => p_seconds)
      WHERE embedding_submission_claim = p_queue_name || ':' || p_message_id::text;
END $$;
REVOKE ALL ON FUNCTION public.refresh_entry_queue_visibility(text, bigint, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_entry_queue_visibility(text, bigint, integer) TO service_role;

CREATE OR REPLACE FUNCTION keepsafe_internal.track_entry_ingestion_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF (NEW.content_url, NEW.type, NEW.attachments, NEW.text_content, NEW.music_tag, NEW.location_tag, NEW.created_at, NEW.user_id, NEW.shared_with,
        NEW.is_private, NEW.shared_with_everyone)
       IS DISTINCT FROM
       (OLD.content_url, OLD.type, OLD.attachments, OLD.text_content, OLD.music_tag, OLD.location_tag, OLD.created_at, OLD.user_id, OLD.shared_with,
        OLD.is_private, OLD.shared_with_everyone) THEN
        NEW.ingestion_revision := OLD.ingestion_revision + 1;
        IF OLD.queue_status <> 'processing' THEN
            NEW.queue_status := 'ready';
            NEW.embedding_task_id := NULL;
            NEW.embedding_task_revision := NULL;
        END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS track_entry_ingestion_revision ON public.entries;
CREATE TRIGGER track_entry_ingestion_revision BEFORE UPDATE ON public.entries
    FOR EACH ROW EXECUTE FUNCTION keepsafe_internal.track_entry_ingestion_revision();

-- Deliver deletions through the durable outbox so all vectors can be removed.
CREATE OR REPLACE FUNCTION keepsafe_internal.enqueue_entry_delete_webhook()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE payload jsonb; signing_secret text; signature text;
BEGIN
    payload := jsonb_build_object('type', 'DELETE', 'table', 'entries', 'schema', 'public',
                                  'record', NULL, 'old_record', jsonb_build_object('id', OLD.id));
    SELECT decrypted_secret INTO signing_secret FROM vault.decrypted_secrets
      WHERE name = 'keepsafe_webhook_secret';
    IF signing_secret IS NOT NULL AND signing_secret <> '' THEN
        signature := encode(extensions.hmac(convert_to(payload::text, 'UTF8'),
                            convert_to(signing_secret, 'UTF8'), 'sha256'), 'hex');
    END IF;
    INSERT INTO keepsafe_internal.webhook_outbox (source_table, payload, signature)
    VALUES ('entries', payload, signature);
    RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION keepsafe_internal.enqueue_entry_delete_webhook() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enqueue_entry_delete_webhook ON public.entries;
CREATE TRIGGER enqueue_entry_delete_webhook AFTER DELETE ON public.entries
    FOR EACH ROW EXECUTE FUNCTION keepsafe_internal.enqueue_entry_delete_webhook();
