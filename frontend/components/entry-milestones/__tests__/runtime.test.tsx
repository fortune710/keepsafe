import { render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState } from 'react-native';
import { XpRuntime } from '@/components/xp/runtime';
import { MILESTONES, THRESHOLDS } from '@/lib/xp/progression';

const mockUser = { id: 'da336cb9-1cee-469e-9bab-08aa3b639a84' };
const emptyProgress = {
  user_id: mockUser.id,
  entry_count: 0,
  acknowledged_entry_milestone: 0,
  acknowledged_milestone: 0,
  total_xp: 0,
  version: 0,
  milestones: MILESTONES.map((name, index) => ({ name, threshold: THRESHOLDS[index] })),
};
const previousAppState = AppState.currentState;
let mockPath: string;
let mockLocked: boolean;
let mockPending: number | undefined;
let mockSnapshot: typeof emptyProgress;
const mockQueryClient = { removeQueries: jest.fn() };
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  usePathname: () => mockPath,
  useRootNavigationState: () => ({ key: 'root' }),
}));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => mockQueryClient, useMutation: () => ({ mutate: jest.fn() }) }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: mockUser, loading: false }) }));
jest.mock('@/providers/save-lock-provider', () => ({ useSaveLock: () => ({ isSaveLocked: mockLocked }) }));
jest.mock('@/services/xp-service', () => ({ XpService: { clear: jest.fn() } }));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({ data: { snapshot: mockSnapshot, pendingEntryAcknowledgement: mockPending } }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  AppState.currentState = 'active';
  mockPath = '/calendar';
  mockLocked = false;
  mockPending = undefined;
  mockSnapshot = { ...emptyProgress };
});

afterEach(() => { AppState.currentState = previousAppState; });

const entryRoute = (count: number) => ({ pathname: '/entry-milestone-celebration', params: { count } });
const xpRoute = (level: number) => ({ pathname: '/milestone-celebration', params: { level } });

function publishProgress(app: ReturnType<typeof render>, changes: Partial<typeof emptyProgress>) {
  mockSnapshot = { ...mockSnapshot, ...changes, version: mockSnapshot.version + 1 };
  app.rerender(<XpRuntime />);
}

test.each([
  [1, 0], [10, 1], [50, 10], [100, 50], [250, 100], [500, 250], [1000, 500],
])('opens the %i-entry celebration at its threshold, once across two overlapping saves', (count, previous) => {
  mockSnapshot = { ...emptyProgress, entry_count: count - 1, acknowledged_entry_milestone: previous };
  const app = render(<XpRuntime />);
  expect(router.push).not.toHaveBeenCalled();

  // Both uploads can complete before the router reports that the first screen is open.
  publishProgress(app, { entry_count: count });
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith(entryRoute(count));

  publishProgress(app, { entry_count: count + 1 });
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPath = '/entry-milestone-celebration';
  app.rerender(<XpRuntime />);
  mockPath = '/calendar';
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPending = count;
  app.rerender(<XpRuntime />);
  publishProgress(app, { acknowledged_entry_milestone: count });
  expect(router.push).toHaveBeenCalledTimes(1);
});

test.each([
  [1, 100], [2, 250], [3, 475], [4, 813], [5, 1320], [6, 2081], [7, 3223], [8, 4936], [9, 7506],
])('opens XP milestone %i at %i XP, once across two overlapping saves', (level, threshold) => {
  mockSnapshot = { ...emptyProgress, total_xp: threshold - 1, acknowledged_milestone: level - 1 };
  const app = render(<XpRuntime />);
  expect(router.push).not.toHaveBeenCalled();

  publishProgress(app, { total_xp: threshold });
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith(xpRoute(level));

  publishProgress(app, { total_xp: threshold + 10 });
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPath = '/milestone-celebration';
  app.rerender(<XpRuntime />);
  mockPath = '/calendar';
  app.rerender(<XpRuntime />);
  publishProgress(app, { acknowledged_milestone: level });
  expect(router.push).toHaveBeenCalledTimes(1);
});

test('waits for capture to finish, then presents the entry celebration and XP promotion in order', () => {
  mockPath = '/capture/details';
  mockLocked = true;
  const app = render(<XpRuntime />);
  publishProgress(app, { entry_count: 10, acknowledged_entry_milestone: 1, total_xp: 100 });
  expect(router.push).not.toHaveBeenCalled();

  mockPath = '/capture';
  mockLocked = false;
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenNthCalledWith(1, entryRoute(10));

  mockPath = '/entry-milestone-celebration';
  mockPending = 10;
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPath = '/capture';
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenNthCalledWith(2, xpRoute(1));
  expect(router.push).toHaveBeenCalledTimes(2);
});

test('waits for an in-flight XP celebration before opening the entry milestone earned by another upload', () => {
  mockSnapshot = { ...emptyProgress, entry_count: 8, acknowledged_entry_milestone: 1, total_xp: 90 };
  const app = render(<XpRuntime />);

  publishProgress(app, { entry_count: 9, total_xp: 100 });
  expect(router.push).toHaveBeenNthCalledWith(1, xpRoute(1));

  publishProgress(app, { entry_count: 10, total_xp: 110 });
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPath = '/milestone-celebration';
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenCalledTimes(1);

  mockPath = '/calendar';
  app.rerender(<XpRuntime />);
  expect(router.push).toHaveBeenNthCalledWith(2, entryRoute(10));
  expect(router.push).toHaveBeenCalledTimes(2);
});
