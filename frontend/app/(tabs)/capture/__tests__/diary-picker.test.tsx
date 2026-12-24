import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import DetailsScreen from '../details';
import { useDiaries } from '@/hooks/use-diaries';
import { completeCaptureSession, failCaptureSession, startCaptureSession } from '@/lib/capture-session';

let mockParams: Record<string, string> = {};
let mockTransitionEnd: () => void;
let mockAutoTransition = true;
const mockNavigation = { addListener: (event: string, callback: () => void) => { if (event === 'transitionEnd') { mockTransitionEnd = callback; if (mockAutoTransition) callback(); } return () => {}; } };
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false }));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => mockNavigation, useLocalSearchParams: () => mockParams }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `test-${Math.random()}` }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));
jest.mock('@/hooks/use-diaries', () => ({ useDiaries: jest.fn() }));
const mockSaveEntry = jest.fn().mockResolvedValue({ success: false });
jest.mock('@/hooks/use-entry-operations', () => ({ useEntryOperations: () => ({ saveEntry: mockSaveEntry }) }));
jest.mock('@/providers/save-lock-provider', () => ({ useSaveLock: () => ({ isSaveLocked: false, lockSave: jest.fn() }) }));
jest.mock('@/hooks/use-friends', () => ({ useFriends: () => ({ friends: [] }) }));
jest.mock('@/hooks/use-user-entries', () => ({ useUserEntries: () => ({ addOptimisticEntry: jest.fn(), replaceOptimisticEntry: jest.fn() }) }));
jest.mock('@/hooks/use-time-capsules', () => ({ useTimeCapsules: () => ({ addOptimisticCapsule: jest.fn(), removeOptimisticCapsule: jest.fn() }) }));
jest.mock('@/hooks/use-privacy-settings', () => ({ usePrivacySettings: () => ({ settings: {} }) }));
jest.mock('@/hooks/use-device-location', () => ({ useDeviceLocation: () => ({ location: null }) }));
jest.mock('@/providers/capture-provider', () => ({ useCaptureContext: () => ({ setPendingLocationAttachment: jest.fn() }) }));
jest.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }));
jest.mock('@/hooks/use-media-canvas', () => ({ useMediaCanvas: () => ({ items: [], viewShotRef: { current: null }, transformsRef: { current: {} } }) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ playing: false }), VideoView: ({ onFirstFrameRender }: any) => {
  const { View } = require('react-native');
  return <View testID="video-preview" onFirstFrameRender={onFirstFrameRender} />;
} }));
jest.mock('expo-video-thumbnails', () => ({ getThumbnailAsync: jest.fn().mockResolvedValue({ uri: 'file://frame.jpg' }) }));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: () => ({ isPlaying: false }) }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('expo-blur', () => ({ BlurView: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: any) => children, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: ({ visible, children, title, onClose }: any) => {
  if (!visible) return null;
  const { Pressable, Text } = require('react-native');
  return <>{title ? <Pressable accessibilityRole="button" accessibilityLabel="Close time capsule settings" onPress={onClose}><Text>{title}</Text></Pressable> : null}{children}</>;
} }));
jest.mock('@/src/hooks/use-reduced-motion', () => ({ useReducedMotionPreference: () => true }));
jest.mock('@/components/back-button', () => ({ BackButton: () => null }));
jest.mock('@/components/capture/media-canvas', () => ({ onImageReady }: any) => {
  const { View } = require('react-native');
  return <View testID="photo-preview" onLoad={onImageReady} />;
});
jest.mock('@/components/capture/editor-popover', () => () => null);
jest.mock('@/components/audio/audio-entry', () => () => null);
jest.mock('@/components/friends/entry-share-list', () => () => null);
jest.mock('@/components/capture/entry-attachment-list', () => () => null);
jest.mock('@/components/icons/diary-icon', () => ({ DiaryIcon: () => null }));
jest.mock('@/components/capture/future-date-picker', () => ({ FutureDatePicker: () => null }));
jest.mock('@/services/local-notification-service', () => ({ LocalNotificationService: {} }));
jest.mock('@/constants/posthog', () => ({ posthog: { capture: jest.fn() } }));

const diaries = [
  { id: 'user-1', name: 'My Diary', cover_color: '#4285F4', is_default: true },
  { id: 'diary-2', name: 'Summer', cover_color: '#FFA000', is_default: false },
];
beforeEach(() => { mockParams = { captureId: 'capture-1', type: 'photo', uri: 'file://photo.jpg', diary_id: 'diary-2' }; mockAutoTransition = true; (useDiaries as jest.Mock).mockClear().mockReturnValue({ diaries, isLoading: false, error: null }); });

test('removes the blurred placeholder when the photo preview is ready', () => {
  const screen = render(<DetailsScreen />);
  expect(screen.getByTestId('blurred-media-placeholder')).toBeTruthy();
  fireEvent(screen.getByTestId('photo-preview'), 'load');
  expect(screen.queryByTestId('blurred-media-placeholder')).toBeNull();
});

test('removes the video placeholder after the first frame renders', async () => {
  mockParams = { ...mockParams, type: 'video', uri: 'file://video.mp4' };
  const screen = render(<DetailsScreen />);
  await waitFor(() => expect(screen.getByTestId('blurred-media-placeholder')).toBeTruthy());
  fireEvent(screen.getByTestId('video-preview'), 'firstFrameRender');
  expect(screen.queryByTestId('blurred-media-placeholder')).toBeNull();
});

test('defers queries until the transition ends and disables save while media is finishing', async () => {
  const sessionId = startCaptureSession('photo', 'user-1', 'diary-2');
  mockParams = { sessionId, type: 'photo' };
  mockAutoTransition = false;
  const screen = render(<DetailsScreen />);
  expect(useDiaries).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Preparing capture')).toBeTruthy();
  act(() => mockTransitionEnd());
  expect(useDiaries).toHaveBeenCalled();
  expect(screen.getByText('Preparing capture...')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Preparing capture...' }).props.accessibilityState.disabled).toBe(true);
  act(() => completeCaptureSession(sessionId, { id: 'photo', type: 'photo', uri: 'file://photo.jpg', timestamp: new Date() }));
  await waitFor(() => expect(screen.getByText('Save Privately')).toBeTruthy());
});

test('a failed capture displays an error without starting details queries', () => {
  const sessionId = startCaptureSession('photo', 'user-1', 'diary-2');
  mockParams = { sessionId, type: 'photo' };
  mockAutoTransition = false;
  const screen = render(<DetailsScreen />);
  act(() => failCaptureSession(sessionId));
  expect(screen.getByRole('alert').props.children).toContain('try again');
  expect(useDiaries).not.toHaveBeenCalled();
});

test('the diary popover renders the diaries and highlights the selected diary', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Change diary, Summer'));
  expect(screen.getByText('My Diary')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Summer' })).toBeTruthy();
  expect(screen.getAllByRole('radio')[0].props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('radio', { name: 'Summer' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByText('My Diary'));
  expect(screen.getByRole('radio', { name: 'My Diary' }).props.accessibilityState.selected).toBe(true);
});

test('badge controls switch destinations and open separate sheets', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Change diary, Summer'));
  expect(screen.getByRole('radio', { name: 'Summer' })).toBeTruthy();
  expect(screen.queryByRole('switch', { name: 'Save as time capsule' })).toBeNull();
  fireEvent.press(screen.getByText('My Diary'));
  // Dismiss the diary sheet before using the destination switch.
  fireEvent.press(screen.getByLabelText('Close diary picker'));
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  expect(screen.queryByLabelText('Change diary, My Diary')).toBeNull();
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByText('When should this memory be revealed?')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Close time capsule settings'));
  fireEvent.press(screen.getByLabelText('Switch to diary'));
  expect(screen.getByLabelText('Change diary, My Diary')).toBeTruthy();
});

test('switching away preserves capsule settings for a later switch back', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  fireEvent.press(screen.getByText('When a condition is met'));
  expect(screen.getByText('Choose a condition')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Save time capsule details'));
  fireEvent.press(screen.getByLabelText('Switch to diary'));
  expect(screen.getByLabelText('Change diary, Summer')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByText('Choose a condition')).toBeTruthy();
});

test('unsaved capsule changes are discarded when the sheet is closed', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByLabelText('Save time capsule details').props.accessibilityState.disabled).toBe(true);
  fireEvent.press(screen.getByText('When a condition is met'));
  fireEvent.press(screen.getByLabelText('Close time capsule settings'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByText('Choose the details')).toBeTruthy();
  expect(screen.getByLabelText('Save time capsule details').props.accessibilityState.disabled).toBe(true);
});

test('empty custom conditions cannot be saved', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  fireEvent.press(screen.getByText('When a condition is met'));
  fireEvent.press(screen.getByText('Custom'));
  expect(screen.getByLabelText('Save time capsule details').props.accessibilityState.disabled).toBe(true);
  fireEvent.changeText(screen.getByPlaceholderText('Describe the condition...'), 'A special day');
  expect(screen.getByLabelText('Save time capsule details').props.accessibilityState.disabled).toBe(false);
});

test('closing after editing preserves the previously saved configuration', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  fireEvent.press(screen.getByText('On a date'));
  fireEvent.press(screen.getByLabelText('Save time capsule details'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  fireEvent.press(screen.getByText('When a condition is met'));
  fireEvent.press(screen.getByLabelText('Close time capsule settings'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByText('Choose a date')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'On a date' }).props.accessibilityState.selected).toBe(true);
});

test('the time capsule sheet shows the date stepper', () => {
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Switch to time capsule'));
  fireEvent.press(screen.getByLabelText('Configure time capsule'));
  expect(screen.getByText('When should this memory be revealed?')).toBeTruthy();
  fireEvent.press(screen.getByText('On a date'));
  expect(screen.getByText('Choose a date')).toBeTruthy();
});

test('the default diary uses the user ID regardless of its name', async () => {
  const defaultDiary = { ...diaries[0], name: 'Personal memories' };
  (useDiaries as jest.Mock).mockReturnValue({ diaries: [diaries[1], defaultDiary], isLoading: false, error: null });
  const screen = render(<DetailsScreen />);
  fireEvent.press(screen.getByLabelText('Change diary, Summer'));
  fireEvent.press(screen.getByText('Personal memories'));
  expect(screen.getByRole('radio', { name: 'Personal memories' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByText('Save Privately'));
  await waitFor(() => expect(mockSaveEntry).toHaveBeenCalledWith(expect.objectContaining({ diaryId: 'user-1' })));
});

test('keeps the fade under the capture header shallow', () => {
  const { HeaderFade } = require('@/components/ui/header-fade');
  const screen = render(<DetailsScreen />);
  expect(screen.UNSAFE_getByType(HeaderFade).props.style).toEqual(expect.objectContaining({ height: 12 }));
});
