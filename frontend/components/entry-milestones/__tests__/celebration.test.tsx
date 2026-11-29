import { fireEvent, render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import EntryMilestoneCelebrationScreen from '@/app/entry-milestone-celebration';
import { ENTRY_MILESTONES, ENTRY_THEMES, nextEntryMilestone, pickEntryMilestoneCopy } from '@/lib/entry-milestones/celebration';

const mockAcknowledge = jest.fn();
const mockUserId = 'da336cb9-1cee-469e-9bab-08aa3b639a84';
let mockCount = 10;
let mockRouteCount = '10';
let mockPhotos: string[] = [];

jest.mock('expo-router', () => ({
  router: { canGoBack: () => true, back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ count: mockRouteCount }),
  useFocusEffect: () => undefined,
  useIsFocused: () => true,
  Redirect: () => null,
}));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: mockUserId }, loading: false }) }));
jest.mock('@/hooks/use-entry-milestone-photos', () => ({ useEntryMilestonePhotos: () => mockPhotos }));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({
    data: { snapshot: { user_id: mockUserId, entry_count: mockCount } },
    acknowledgeEntry: { mutate: mockAcknowledge, isPending: false, isError: false },
  }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }));

beforeEach(() => {
  jest.clearAllMocks();
  mockCount = 10;
  mockRouteCount = '10';
  mockPhotos = [];
});

afterEach(() => jest.restoreAllMocks());

test('celebrates a confirmed account milestone and returns after saving acknowledgement', () => {
  mockAcknowledge.mockImplementationOnce((_count, options) => options.onSuccess());
  render(<EntryMilestoneCelebrationScreen />);

  expect(screen.getByRole('header', { name: '10 entries saved' })).toBeTruthy();
  expect(screen.getByText('entries saved')).toBeTruthy();
  const button = screen.getByRole('button', { name: 'Continue' });
  expect(button).toHaveStyle({ borderRadius: 36 });
  fireEvent.press(button);
  fireEvent.press(button);
  expect(mockAcknowledge).toHaveBeenCalledTimes(1);
  expect(mockAcknowledge).toHaveBeenCalledWith(10, expect.objectContaining({ onSuccess: expect.any(Function) }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('uses a local paper treatment until real entry photos are available, with no stock sources', () => {
  const result = render(<EntryMilestoneCelebrationScreen />);
  expect(screen.UNSAFE_queryAllByType(Image)).toHaveLength(0);
  mockPhotos = ['https://example.com/owned/photo.jpg'];
  result.rerender(<EntryMilestoneCelebrationScreen />);
  const frames = screen.UNSAFE_queryAllByType(Image);
  expect(frames).toHaveLength(1);
  expect(frames[0].props.source).toEqual({ uri: mockPhotos[0] });
});

test('does not render unearned or invalid thresholds', () => {
  mockCount = 9;
  const result = render(<EntryMilestoneCelebrationScreen />);
  expect(screen.queryByRole('header')).toBeNull();
  mockCount = 12;
  mockRouteCount = '12';
  result.rerender(<EntryMilestoneCelebrationScreen />);
  expect(screen.queryByRole('header')).toBeNull();
});

test('chooses a new line on presentation and keeps it through rerenders', () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0);
  const result = render(<EntryMilestoneCelebrationScreen />);
  const { copy } = ENTRY_THEMES[10];
  expect(screen.getByText(copy[0])).toBeTruthy();
  random.mockReturnValue(0.99);
  result.rerender(<EntryMilestoneCelebrationScreen />);
  expect(screen.getByText(copy[0])).toBeTruthy();
  result.unmount();
  render(<EntryMilestoneCelebrationScreen />);
  expect(screen.getByText(copy[4])).toBeTruthy();
});

test('each threshold has five selectable lines and pending thresholds are presented in order', () => {
  const { length } = ENTRY_MILESTONES;
  expect(new Set(ENTRY_MILESTONES.map(count => ENTRY_THEMES[count].scene)).size).toBe(length);
  let acknowledged = 0;
  for (const count of ENTRY_MILESTONES) {
    expect(nextEntryMilestone(1001, acknowledged)).toBe(count);
    expect(nextEntryMilestone(count - 1, acknowledged)).toBeUndefined();
    expect(new Set(Array.from({ length: 5 }, (_, index) => pickEntryMilestoneCopy(count, () => (index + .5) / 5))).size).toBe(5);
    acknowledged = count;
  }
  expect(nextEntryMilestone(1001, acknowledged)).toBeUndefined();
});
