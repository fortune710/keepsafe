-- Run after both entry migrations in the disposable fixture database.
INSERT INTO public.entries(id, user_id, type, text_content) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'photo', 'first');
DO $$
DECLARE before_count bigint; after_count bigint;
BEGIN
  SELECT count(*) INTO before_count FROM pgmq.q_entry_ingestion_queue;
  UPDATE public.entries SET text_content = 'second' WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  SELECT count(*) INTO after_count FROM pgmq.q_entry_ingestion_queue;
  IF after_count <> before_count + 1 OR
     (SELECT queue_status FROM public.entries WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') <> 'processing'
  THEN RAISE EXCEPTION 'edit did not enqueue'; END IF;
  -- A second edit while processing creates a new revision and queue message.
  UPDATE public.entries SET text_content = 'third' WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF (SELECT count(*) FROM pgmq.q_entry_ingestion_queue) <> after_count + 1 THEN
    RAISE EXCEPTION 'edit during processing did not enqueue';
  END IF;
  PERFORM public.fail_entry_ingestion('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1);
  IF (SELECT queue_status FROM public.entries WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') <> 'processing' THEN
    RAISE EXCEPTION 'stale failure clobbered new revision';
  END IF;
  SELECT count(*) INTO before_count FROM pgmq.q_entry_ingestion_queue;
  UPDATE public.entries SET queue_status = 'complete' WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF (SELECT count(*) FROM pgmq.q_entry_ingestion_queue) <> before_count THEN
    RAISE EXCEPTION 'status-only update incorrectly enqueued';
  END IF;
END $$;
INSERT INTO public.entries(id, user_id, type) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'photo');
INSERT INTO public.time_capsules(entry_id, status) VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'locked');
DO $$ DECLARE before_count bigint; BEGIN
  SELECT count(*) INTO before_count FROM pgmq.q_entry_ingestion_queue;
  UPDATE public.entries SET text_content = 'hidden' WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  IF (SELECT count(*) FROM pgmq.q_entry_ingestion_queue) <> before_count THEN
    RAISE EXCEPTION 'locked capsule was enqueued';
  END IF;
  UPDATE public.time_capsules SET status = 'unlocked' WHERE entry_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  IF (SELECT count(*) FROM pgmq.q_entry_ingestion_queue) <> before_count + 1 OR
     (SELECT queue_status FROM public.entries WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') <> 'processing'
  THEN RAISE EXCEPTION 'unlocked capsule was not enqueued'; END IF;
END $$;
