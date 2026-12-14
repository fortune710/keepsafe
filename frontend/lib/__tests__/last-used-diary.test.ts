import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceStorageKeys } from '../keys';
import { preloadCaptureDiaryId, rememberLastUsedDiary, resolveCaptureDiaryId } from '../last-used-diary';

beforeEach(async () => { await AsyncStorage.clear(); });

test('uses the user ID when no last-used diary exists', async () => {
  await expect(resolveCaptureDiaryId(undefined, 'user-1')).resolves.toBe('user-1');
});
test('remembers the uploaded diary and restores it for the same user', async () => {
  await rememberLastUsedDiary('user-1', 'diary-2');
  await expect(AsyncStorage.getItem(await DeviceStorageKeys.lastUsedDiary())).resolves.toBe('diary-2');
  await expect(resolveCaptureDiaryId(undefined, 'user-1')).resolves.toBe('diary-2');
});
test('an explicit diary takes precedence over the last-used diary', async () => {
  await rememberLastUsedDiary('user-1', 'diary-2');
  await expect(resolveCaptureDiaryId('diary-3', 'user-1')).resolves.toBe('diary-3');
});
test('does not use a different user’s last-used diary', async () => {
  await rememberLastUsedDiary('user-1', 'diary-2');
  await expect(resolveCaptureDiaryId(undefined, 'user-2')).resolves.toBe('user-2');
});
test('defaults to the user ID if storage cannot be read', async () => {
  const spy = jest.spyOn(AsyncStorage, 'multiGet').mockRejectedValueOnce(new Error('unavailable'));
  await expect(preloadCaptureDiaryId('user-1', true)).resolves.toBe('user-1');
  spy.mockRestore();
});

test('retries a failed preload when storage becomes available', async () => {
  const userId = 'user-retry';
  await AsyncStorage.multiSet([[await DeviceStorageKeys.lastUsedDiary(), 'saved-diary'], [await DeviceStorageKeys.lastUsedDiaryUser(), userId]]);
  const spy = jest.spyOn(AsyncStorage, 'multiGet').mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce([[await DeviceStorageKeys.lastUsedDiary(), 'saved-diary'], [await DeviceStorageKeys.lastUsedDiaryUser(), userId]]);
  await expect(preloadCaptureDiaryId(userId, true)).resolves.toBe(userId);
  await expect(resolveCaptureDiaryId(undefined, userId)).resolves.toBe('saved-diary');
  spy.mockRestore();
});

test('a late preload cannot replace a newer saved destination', async () => {
  let finish!: (value: [string, string | null][]) => void;
  const spy = jest.spyOn(AsyncStorage, 'multiGet').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const pending = preloadCaptureDiaryId('user-race', true);
  await Promise.resolve();
  await Promise.resolve();
  await rememberLastUsedDiary('user-race', 'new-diary');
  finish([['diary', 'old-diary'], ['user', 'user-race']]);
  await pending;
  await expect(resolveCaptureDiaryId(undefined, 'user-race')).resolves.toBe('new-diary');
  spy.mockRestore();
});

test('a capture already waiting for an older read uses a newer saved diary', async () => {
  let finish!: (value: [string, string | null][]) => void;
  const spy = jest.spyOn(AsyncStorage, 'multiGet').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  void preloadCaptureDiaryId('user-waiting', true);
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  const resolving = resolveCaptureDiaryId(undefined, 'user-waiting');
  await rememberLastUsedDiary('user-waiting', 'new-diary');
  finish([['diary', 'old-diary'], ['user', 'user-waiting']]);
  await expect(resolving).resolves.toBe('new-diary');
  spy.mockRestore();
});
