# KeepSafe Backend API

FastAPI backend service for KeepSafe with TwelveLabs embeddings and Pinecone search.

## Features

- **Supabase Integration**: Database operations
- **TwelveLabs Integration**: Multimodal entry embeddings and text query embeddings
- **Google Gemini Integration**: Search routing and grounded chat summaries
- **Pinecone Integration**: Vector database for semantic search
- **Webhook Endpoints**: Process entry changes in real-time

## Setup

### 1. Install Dependencies

```bash
pip install -r requirements.txt
```

### 2. Configure Environment Variables

Copy the repository's environment template to `.env` and fill in your credentials:

```bash
cp ../.env.example .env
```

Required environment variables:
- `SUPABASE_URL`: Your Supabase project URL
- `SUPABASE_KEY`: Your Supabase service role key
- `GOOGLE_GENERATIVE_AI_API_KEY`: Your Google Gemini API key
- `PINECONE_API_KEY`: Your Pinecone API key
- `PINECONE_ENVIRONMENT`: Your Pinecone environment (e.g., "us-east-1")
- `PINECONE_INDEX_NAME`: Name for your Pinecone index (default: "keepsafe-entries")
- `TWELVELABS_API_KEY`: Your TwelveLabs API key
- `TWELVELABS_PINECONE_INDEX_NAME`: Marengo index name (default: "keepsafe-marengo")

### 3. Run the Server

```bash
# Development mode with auto-reload
uvicorn main:app --reload

# Production mode
uvicorn main:app --host 0.0.0.0 --port 8000
```

## API Endpoints

### Webhooks

- `POST /webhooks/entries`: Process entry changes (INSERT, UPDATE, DELETE)
- `GET /webhooks/health`: Health check for webhook service

### General

- `GET /`: Root endpoint
- `GET /health`: Health check

## Webhook Payload Format

```json
{
  "type": "INSERT",
  "table": "entries",
  "record": {
    "id": "entry-id",
    "user_id": "user-id",
    "type": "photo",
    "content_url": "https://...",
    ...
  }
}
```

## Entry ingestion

Set `TWELVELABS_API_KEY` and optionally `TWELVELABS_PINECONE_INDEX_NAME` (default `keepsafe-marengo`).
The Marengo index must have 512 dimensions. The legacy Pinecone index remains separate.
Production deployment validates the TwelveLabs secret before running migrations and deploying.

The entries webhook queues new entries. The scheduler processes queued messages, submits direct storage URLs to Marengo 3.5, and hands
task IDs to the embedding status queue. The status worker polls until ready, stores media and
attachment vectors, and marks the entry `complete`. A terminal failure marks it `failed`.
Only `ready` and `failed` entries can be queued. Changes to searchable entry fields increment
an ingestion revision and cause re-ingestion. Locked time capsules are excluded until unlocked.

Images above 32,000,000 bytes and audio or video above 4,000,000,000 bytes are rejected. The
worker requires a trustworthy storage `Content-Length`; it does not download media just to
measure it. M4A audio is streamed to temporary disk and converted with ffmpeg; the production
image installs ffmpeg. Converted audio is uploaded to the private `keepsafe-ingestion-temp`
bucket and submitted using a signed URL. The object is removed after the task finishes.
Ensure sufficient temporary disk space and a Supabase project upload limit that supports the
converted file size. The URL must remain accessible to TwelveLabs while it fetches the media.

Set `ENTRY_BACKFILL_ENABLED=true` to run the one-shot startup backfill. It scans visible
`ready` and `failed` entries in ID order and enqueues each eligible entry at most once per run.
`ENTRY_BACKFILL_BATCH_SIZE` controls page size (default 100). For production, set the GitHub
Actions secret `ENTRY_BACKFILL_ENABLED` to `true`; the deployment workflow defaults it to
`false` when the secret is absent. After the run, set the secret to `false` and deploy
the updated configuration so future backend restarts do not repeat the backfill.
Failed entries include permanent errors, so review them before enabling a retry. New entries
continue through the webhook, and changes or capsule unlocks queue through database triggers.
Search coverage grows as queued entries finish processing. Embedding a media file
does not generate a description or transcript. Chat summaries use existing entry text and
attachments, not invented descriptions of the media.

The database migration runs before the backend deployment. During that transition the old
backend may fail to process ingestion messages because `is_enqueued` has been removed. Keep
the interval short; enable the startup backfill to collect missed entries after deployment. The migration
and backend version should be rolled forward together. Because the two models produce
incompatible vectors, rolling back search requires restoring the previous backend and schema
and using the legacy index; backfilled Marengo vectors cannot be reused by the old model.

Submission uses a renewable queue lease and stores a provider task ID before atomically
handing off to the status queue. If the provider accepts a task but the process dies before
the task ID is saved, a retry may create a duplicate provider task and incur extra usage.

