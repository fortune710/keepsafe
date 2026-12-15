import { useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { resolveCaptureDiaryId } from '@/lib/last-used-diary';
import type { MediaCapture, MediaType } from '@/types/media';

export interface CaptureSession {
  id: string;
  userId?: string;
  type: MediaType;
  status: 'pending' | 'ready' | 'error';
  capture?: MediaCapture;
  diaryId?: string;
  diaryReady: boolean;
  error?: string;
}

const sessions = new Map<string, CaptureSession>();
const abandoned = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function update(id: string, patch: Partial<CaptureSession>) {
  const session = sessions.get(id);
  if (!session) return;
  const next = { ...session, ...patch };
  if (next.status !== 'error') next.status = next.capture && next.diaryReady ? 'ready' : 'pending';
  sessions.set(id, next);
  notify();
}

/** Begins a capture and resolves its destination independently of the native media operation. */
export function startCaptureSession(type: MediaType, userId?: string, diaryId?: string): string {
  const id = Crypto.randomUUID();
  sessions.set(id, { id, userId, type, status: 'pending', diaryId, diaryReady: Boolean(diaryId) || !userId });
  notify();
  if (!diaryId && userId) {
    void resolveCaptureDiaryId(undefined, userId).then((resolved) => update(id, { diaryId: resolved, diaryReady: true }), () => update(id, { diaryId: userId, diaryReady: true }));
  }
  return id;
}

/** Supplies completed native media; an abandoned pending capture is cleaned up. */
export function completeCaptureSession(id: string, capture: MediaCapture) {
  if (abandoned.delete(id)) {
    if (capture.uri.startsWith('file://')) void FileSystem.deleteAsync(capture.uri, { idempotent: true }).catch(() => {});
    return;
  }
  update(id, { capture });
}

export function failCaptureSession(id: string) {
  abandoned.delete(id);
  update(id, { status: 'error', error: 'Unable to finish this capture. Go back and try again.' });
}

/** Releases a session without deleting completed media that may be in the save queue. */
export function releaseCaptureSession(id: string) {
  const session = sessions.get(id);
  if (!session) return;
  if (!session.capture && session.status === 'pending') abandoned.add(id);
  sessions.delete(id);
  notify();
}

/** Observes a single in-flight capture without passing its file through route parameters. */
export function useCaptureSession(id?: string) {
  return useSyncExternalStore(subscribe, () => id ? sessions.get(id) : undefined, () => undefined);
}
