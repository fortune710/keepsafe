import { supabase } from '@/lib/supabase';
import { TABLES, STORAGE_BUCKETS, UPLOAD_PATHS } from '@/constants/supabase';
import { Database } from '@/types/database';
import { MediaCapture } from '@/types/media';
import { convertToArrayBuffer, getContentType, getFileExtension, getTimefromTimezone } from '@/lib/utils';
import { RenderedMediaCanvasItem } from '@/types/capture';
import { deviceStorage } from './device-storage';
import { XpService } from './xp-service';
import { reconcileStreakReminders } from './streak-reminder';
import { EntryService } from './entry-service';
import { TimeCapsuleService } from './time-capsule-service';
import { TimeCapsuleDraft } from '@/components/capture/time-capsule-config';
import { logger } from '@/lib/logger';
import { rememberLastUsedDiary } from '@/lib/last-used-diary';

type Entry = Database['public']['Tables']['entries']['Row'];
type EntryInsert = Database['public']['Tables']['entries']['Insert'];

interface EntryProcessingData {
  entryId: string;
  userId: string;
  diaryId?: string;
  capture: MediaCapture;
  textContent: string;
  musicTag?: string;
  locationTag?: string;
  isPrivate: boolean;
  isEveryone: boolean;
  selectedFriends: string[];
  attachments: RenderedMediaCanvasItem[];
  idempotencyKey: string;
  timeCapsule?: TimeCapsuleDraft | null;
}

const TIME_CAPSULE_CREATE_MAX_ATTEMPTS = 3;

const createTimeCapsuleWithRetry = async (
  entry: EntryInsert,
  draft: TimeCapsuleDraft,
): Promise<Entry> => {
  for (let attempt = 1; attempt <= TIME_CAPSULE_CREATE_MAX_ATTEMPTS; attempt++) {
    const result = await TimeCapsuleService.createEntryAndCapsule(entry, draft);
    if (result.success && result.data) return result.data;
    if (attempt < TIME_CAPSULE_CREATE_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  }
  throw new Error('Failed to save time capsule. Please retry.');
};

// A lightweight foreground queue persisted to device storage.
// This avoids relying on background task registration and runs while the app is active.
const QUEUE_STORAGE_KEY = 'entry_processing_queue';
let isProcessingQueue = false;
let inMemoryQueue: EntryProcessingData[] | null = null;
let queueLock: Promise<unknown> = Promise.resolve();
async function updateQueue(update: (queue: EntryProcessingData[]) => EntryProcessingData[]): Promise<void> {
  const operation = queueLock.then(async () => saveQueue(update([...(await loadQueue())])));
  queueLock = operation.catch(() => undefined);
  await operation;
}

const loadQueue = async (): Promise<EntryProcessingData[]> => {
  if (inMemoryQueue) return inMemoryQueue;
  try {
    const existing = await deviceStorage.getItem<EntryProcessingData[]>(QUEUE_STORAGE_KEY);
    inMemoryQueue = Array.isArray(existing) ? existing : [];
  } catch {
    inMemoryQueue = [];
  }
  return inMemoryQueue!;
};

const saveQueue = async (queue: EntryProcessingData[]): Promise<void> => {
  inMemoryQueue = queue;
  await deviceStorage.setItem(QUEUE_STORAGE_KEY, queue);
};

/**
 * Uploads media to Supabase storage
 */
const uploadMedia = async (
  file: string,
  userId: string,
  fileName: string,
  contentType: string,
  reuseExisting = false,
): Promise<string | null> => {
  const filePath = UPLOAD_PATHS.MEDIA(userId, fileName);

  try {
    const uploadData = await convertToArrayBuffer(file);

    const { data, error } = await supabase.storage
      .from(STORAGE_BUCKETS.MEDIA)
      .upload(filePath, uploadData, {
        cacheControl: '3600',
        upsert: false,
        contentType
      });

    if (error) {
      const storageError = error as { status?: number; statusCode?: string | number };
      if (reuseExisting && (storageError.status === 409 || String(storageError.statusCode) === '409')) {
        return supabase.storage.from(STORAGE_BUCKETS.MEDIA).getPublicUrl(filePath).data.publicUrl;
      }
      console.error('Upload error:', error);
      return null;
    }

    const { data: { publicUrl } } = supabase.storage
      .from(STORAGE_BUCKETS.MEDIA)
      .getPublicUrl(data.path);

    return publicUrl;

  } catch (error) {
    console.error('Upload failed:', error);
    return null;
  }
};

/**
 * Processes an entry in the background
 */
const processEntry = async (data: EntryProcessingData): Promise<{ success: boolean; entry?: Entry; error?: string }> => {
  const isTimeCapsule = !!data.timeCapsule;

  try {
    console.log('Processing entry in background:', data.entryId);

    // Time capsule entries were never added via addOptimisticEntry (they must not appear in
    // the main feed even optimistically), so device-storage's entries cache has no temp
    // placeholder for them - skip touching that cache entirely for capsule entries, since
    // replaceEntry() unconditionally prepends when no temp match is found, which would leak
    // a locked capsule entry into the main feed client-side regardless of server-side RLS.
    if (!isTimeCapsule) {
      await deviceStorage.updateEntry(data.userId, data.entryId, {
        status: 'processing',
        processingStartedAt: new Date().toISOString()
      });
      deviceStorage.emit('entryStatusChanged', {
        userId: data.userId,
        entryId: data.entryId,
        status: 'processing'
      });
    }

    // Reuse the entry row if it already exists - this is what makes a retry after a
    // partial success (entry created, but e.g. time capsule creation below failed) safe:
    // re-running the upload+insert would otherwise fail on the id's unique constraint.
    let entry: Entry;
    const { data: existingEntry } = isTimeCapsule ? { data: null } : await supabase
      .from(TABLES.ENTRIES)
      .select('*')
      .eq('id', data.entryId)
      .maybeSingle();

    if (existingEntry) {
      entry = existingEntry as Entry;
    } else {
      let finalContentUrl = data.capture.uri;

      try {
        const timestamp = Date.now();
        const fileExtension = getFileExtension(data.capture.type);
        const fileName = isTimeCapsule ? `${data.entryId}.${fileExtension}` : `${data.capture.type}_${timestamp}.${fileExtension}`;
        const contentType = getContentType(data.capture.type);

        const uploadedUrl = await uploadMedia(data.capture.uri, data.userId, fileName, contentType, isTimeCapsule);

        if (!uploadedUrl) {
          throw new Error('Failed to upload media to storage');
        }

        finalContentUrl = uploadedUrl;
      } catch (uploadError) {
        console.error('Media upload error:', uploadError);
        throw new Error('Failed to upload media. Please try again.');
      }

      const sharedWith = isTimeCapsule ? [] : data.isPrivate ? [data.userId] : [data.userId, ...data.selectedFriends];

      const createdAt = getTimefromTimezone().toISOString();

      const newEntry: EntryInsert = {
        id: data.entryId as any,
        user_id: data.userId,
        diary_id: data.diaryId || data.userId,
        type: data.capture.type as 'photo' | 'video' | 'audio',
        shared_with: sharedWith,
        content_url: finalContentUrl,
        text_content: data.textContent || null,
        music_tag: data.musicTag || null,
        location_tag: data.locationTag || null,
        is_private: data.isPrivate,
        shared_with_everyone: isTimeCapsule ? false : data.isEveryone,
        attachments: data.attachments,
        created_at: createdAt,
        updated_at: createdAt,
        metadata: data.capture.metadata ? JSON.parse(JSON.stringify(data.capture.metadata)) : null,
      };

      if (data.timeCapsule) {
        entry = await createTimeCapsuleWithRetry(newEntry, data.timeCapsule);
      } else {
        const result = await EntryService.createEntry(data.userId, newEntry);
        if (!result.success || !result.data) throw new Error(result.error || 'Failed to create entry');
        entry = result.data;
      }
    }

    try {
      await rememberLastUsedDiary(data.userId, data.diaryId || data.userId);
    } catch (error) {
      logger.warn('Unable to remember the last used diary', error);
    }

    if (isTimeCapsule) {
      // No entries-cache update here (see the guard above) - the Time Capsule tab already
      // reflects this via its own optimistic capsule entry and Realtime subscription.
      console.log('Time capsule entry processed successfully:', data.entryId);
      return { success: true, entry };
    }

    // Update status to completed and ensure real entry replaces temp in storage
    // Ensure profile is present; fetch if needed
    let profile = (entry as any).profile;
    if (!profile) {
      try {
        const { data: profileData } = await supabase
          .from(TABLES.PROFILES)
          .select('*')
          .eq('id', data.userId)
          .single();
        profile = profileData || null;
      } catch {
        profile = null;
      }
    }

    const entryWithProfile = { ...(entry as any), profile };

    await deviceStorage.replaceEntry(
      data.userId,
      data.entryId,
      { ...entryWithProfile, status: 'completed', processingCompletedAt: new Date().toISOString() }
    );
    deviceStorage.emit('entryStatusChanged', {
      userId: data.userId,
      entryId: data.entryId,
      status: 'completed',
      entry: entryWithProfile
    });

    console.log('Entry processed successfully:', data.entryId);
    return { success: true, entry };

  } catch (error) {
    console.error('Background processing error:', error);

    // Time capsule entries never entered the entries-cache, so there's nothing to mark
    // failed there; the stale optimistic capsule card clears on the Time Capsule tab's
    // next refetch (Realtime reconnect / app foreground).
    if (!isTimeCapsule) {
      await deviceStorage.updateEntry(data.userId, data.entryId, {
        status: 'failed',
        processingFailedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      deviceStorage.emit('entryStatusChanged', {
        userId: data.userId,
        entryId: data.entryId,
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  }
};

// Starts processing the queue in the foreground while the app is active
export async function startForegroundQueueProcessor(): Promise<void> {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    let next: EntryProcessingData | undefined;
    const attempted = new Set<string>();
    while ((next = (await loadQueue()).find((item) => !attempted.has(item.idempotencyKey)))) {
      attempted.add(next.idempotencyKey);
      try {
        logger.info('Processing entry in foreground:', next.entryId);
        // The server assigns the streak day at insertion, so update the zone first.
        await XpService.syncDeviceTimeZone(next.userId);
        const result = await processEntry(next);
        if (!result.success) {
          // Keep transient failures in the persisted queue and keep their XP provisional.
          if (!/invalid|not authorized|permission denied/i.test(result.error || '')) continue;
          await XpService.discard(next.userId, next.entryId).catch(() => undefined);
        }
        await updateQueue(queue => queue.filter((item) => item.idempotencyKey !== next!.idempotencyKey));
        if (result.success) await XpService.refresh(next.userId).catch(() => undefined);
        await reconcileStreakReminders(next.userId).catch(() => undefined);
      } catch (err) {
        logger.error('Queue item processing failed, leaving as-is for retry:', err);
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

/**
 * Schedules a background task for entry processing
 */
export async function scheduleEntryProcessing(data: EntryProcessingData): Promise<void> {
  try {
    let added = false;
    await updateQueue(queue => {
      if (queue.some(item => item.idempotencyKey === data.idempotencyKey)) return queue;
      added = true;
      return [...queue, data];
    });
    if (!added) return;
    await reconcileStreakReminders(data.userId).catch(() => undefined);
    console.log('Queued entry for processing:', data.entryId);
    await XpService.estimate(data.userId, data.entryId).catch(() => undefined);

    // Mark entry as pending in storage immediately
    await deviceStorage.updateEntry(data.userId, data.entryId, {
      status: 'pending',
      processingStartedAt: null,
      processingCompletedAt: null,
      processingFailedAt: null,
      error: null
    });

    // Kick the processor
    void startForegroundQueueProcessor();

  } catch (err) {
    console.error('Failed to schedule background task:', err);

    // Update status to failed if scheduling fails
    await deviceStorage.updateEntry(data.userId, data.entryId, {
      status: 'failed',
      processingFailedAt: new Date().toISOString(),
      error: 'Failed to schedule background processing'
    });
  }
}

/**
 * Retries a failed entry processing
 */
export async function retryEntryProcessing(data: EntryProcessingData): Promise<void> {
  // Reset status to pending
  await deviceStorage.updateEntry(data.userId, data.entryId, {
    status: 'pending',
    processingStartedAt: null,
    processingCompletedAt: null,
    processingFailedAt: null,
    error: null
  });

  await updateQueue(queue => queue.some(item => item.idempotencyKey === data.idempotencyKey) ? queue : [...queue, data]);
  await reconcileStreakReminders(data.userId).catch(() => undefined);
  await XpService.estimate(data.userId, data.entryId).catch(() => undefined);
  void startForegroundQueueProcessor();
}
