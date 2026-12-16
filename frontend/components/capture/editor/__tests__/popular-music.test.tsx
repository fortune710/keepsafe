import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/use-debounce';
import { useMusicTag } from '@/hooks/use-music-tag';
import { MusicService } from '@/services/music-service';
import MusicTab from '../music-tab';

jest.mock('@/services/music-service', () => ({
  MusicService: { getPopularTracks: jest.fn(), getMusic: jest.fn() },
}));
jest.mock('expo-audio', () => ({
  useAudioPlayer: () => ({ addListener: () => ({ remove: jest.fn() }) }),
  useAudioPlayerStatus: () => ({ playing: false, duration: 0, currentTime: 0 }),
}));
jest.mock('../../music/music-list-item', () => {
  const { Text } = require('react-native');
  return { MusicListItem: ({ music }: any) => <Text>{music.title}</Text> };
});

function Picker() {
  const [input, setInput] = useState('');
  const debounced = useDebounce(input, 600);
  const { musicTags, isLoading, error, retry } = useMusicTag(input, debounced, true);
  return <MusicTab musicQuery={input} onMusicQueryChange={setInput} musicTags={musicTags ?? []} isLoading={isLoading} error={!!error} onRetry={() => { void retry(); }} onSelectMusic={jest.fn()} />;
}

test('shows popular tracks until typing starts and restores them when the search is cleared', async () => {
  (MusicService.getPopularTracks as jest.Mock).mockResolvedValue([
    { id: 1, title: 'Chart song', artist: 'Artist', duration: 30, cover: '', preview: '' },
  ]);
  (MusicService.getMusic as jest.Mock).mockResolvedValue([
    { id: 2, title: 'Search song', artist: 'Artist', duration: 30, cover: '', preview: '' },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><Picker /></QueryClientProvider>);

  expect(await screen.findByText('Chart song')).toBeTruthy();
  const input = screen.getByPlaceholderText('Enter music tags...');
  fireEvent.changeText(input, 'search');
  expect(screen.queryByText('Chart song')).toBeNull();
  expect(await screen.findByText('Search song')).toBeTruthy();
  fireEvent.changeText(input, '');
  await waitFor(() => expect(screen.getByText('Chart song')).toBeTruthy());
  expect(screen.queryByText('Search song')).toBeNull();
  expect(MusicService.getPopularTracks).toHaveBeenCalledTimes(1);
  view.unmount();
  client.clear();
});
