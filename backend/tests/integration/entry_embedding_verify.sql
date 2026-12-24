-- Execute after the migration against the disposable fixture database only.
INSERT INTO public.entries(id, user_id, type, attachments, shared_with, is_private, shared_with_everyone)
VALUES ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'photo', '[]', '{}', false, false);

DO $$ DECLARE message_id bigint; BEGIN
  IF NOT public.enqueue_entry_ingestion('11111111-1111-1111-1111-111111111111') THEN
    RAISE EXCEPTION 'eligible entry was not claimed';
  END IF;
  IF public.enqueue_entry_ingestion('11111111-1111-1111-1111-111111111111') THEN
    RAISE EXCEPTION 'entry was claimed twice';
  END IF;
  SELECT msg_id INTO message_id FROM pgmq.q_entry_ingestion_queue LIMIT 1;
  IF NOT public.claim_entry_submission('11111111-1111-1111-1111-111111111111', 0, 'entry_ingestion_queue:' || message_id::text) THEN
    RAISE EXCEPTION 'submission claim failed';
  END IF;
  IF public.claim_entry_submission('11111111-1111-1111-1111-111111111111', 0, 'other') THEN
    RAISE EXCEPTION 'duplicate submission claim succeeded';
  END IF;
  UPDATE public.entries SET embedding_task_id = 'task-1', embedding_task_revision = 0
    WHERE id = '11111111-1111-1111-1111-111111111111';
  IF NOT public.handoff_entry_embedding('11111111-1111-1111-1111-111111111111', 0, 'task-1', 'entry_ingestion_queue', message_id, NULL) THEN
    RAISE EXCEPTION 'handoff failed';
  END IF;
  IF (SELECT count(*) FROM pgmq.q_entry_ingestion_queue) <> 0
      OR (SELECT count(*) FROM pgmq.q_embedding_processing_status) <> 1 THEN
    RAISE EXCEPTION 'handoff did not move exactly one message';
  END IF;
  UPDATE public.entries SET text_content = 'changed' WHERE id = '11111111-1111-1111-1111-111111111111';
  IF (SELECT ingestion_revision FROM public.entries WHERE id = '11111111-1111-1111-1111-111111111111') <> 1 THEN
    RAISE EXCEPTION 'edit did not increment revision';
  END IF;
END $$;

INSERT INTO public.entries(id, user_id, type) VALUES
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'photo');
INSERT INTO public.time_capsules(entry_id, status) VALUES ('33333333-3333-3333-3333-333333333333', 'locked');
DO $$ BEGIN
  IF public.enqueue_entry_ingestion('33333333-3333-3333-3333-333333333333') THEN RAISE EXCEPTION 'locked capsule claimed'; END IF;
  IF EXISTS (SELECT 1 FROM public.visible_entries WHERE id = '33333333-3333-3333-3333-333333333333') THEN RAISE EXCEPTION 'locked capsule visible'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'keepsafe-ingestion-temp' AND public = false) THEN RAISE EXCEPTION 'temporary bucket is not private'; END IF;
END $$;
DELETE FROM public.entries WHERE id = '33333333-3333-3333-3333-333333333333';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM keepsafe_internal.webhook_outbox WHERE payload->>'type' = 'DELETE') THEN
    RAISE EXCEPTION 'deletion webhook missing';
  END IF;
END $$;
