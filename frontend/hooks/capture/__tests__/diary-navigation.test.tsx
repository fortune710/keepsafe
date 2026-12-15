import { act, renderHook } from '@testing-library/react-native';
import { usePhotoCapture } from '../use-photo-capture';
import { useVideoCapture } from '../use-video-capture';
import { useAudioCapture } from '../use-audio-capture';
import { useMediaUpload } from '../use-media-upload';

const mockPush = jest.fn();
const mockCapture = { id: 'capture-1', type: 'photo', uri: 'file://photo.jpg' };
const mockPhotoCapture = jest.fn();
let mockIsVideoRecording = false;
let mockPreviewLayer: any = null;
jest.mock('@/components/capture/shared-preview-layer', () => ({ useSharedPreviewLayer: () => mockPreviewLayer }));
jest.mock('expo-router', () => ({ router: { push: (...args: any[]) => mockPush(...args) }, useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]) }));
jest.mock('expo-camera', () => ({ useMicrophonePermissions: () => [{ status: 'granted' }, jest.fn()] }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `test-${Math.random()}` }));
jest.mock('@/providers/capture-provider', () => ({ useCaptureContext: () => ({ isCapturing: true, isVideoRecording: mockIsVideoRecording, setIsVideoRecording: (value: boolean) => { mockIsVideoRecording = value; } }) }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));
jest.mock('@/hooks/use-media-capture', () => ({ useMediaCapture: () => ({ uploadMedia: async () => mockCapture, stopAudioRecording: async () => mockCapture, startAudioRecording: jest.fn() }) }));
jest.mock('@/services/media-service', () => ({ MediaService: { capturePhoto: (...args: any[]) => mockPhotoCapture(...args), createVideoCapture: async () => mockCapture } }));

beforeEach(() => { mockPush.mockClear(); mockIsVideoRecording = false; mockPreviewLayer = null; mockPhotoCapture.mockReset().mockResolvedValue(mockCapture); });
const cameraRef = { current: { recordAsync: jest.fn().mockResolvedValue({ uri: 'file://video.mp4' }) } } as any;
const base = { cameraRef, isCameraReady: true, isTimeCapsule: false, updateCameraMode: jest.fn(), diaryId: 'diary-123' };
const expectDiary = () => expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/capture/details', params: expect.objectContaining({ diary_id: 'diary-123' }) }));

test('photo capture passes the selected diary to details', async () => {
  const { result } = renderHook(() => usePhotoCapture({ ...base, facing: 'back', cameraMode: 'picture' }));
  await act(async () => { await result.current.takePicture(); });
  expectDiary();
});
test('photo navigation starts before the native photo finishes and ignores repeated taps', async () => {
  let finish!: (value: typeof mockCapture) => void;
  mockPhotoCapture.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const { result } = renderHook(() => usePhotoCapture({ ...base, facing: 'back', cameraMode: 'picture' }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.takePicture(); void result.current.takePicture(); });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush.mock.calls[0][0].params.sessionId).toBeTruthy();
  expect(mockPhotoCapture).toHaveBeenCalledTimes(1);
  await act(async () => { finish(mockCapture); await pending; });
});
test('video capture passes the selected diary to details', async () => {
  const { result, unmount } = renderHook(() => useVideoCapture({ ...base, cameraMode: 'video', captureMode: 'camera', updateCameraReady: jest.fn() }));
  await act(async () => { await result.current.startVideo(); });
  expectDiary();
  unmount();
});
test('video stop opens details before the recording file finishes', async () => {
  jest.useFakeTimers();
  let finish!: (value: { uri: string }) => void;
  const stopRecording = jest.fn();
  const videoRef = { current: { recordAsync: jest.fn(() => new Promise((resolve) => { finish = resolve; })), stopRecording } } as any;
  const { result, rerender, unmount } = renderHook(() => useVideoCapture({ ...base, cameraRef: videoRef, cameraMode: 'video', captureMode: 'camera', updateCameraReady: jest.fn() }));
  let recording!: Promise<void>;
  act(() => { recording = result.current.startVideo(); });
  await act(async () => { jest.advanceTimersByTime(500); await Promise.resolve(); });
  rerender({});
  await act(async () => { await result.current.stopVideo(); });
  expect(stopRecording).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush.mock.calls[0][0].params.sessionId).toBeTruthy();
  await act(async () => { finish({ uri: 'file://video.mp4' }); await recording; });
  unmount();
  jest.useRealTimers();
});
test('a late release after automatic recording completion does not create a second session', async () => {
  jest.useFakeTimers();
  let finishRecording!: (value: { uri: string }) => void;
  let finishPrepare!: (value: boolean) => void;
  mockPreviewLayer = { prepare: jest.fn(() => new Promise(resolve => { finishPrepare = resolve; })) };
  const videoRef = { current: { recordAsync: jest.fn(() => new Promise(resolve => { finishRecording = resolve; })), stopRecording: jest.fn() } } as any;
  const { result, rerender, unmount } = renderHook(() => useVideoCapture({ ...base, cameraRef: videoRef, cameraMode: 'video', captureMode: 'camera', updateCameraReady: jest.fn() }));
  let recording!: Promise<void>;
  act(() => { recording = result.current.startVideo(); });
  await act(async () => { jest.advanceTimersByTime(500); await Promise.resolve(); });
  rerender({});
  await act(async () => { finishRecording({ uri: 'file://video.mp4' }); await Promise.resolve(); await Promise.resolve(); });
  await act(async () => { await result.current.stopVideo(); });
  expect(videoRef.current.stopRecording).not.toHaveBeenCalled();
  expect(mockPreviewLayer.prepare).toHaveBeenCalledTimes(1);
  await act(async () => { finishPrepare(true); await recording; });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush.mock.calls[0][0].params.captureId).toBe(mockCapture.id);
  unmount();
  jest.useRealTimers();
});
test('stopping video during native startup cancels without opening a stuck preview', async () => {
  jest.useFakeTimers();
  const videoRef = { current: { recordAsync: jest.fn(), stopRecording: jest.fn() } } as any;
  const { result, rerender, unmount } = renderHook(() => useVideoCapture({ ...base, cameraRef: videoRef, cameraMode: 'video', captureMode: 'camera', updateCameraReady: jest.fn() }));
  let recording!: Promise<void>;
  act(() => { recording = result.current.startVideo(); });
  rerender({});
  await act(async () => { await result.current.stopVideo(); });
  await act(async () => { jest.advanceTimersByTime(500); await recording; });
  expect(videoRef.current.recordAsync).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
  unmount();
  jest.useRealTimers();
});
test('audio capture passes the selected diary to details', async () => {
  const { result } = renderHook(() => useAudioCapture({ cameraRef, isTimeCapsule: false, setVideoDuration: jest.fn(), diaryId: 'diary-123' }));
  await act(async () => { await result.current.toggleRecording(); });
  expectDiary();
});
test.each(['camera', 'microphone'] as const)('%s upload passes the selected diary to details', async (mode) => {
  const { result } = renderHook(() => useMediaUpload(mode, false, 'diary-123'));
  await act(async () => { await result.current.handleUpload(); });
  expectDiary();
});
test('capture opened without a diary still passes the default diary ID to details', async () => {
  const { result } = renderHook(() => useMediaUpload('camera'));
  await act(async () => { await result.current.handleUpload(); });
  expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/capture/details', params: expect.objectContaining({ diary_id: expect.any(String) }) }));
});
