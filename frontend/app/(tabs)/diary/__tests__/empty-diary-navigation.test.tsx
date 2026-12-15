import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import DiaryEntriesScreen from '../entries';

const mockPush = jest.fn();
const mockToast = jest.fn();
let mockParams: Record<string, unknown> = {};
let mockIsLoading = false;
let mockDiaries: any[] = [];
const mockContentReady = jest.fn();
const mockDispatch = jest.fn();
const mockClose = jest.fn();
let mockSession: any = null;
let mockPhase = 'open';
let mockPreventRemove: any;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }), useLocalSearchParams: () => mockParams, useNavigation: () => ({ dispatch: mockDispatch }) }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user-1' }, profile: { id: 'user-1' } }) }));
jest.mock('@/hooks/use-user-entries', () => ({ useUserEntries: () => ({ entries: [], entriesByDate: {}, isLoading: mockIsLoading, unseenEntryIds: new Set() }) }));
jest.mock('@/hooks/use-diaries', () => ({ useDiaries: () => ({ diaries: mockDiaries, updateDiary: jest.fn(), isUpdating: false }) }));
jest.mock('@/hooks/use-popup-params', () => ({ usePopupParams: () => ({ isPopupVisible: false }) }));
jest.mock('@/hooks/use-responsive', () => ({ useResponsive: () => ({}) }));
jest.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }));
jest.mock('@/hooks/use-friends', () => ({ useFriends: () => ({ friends: [] }) }));
jest.mock('@/hooks/use-reported-entries', () => ({ useReportedEntries: () => ({ reportedPostIds: [] }) }));
jest.mock('@tanstack/react-query', () => ({ useMutation: () => ({ mutate: jest.fn() }) }));
jest.mock('@/components/entry-reactions-popup', () => () => null);
jest.mock('@/components/entry-comments-popup', () => () => null);
jest.mock('@/components/entries/vault-entry-card', () => () => null);
jest.mock('@/components/entries/entry-page', () => ({ EntryPage: () => null }));
jest.mock('@/components/date-container', () => ({ DateContainer: () => null }));
jest.mock('@/components/capture/music/audio-preview-popover', () => () => null);
jest.mock('@/components/new-entries-indicator', () => () => null);
jest.mock('@/components/vault/friend-filter-popover', () => () => null);
jest.mock('@/components/vault/empty-friend-vault', () => () => null);
jest.mock('@/components/vault/diary-transition', () => ({ useDiaryTransition: () => ({ session: mockSession, phase: mockPhase, contentReady: mockContentReady, close: mockClose }) }));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual('expo-router/react-navigation'), usePreventRemove: (enabled: boolean, callback: any) => { mockPreventRemove = enabled ? callback : null; } }));
jest.mock('@/components/vault/edit-diary-sheet', () => ({ EditDiarySheet: () => null }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: {} }));
jest.mock('@/constants/posthog', () => ({ posthog: { capture: jest.fn() } }));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false }));

beforeEach(() => { mockPush.mockClear(); mockToast.mockClear(); mockIsLoading = false; mockDiaries = []; mockSession = null; mockPhase = 'open'; mockClose.mockReset(); mockDispatch.mockClear(); mockParams = { diaryId: 'diary-123', title: 'Summer' }; });
test('renders the empty diary illustration after the opening transition', () => {
  mockSession = { diaryId: 'diary-123' };
  mockPhase = 'opening';
  const screen = render(<DiaryEntriesScreen />);
  expect(screen.queryByTestId('empty-diary-illustration')).toBeNull();
  mockPhase = 'open';
  screen.rerender(<DiaryEntriesScreen />);
  expect(screen.getByTestId('empty-diary-illustration')).toBeTruthy();
});
test('loads entries before signalling that the opening animation can begin', () => {
  mockContentReady.mockClear();
  mockIsLoading = true;
  const screen = render(<DiaryEntriesScreen />);
  expect(screen.getByText('Loading your entries...')).toBeTruthy();
  expect(mockContentReady).not.toHaveBeenCalled();
  mockIsLoading = false;
  screen.rerender(<DiaryEntriesScreen />);
  expect(mockContentReady).toHaveBeenCalledWith('diary-123');
});
test('keeps the loading status accessible while waiting for entries', () => {
  mockSession = { diaryId: 'diary-123' };
  mockPhase = 'waiting';
  mockIsLoading = true;
  const screen = render(<DiaryEntriesScreen />);
  expect(screen.getByText('Loading your entries...')).toBeTruthy();
  expect(screen.getByTestId('diary-entries-transition-content').props.accessibilityElementsHidden).toBe(false);
});
test.each(['diary-123', ['diary-123']])('start capturing passes diary ID %p to capture', (diaryId) => {
  mockParams.diaryId = diaryId;
  const screen = render(<DiaryEntriesScreen />);
  expect(screen.getByText('No entries in Summer')).toBeTruthy();
  fireEvent.press(screen.getByText('Start Capturing'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/capture', params: { diary_id: 'diary-123' } });
});
test.each([undefined, '', '  '])('start capturing with diary ID %p shows an error instead of navigating', (diaryId) => {
  mockParams = { title: 'My Diary', diaryId };
  const screen = render(<DiaryEntriesScreen />);
  fireEvent.press(screen.getByText('Start Capturing'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith('An error occurred while setting things up.', 'error');
});

test('a lone diary options action remains circular', () => {
  mockDiaries = [{ id: 'diary-123', name: 'Summer' }];
  const screen = render(<DiaryEntriesScreen />);
  const button = screen.getByLabelText('Diary options');
  const style = require('react-native').StyleSheet.flatten(button.props.style);
  expect(style.width).toBe(style.height);
  expect(style.width).toBeGreaterThan(0);
});

test('waits for the selected diary close before allowing a back action', () => {
  mockSession = { diaryId: 'diary-123' };
  let finishClose: () => void = () => {};
  mockClose.mockImplementation((_id, done) => { finishClose = done; return true; });
  render(<DiaryEntriesScreen />);
  const action = { type: 'GO_BACK' };
  require('@testing-library/react-native').act(() => mockPreventRemove({ data: { action } }));
  expect(mockClose).toHaveBeenCalledWith('diary-123', expect.any(Function));
  expect(mockDispatch).not.toHaveBeenCalled();
  require('@testing-library/react-native').act(() => finishClose());
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith(action);
});
