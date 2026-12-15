import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFriendships } from '../use-friendships';
import { deviceStorage } from '@/services/device-storage';
import { FriendService } from '@/services/friend-service';

let mockUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: mockUserId ? { id: mockUserId } : null }) }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: { getFriends: jest.fn(), setFriends: jest.fn() } }));
jest.mock('@/services/friend-service', () => ({ FriendService: { getFriends: jest.fn() } }));
const cached = [{ id: 'cached' }];
const fresh = [{ id: 'fresh' }];
const setup = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
};
beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  (deviceStorage.getFriends as jest.Mock).mockResolvedValue(cached);
  (deviceStorage.setFriends as jest.Mock).mockResolvedValue(undefined);
});

test('uses saved friends while a network request is pending, then replaces them', async () => {
  let finish!: (value: unknown) => void;
  (FriendService.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { wrapper } = setup();
  const { result } = renderHook(() => useFriendships(), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(cached));
  expect(result.current.isLoading).toBe(false);
  await act(async () => finish(fresh));
  await waitFor(() => expect(result.current.data).toEqual(fresh));
  expect(deviceStorage.setFriends).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', fresh, expect.anything());
});

test('waits for saved data before refreshing so a slow storage read cannot overwrite fresh data', async () => {
  let finish!: (value: unknown) => void;
  (deviceStorage.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  (FriendService.getFriends as jest.Mock).mockResolvedValue(fresh);
  const { wrapper } = setup();
  const { result } = renderHook(() => useFriendships(), { wrapper });
  expect(FriendService.getFriends).not.toHaveBeenCalled();
  await act(async () => finish(cached));
  await waitFor(() => expect(result.current.data).toEqual(fresh));
});

test('retains cached friends when offline and isolates users', async () => {
  (FriendService.getFriends as jest.Mock).mockRejectedValue(new Error('offline'));
  (deviceStorage.getFriends as jest.Mock).mockImplementation(async id => id === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' ? cached : [{ id: 'user-b-friend' }]);
  const { wrapper } = setup();
  const { result, rerender } = renderHook<ReturnType<typeof useFriendships>, { id: string }>(({ id }) => { mockUserId = id; return useFriendships(); }, { initialProps: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, wrapper });
  await waitFor(() => expect(result.current.data).toEqual(cached));
  await waitFor(() => expect(result.current.error).toBeNull());
  rerender({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'user-b-friend' }]));
});

test('does not persist a response after its account query is cancelled', async () => {
  let finish!: (value: unknown) => void;
  (FriendService.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { wrapper, client } = setup();
  renderHook(() => useFriendships(), { wrapper });
  await waitFor(() => expect(FriendService.getFriends).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
  await act(async () => { await client.cancelQueries({ queryKey: ['friendships', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'] }); });
  await act(async () => finish(fresh));
  expect(deviceStorage.setFriends).not.toHaveBeenCalled();
});

test('rejects an invalid account ID before fetching friendships', async () => {
  mockUserId = 'invalid-id';
  const { wrapper } = setup();
  const { result } = renderHook(() => useFriendships(), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(cached));
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  expect(FriendService.getFriends).not.toHaveBeenCalled();
});
