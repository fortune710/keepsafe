import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useXpProgress } from '../use-xp-progress';

const mockSync = jest.fn().mockResolvedValue({});
const mockQueryClient = { fetchQuery: jest.fn().mockResolvedValue({}), setQueryData: jest.fn() };
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({}), useMutation: () => ({}), useQueryClient: () => mockQueryClient, onlineManager: { subscribe: () => jest.fn() } }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));
jest.mock('@/services/xp-service', () => ({ XpService: { syncDeviceTimeZone: (...args: unknown[]) => mockSync(...args) } }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: { on: () => jest.fn() } }));
jest.mock('@/services/background-task-manager', () => ({ startForegroundQueueProcessor: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/streak-reminder', () => ({ activateStreakReminders: jest.fn(), cancelStreakReminders: jest.fn().mockResolvedValue(undefined), reconcileStreakReminders: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/services/push-notification-service', () => ({ PushNotificationService: { getNotificationSettings: jest.fn().mockResolvedValue({}) } }));
jest.mock('@/lib/supabase', () => ({ supabase: { channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; }, removeChannel: jest.fn() } }));

test('checks the device time zone on app startup and when returning to the foreground', () => {
  let change: (state: string) => void = () => {};
  const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => { change = callback as (state: string) => void; return { remove: jest.fn() }; });
  mockSync.mockClear();
  const hook = renderHook(() => useXpProgress());
  expect(mockSync).toHaveBeenCalledTimes(1);
  act(() => change('active'));
  expect(mockSync).toHaveBeenCalledTimes(2);
  hook.unmount();
  listener.mockRestore();
});
