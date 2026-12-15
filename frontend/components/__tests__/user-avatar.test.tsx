import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { UserAvatar, UserAvatarPreloader } from '../user-avatar';

let mockUser: { id: string } | null = { id: 'a' };
let mockProfile: { id: string; full_name: string; avatar_url: string | null } | null = { id: 'a', full_name: 'Alex', avatar_url: 'https://example.test/a.png' };
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: mockUser, profile: mockProfile }) }));
jest.mock('@/lib/utils', () => ({ getDefaultAvatarUrl: (name: string) => `fallback:${name}` }));
jest.mock('expo-image', () => ({ Image: { prefetch: jest.fn().mockResolvedValue(true) } }));
jest.mock('@/components/friends/friend-avatar', () => ({ FriendAvatar: (props: any) => { const { View } = require('react-native'); return <View testID="avatar" {...props} />; } }));

beforeEach(() => {
  mockUser = { id: 'a' };
  mockProfile = { id: 'a', full_name: 'Alex', avatar_url: 'https://example.test/a.png' };
  jest.clearAllMocks();
});

test('preloads the current profile and preloads a replacement', async () => {
  const view = render(<UserAvatarPreloader />);
  await waitFor(() => expect(Image.prefetch).toHaveBeenCalledWith('https://example.test/a.png', 'memory-disk'));
  mockProfile = { ...mockProfile!, avatar_url: 'https://example.test/new.png' };
  view.rerender(<UserAvatarPreloader />);
  await waitFor(() => expect(Image.prefetch).toHaveBeenCalledWith('https://example.test/new.png', 'memory-disk'));
});

test('does not display or preload a previous account profile', () => {
  mockUser = { id: 'b' };
  const view = render(<><UserAvatarPreloader /><UserAvatar /></>);
  expect(Image.prefetch).not.toHaveBeenCalled();
  expect(view.getByTestId('avatar').props.uri).toBe('fallback:You');
});

test('preloads and renders a fallback for a profile without a photo', async () => {
  mockProfile = { ...mockProfile!, avatar_url: null };
  const view = render(<><UserAvatarPreloader /><UserAvatar /></>);
  await waitFor(() => expect(Image.prefetch).toHaveBeenCalledWith('fallback:Alex', 'memory-disk'));
  expect(view.getByTestId('avatar').props.uri).toBe('fallback:Alex');
});
