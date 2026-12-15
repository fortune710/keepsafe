import { act, renderHook, waitFor } from '@testing-library/react-native';
import { completeCaptureSession, failCaptureSession, releaseCaptureSession, startCaptureSession, useCaptureSession } from '../capture-session';
import { resolveCaptureDiaryId } from '../last-used-diary';
import * as FileSystem from 'expo-file-system/legacy';

jest.mock('../last-used-diary', () => ({ resolveCaptureDiaryId: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `test-${Math.random()}` }));

const photo = { id: 'photo', type: 'photo' as const, uri: 'file://photo.jpg', timestamp: new Date() };

test('waits for both the diary and media without changing the selected account', async () => {
  let resolveDiary!: (value: string) => void;
  (resolveCaptureDiaryId as jest.Mock).mockReturnValue(new Promise<string>((resolve) => { resolveDiary = resolve; }));
  const id = startCaptureSession('photo', 'user-1');
  const { result, unmount } = renderHook(() => useCaptureSession(id));
  act(() => completeCaptureSession(id, photo));
  expect(result.current?.status).toBe('pending');
  await act(async () => resolveDiary('diary-1'));
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', userId: 'user-1', diaryId: 'diary-1', capture: photo }));
  unmount();
  releaseCaptureSession(id);
});

test('cleans up a late file after a pending capture is abandoned', async () => {
  const id = startCaptureSession('video', 'user-1', 'diary');
  releaseCaptureSession(id);
  completeCaptureSession(id, { ...photo, type: 'video' });
  await waitFor(() => expect(FileSystem.deleteAsync).toHaveBeenCalledWith(photo.uri, { idempotent: true }));
});

test('exposes an error if native capture fails', () => {
  const id = startCaptureSession('photo', 'user-1', 'diary');
  const { result, unmount } = renderHook(() => useCaptureSession(id));
  act(() => failCaptureSession(id));
  expect(result.current).toMatchObject({ status: 'error', error: expect.stringContaining('try again') });
  unmount();
  releaseCaptureSession(id);
});
