import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FriendsPreloader } from '../friends-preloader';

let mockFriends: any[] = [];
let mockUser: string | undefined = 'me';
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: mockUser ? { id: mockUser } : null }) }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: { clearFriends: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('@/hooks/use-friendships', () => ({ useFriendships: () => ({ data: mockFriends }) }));
jest.mock('expo-image', () => ({ Image: { prefetch: jest.fn() } }));
jest.mock('@/lib/utils', () => ({ getDefaultAvatarUrl: () => 'default' }));

beforeEach(() => { mockUser = 'me'; mockFriends = []; jest.clearAllMocks(); });
test('deduplicates visible friends and limits concurrent image downloads across updates', async () => {
  const pending: ((value: boolean) => void)[] = [];
  (Image.prefetch as jest.Mock).mockImplementation(() => new Promise(resolve => pending.push(resolve)));
  mockFriends = ['a', 'b', 'c', 'd', 'e', 'a'].map(avatar_url => ({ status: 'accepted', friend_profile: { avatar_url } }));
  mockFriends.push({ status: 'blocked', friend_profile: { avatar_url: 'blocked' } });
  const client = new QueryClient();
  const screen = render(<QueryClientProvider client={client}><FriendsPreloader /></QueryClientProvider>);
  await waitFor(() => expect(Image.prefetch).toHaveBeenCalledTimes(4));
  mockFriends = [{ status: 'accepted', friend_profile: { avatar_url: 'new' } }];
  screen.rerender(<QueryClientProvider client={client}><FriendsPreloader /></QueryClientProvider>);
  expect(Image.prefetch).toHaveBeenCalledTimes(4);
  await act(async () => { pending.splice(0).forEach(resolve => resolve(true)); });
  await waitFor(() => expect(Image.prefetch).toHaveBeenCalledTimes(5));
  expect(Image.prefetch).toHaveBeenLastCalledWith('new', 'memory-disk');
  await act(async () => { pending.splice(0).forEach(resolve => resolve(true)); });
  screen.unmount();
});

test('clears the previous account snapshot on sign-out', async () => {
  const { deviceStorage } = require('@/services/device-storage');
  (Image.prefetch as jest.Mock).mockResolvedValue(true);
  const client = new QueryClient();
  client.setQueryData(['friendships', 'me'], [{ id: 'friend' }]);
  client.setQueryData(['friendships-storage', 'me'], [{ id: 'friend' }]);
  const screen = render(<QueryClientProvider client={client}><FriendsPreloader /></QueryClientProvider>);
  mockUser = undefined;
  screen.rerender(<QueryClientProvider client={client}><FriendsPreloader /></QueryClientProvider>);
  await waitFor(() => expect(deviceStorage.clearFriends).toHaveBeenCalledWith('me'));
  expect(client.getQueryData(['friendships', 'me'])).toBeUndefined();
  expect(client.getQueryData(['friendships-storage', 'me'])).toBeUndefined();
});
