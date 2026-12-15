import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { FriendAvatar } from '../friend-avatar';

jest.mock('expo-image', () => {
  const { View } = require('react-native');
  const Image = ({ children, ...props }: any) => <View {...props}>{children}</View>;
  Image.getCachePathAsync = jest.fn().mockResolvedValue(null);
  return { Image };
});
jest.mock('@/lib/utils', () => ({ getDefaultAvatarUrl: () => 'https://example.test/default.png' }));

test('shows a skeleton until the image loads and keeps the old image during replacement', () => {
  const view = render(<FriendAvatar uri="https://example.test/old.png" name="A" />);
  expect(view.getByTestId('friend-avatar-skeleton')).toBeTruthy();
  fireEvent(view.UNSAFE_getByType(Image), 'load');
  expect(view.queryByTestId('friend-avatar-skeleton')).toBeNull();
  view.rerender(<FriendAvatar uri="https://example.test/new.png" name="A" />);
  const images = view.UNSAFE_getAllByType(Image);
  expect(images.map(image => image.props.source.uri)).toEqual(['https://example.test/old.png', 'https://example.test/new.png']);
  fireEvent(images[1], 'load');
  expect(view.UNSAFE_getAllByType(Image).every(image => image.props.source.uri === 'https://example.test/new.png')).toBe(true);
});

test('falls back and stops loading after image failures', () => {
  const view = render(<FriendAvatar uri="https://example.test/missing.png" name="A" />);
  fireEvent(view.UNSAFE_getByType(Image), 'error');
  expect(view.UNSAFE_getByType(Image).props.source.uri).toBe('https://example.test/default.png');
  fireEvent(view.UNSAFE_getByType(Image), 'error');
  expect(view.queryByTestId('friend-avatar-skeleton')).toBeNull();
  expect(view.getByTestId('friend-avatar-fallback')).toBeTruthy();
});


test('uses a cached previous image while a new photo loads after reopening', async () => {
  (Image.getCachePathAsync as jest.Mock).mockResolvedValueOnce('/cache/old.png');
  const view = render(<FriendAvatar uri="https://example.test/new.png" previousUri="https://example.test/old.png" name="A" />);
  await waitFor(() => expect(view.UNSAFE_getAllByType(Image).map(image => image.props.source.uri)).toEqual(['file:///cache/old.png', 'https://example.test/new.png']));
  fireEvent(view.UNSAFE_getAllByType(Image)[1], 'load');
  expect(view.UNSAFE_getAllByType(Image).every(image => image.props.source.uri === 'https://example.test/new.png')).toBe(true);
});

test('shows the skeleton if the prior image was evicted from the disk cache', async () => {
  (Image.getCachePathAsync as jest.Mock).mockResolvedValueOnce(null);
  const view = render(<FriendAvatar uri="https://example.test/new.png" previousUri="https://example.test/old.png" name="A" />);
  await waitFor(() => expect(view.UNSAFE_getByType(Image).props.source.uri).toBe('https://example.test/new.png'));
  expect(view.getByTestId('friend-avatar-skeleton')).toBeTruthy();
});

test('recovers when both the replacement and cached portrait fail', async () => {
  (Image.getCachePathAsync as jest.Mock).mockResolvedValueOnce('/cache/broken.png');
  const view = render(<FriendAvatar uri="https://example.test/new.png" previousUri="https://example.test/old.png" name="A" />);
  await waitFor(() => expect(view.UNSAFE_getAllByType(Image)).toHaveLength(2));
  fireEvent(view.UNSAFE_getAllByType(Image)[1], 'error');
  fireEvent(view.UNSAFE_getAllByType(Image)[0], 'error');
  expect(view.UNSAFE_getByType(Image).props.source.uri).toBe('https://example.test/default.png');
  fireEvent(view.UNSAFE_getByType(Image), 'error');
  expect(view.getByTestId('friend-avatar-fallback')).toBeTruthy();
});

test('uses the loaded candidate directly without mounting a second copy', () => {
  const view = render(<FriendAvatar uri="https://example.test/photo.png" name="A" />);
  fireEvent(view.UNSAFE_getByType(Image), 'load');
  expect(view.UNSAFE_getAllByType(Image)).toHaveLength(1);
  expect(view.queryByTestId('friend-avatar-skeleton')).toBeNull();
});
