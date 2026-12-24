import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { MediaLoadingPlaceholder } from '../media-loading-placeholder';

jest.mock('expo-video-thumbnails', () => ({ getThumbnailAsync: jest.fn() }));

test('uses the selected photo as a blurred placeholder', () => {
  const screen = render(<MediaLoadingPlaceholder type="photo" uri="file://photo.jpg" />);
  expect(screen.getByTestId('blurred-media-placeholder').props.source).toEqual([{ uri: 'file://photo.jpg' }]);
  expect(screen.getByTestId('blurred-media-placeholder').props.blurRadius).toBe(20);
});

test('uses a video frame and falls back to a neutral background if unavailable', async () => {
  (VideoThumbnails.getThumbnailAsync as jest.Mock).mockResolvedValueOnce({ uri: 'file://frame.jpg' });
  const screen = render(<MediaLoadingPlaceholder type="video" uri="file://video.mp4" />);
  await waitFor(() => expect(screen.getByTestId('blurred-media-placeholder').props.source).toEqual([{ uri: 'file://frame.jpg' }]));
  (VideoThumbnails.getThumbnailAsync as jest.Mock).mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => screen.rerender(<MediaLoadingPlaceholder type="video" uri="file://other.mp4" />));
  expect(screen.queryByTestId('blurred-media-placeholder')).toBeNull();
  expect(screen.getByLabelText('Preparing capture')).toBeTruthy();
});

test('shows a neutral background when media has no preview', () => {
  const screen = render(<MediaLoadingPlaceholder type="photo" />);
  expect(screen.queryByTestId('blurred-media-placeholder')).toBeNull();
  expect(screen.getByLabelText('Preparing capture')).toBeTruthy();
});
