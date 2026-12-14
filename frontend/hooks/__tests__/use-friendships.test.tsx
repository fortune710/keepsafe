import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFriendships } from '../use-friendships';
import { deviceStorage } from '@/services/device-storage';
import { FriendService } from '@/services/friend-service';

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
  (deviceStorage.getFriends as jest.Mock).mockResolvedValue(cached);
  (deviceStorage.setFriends as jest.Mock).mockResolvedValue(undefined);
});

test('uses saved friends while a network request is pending, then replaces them', async () => {
  let finish!: (value: unknown) => void;
  (FriendService.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { wrapper } = setup();
  const { result } = renderHook(() => useFriendships('user-a'), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(cached));
  expect(result.current.isLoading).toBe(false);
  await act(async () => finish(fresh));
  await waitFor(() => expect(result.current.data).toEqual(fresh));
  expect(deviceStorage.setFriends).toHaveBeenCalledWith('user-a', fresh, expect.anything());
});

test('waits for saved data before refreshing so a slow storage read cannot overwrite fresh data', async () => {
  let finish!: (value: unknown) => void;
  (deviceStorage.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  (FriendService.getFriends as jest.Mock).mockResolvedValue(fresh);
  const { wrapper } = setup();
  const { result } = renderHook(() => useFriendships('user-a'), { wrapper });
  expect(FriendService.getFriends).not.toHaveBeenCalled();
  await act(async () => finish(cached));
  await waitFor(() => expect(result.current.data).toEqual(fresh));
});

test('retains cached friends when offline and isolates users', async () => {
  (FriendService.getFriends as jest.Mock).mockRejectedValue(new Error('offline'));
  (deviceStorage.getFriends as jest.Mock).mockImplementation(async id => id === 'user-a' ? cached : [{ id: 'user-b-friend' }]);
  const { wrapper } = setup();
  const { result, rerender } = renderHook<ReturnType<typeof useFriendships>, { id: string }>(({ id }) => useFriendships(id), { initialProps: { id: 'user-a' }, wrapper });
  await waitFor(() => expect(result.current.data).toEqual(cached));
  await waitFor(() => expect(result.current.error).toBeNull());
  rerender({ id: 'user-b' });
  await waitFor(() => expect(result.current.data).toEqual([{ id: 'user-b-friend' }]));
});

test('does not persist a response after its account query is cancelled', async () => {
  let finish!: (value: unknown) => void;
  (FriendService.getFriends as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const { wrapper, client } = setup();
  renderHook(() => useFriendships('user-a'), { wrapper });
  await waitFor(() => expect(FriendService.getFriends).toHaveBeenCalledWith('user-a'));
  await act(async () => { await client.cancelQueries({ queryKey: ['friendships', 'user-a'] }); });
  await act(async () => finish(fresh));
  expect(deviceStorage.setFriends).not.toHaveBeenCalled();
});
