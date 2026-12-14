import React from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFriends } from '../use-friends';
import { deviceStorage } from '@/services/device-storage';

const mockUpdate = jest.fn();
const mockEq = jest.fn().mockResolvedValue({ error: null });
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'account-b' }, profile: { id: 'account-a' } }) }));
jest.mock('@/hooks/use-friendships', () => ({ useFriendships: () => ({ data: [
  { id: 'pending-b', status: 'pending', friend_id: 'account-b' },
  { id: 'blocked-b', status: 'blocked', blocked_by: 'account-b' },
] }) }));
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ update: mockUpdate }) } }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: { clearFriends: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('@/services/friend-service', () => ({ FriendService: {} }));
jest.mock('@/constants/posthog', () => ({ posthog: { capture: jest.fn() } }));

test('uses the authenticated account even when a caller holds a stale profile ID', async () => {
  mockUpdate.mockReturnValue({ eq: mockEq });
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useFriends('account-a'), { wrapper });
  expect(result.current.pendingRequests.map(friend => friend.id)).toEqual(['pending-b']);
  expect(result.current.blockedFriends.map(friend => friend.id)).toEqual(['blocked-b']);
  await act(async () => { expect(await result.current.blockFriend('friendship')).toEqual({ success: true }); });
  expect(mockUpdate).toHaveBeenCalledWith({ status: 'blocked', blocked_by: 'account-b' });
  expect(deviceStorage.clearFriends).toHaveBeenCalledWith('account-b');
});
