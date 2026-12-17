import axios from 'axios';
import { MusicService } from '../music-service';

jest.mock('axios');
const get = axios.get as jest.Mock;

beforeEach(() => get.mockReset());

test('maps chart tracks into selectable music tags', async () => {
  get.mockResolvedValue({ data: { data: [{ id: 1, title: 'Song', duration: 30, preview: 'preview', artist: { name: 'Artist' }, album: { cover_big: 'cover' } }] } });
  await expect(MusicService.getPopularTracks()).resolves.toEqual([
    expect.objectContaining({ id: 1, title: 'Song', artist: 'Artist', cover: 'cover', preview: 'preview' }),
  ]);
  expect(get).toHaveBeenCalledWith('https://api.deezer.com/chart/0/tracks');
});

test('treats a Deezer error payload as a failure', async () => {
  get.mockResolvedValue({ data: { error: { message: 'Unavailable' } } });
  await expect(MusicService.getPopularTracks()).rejects.toThrow('Unavailable');
});
