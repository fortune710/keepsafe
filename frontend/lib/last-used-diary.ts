import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceStorageKeys } from '@/lib/keys';

const cachedDestinations = new Map<string, Promise<string | undefined>>();
const pendingWrites = new Map<string, Promise<void>>();

/** Start resolving the signed-in user's last destination before a capture is made. */
export function preloadCaptureDiaryId(userId?: string, refresh = false): Promise<string | undefined> {
  if (!userId) return Promise.resolve(undefined);
  if (!refresh && cachedDestinations.has(userId)) return cachedDestinations.get(userId)!;
  let pending!: Promise<string | undefined>;
  pending = (async () => {
    await pendingWrites.get(userId)?.catch(() => {});
    try { return await readCaptureDiaryId(userId); }
    catch {
      if (cachedDestinations.get(userId) === pending) cachedDestinations.delete(userId);
      return userId;
    }
  })();
  cachedDestinations.set(userId, pending);
  return pending;
}

async function readCaptureDiaryId(userId: string): Promise<string | undefined> {
  const values = await AsyncStorage.multiGet([
    await DeviceStorageKeys.lastUsedDiary(),
    await DeviceStorageKeys.lastUsedDiaryUser(),
  ]);
  return values[1][1] === userId && values[0][1] ? values[0][1] : userId;
}

/** Resolve the destination at navigation time, preferring an explicit diary. */
export async function resolveCaptureDiaryId(diaryId?: string, userId?: string): Promise<string | undefined> {
  if (diaryId) return diaryId;
  if (!userId) return undefined;

  for (;;) {
    const pending = preloadCaptureDiaryId(userId);
    const value = await pending;
    const write = pendingWrites.get(userId);
    if (write) await write.catch(() => {});
    const current = cachedDestinations.get(userId);
    if ((!current || current === pending) && !pendingWrites.has(userId)) return value;
  }
}

/** Remember the destination only after an entry has been uploaded successfully. */
export async function rememberLastUsedDiary(userId: string, diaryId: string): Promise<void> {
  const previous = pendingWrites.get(userId);
  const write = (async () => {
    await previous?.catch(() => {});
    await AsyncStorage.multiSet([
      [await DeviceStorageKeys.lastUsedDiary(), diaryId],
      [await DeviceStorageKeys.lastUsedDiaryUser(), userId],
    ]);
    cachedDestinations.set(userId, Promise.resolve(diaryId));
  })();
  pendingWrites.set(userId, write);
  try { await write; } finally { if (pendingWrites.get(userId) === write) pendingWrites.delete(userId); }
}
