import AsyncStorage from '@react-native-async-storage/async-storage';
import { deviceStorage } from '../device-storage';

const snapshot = [{ id: 'friendship' }] as any;

test('keeps account snapshots without an expiry and clears only the signed-out account', async () => {
  await deviceStorage.setFriends('storage-a', snapshot);
  await deviceStorage.setFriends('storage-b', snapshot);
  const raw = await AsyncStorage.getItem('friends_storage-a');
  expect(JSON.parse(raw!).expiresAt).toBeUndefined();
  await deviceStorage.clearFriends('storage-a');
  expect(await deviceStorage.getFriends('storage-a')).toBeNull();
  expect(await deviceStorage.getFriends('storage-b')).toEqual(snapshot);
  await deviceStorage.clearFriends('storage-b');
});

test('does not write a cancelled friendship response', async () => {
  const controller = new AbortController();
  controller.abort();
  await deviceStorage.setFriends('cancelled', snapshot, controller.signal);
  expect(await deviceStorage.getFriends('cancelled')).toBeNull();
});

test('retains old snapshots while reporting when profile data is stale', async () => {
  jest.useFakeTimers();
  await deviceStorage.setFriends('freshness', snapshot);
  expect(await deviceStorage.getFriendsSnapshot('freshness')).toEqual({ friends: snapshot, isFresh: true });
  jest.advanceTimersByTime(60 * 60 * 1000);
  expect(await deviceStorage.getFriendsSnapshot('freshness')).toEqual({ friends: snapshot, isFresh: false });
  await deviceStorage.clearFriends('freshness');
  jest.useRealTimers();
});

test('returns data and freshness from the same snapshot when a write races hydration', async () => {
  const old = [{ id: 'old' }] as any;
  const newer = [{ id: 'new' }] as any;
  await deviceStorage.setFriends('race', old);
  let complete!: (value: any) => void;
  const spy = jest.spyOn(deviceStorage, 'getFriends').mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const pending = deviceStorage.getFriendsSnapshot('race');
  await deviceStorage.setFriends('race', newer);
  complete(old);
  expect(await pending).toEqual({ friends: newer, isFresh: true });
  spy.mockRestore();
  await deviceStorage.clearFriends('race');
});
