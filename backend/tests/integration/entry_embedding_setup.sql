-- Run only in a new disposable Supabase Postgres database.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE SCHEMA IF NOT EXISTS keepsafe_internal;
CREATE SCHEMA IF NOT EXISTS vault;
CREATE TABLE vault.decrypted_secrets(name text, decrypted_secret text);
CREATE TABLE keepsafe_internal.webhook_outbox(source_table text, payload jsonb, signature text);
CREATE TABLE public.entries (
  id uuid PRIMARY KEY, user_id uuid, type text, content_url text, attachments jsonb,
  text_content text, music_tag text, location_tag text, created_at timestamptz,
  shared_with text[], is_private boolean, shared_with_everyone boolean,
  is_enqueued boolean DEFAULT false
);
CREATE TABLE public.time_capsules(entry_id uuid, status text);
CREATE VIEW public.visible_entries AS SELECT e.* FROM public.entries e WHERE NOT EXISTS (
  SELECT 1 FROM public.time_capsules tc WHERE tc.entry_id = e.id AND tc.status <> 'unlocked'
);
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
