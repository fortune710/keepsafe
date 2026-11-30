import { PushNotificationService } from '@/services/push-notification-service';
import { deviceStorage } from '@/services/device-storage';
import { NotificationSettings } from '@/types/notifications';
import { supabase } from '@/lib/supabase';
import { waitFor } from '@testing-library/react-native';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/services/device-storage', () => ({ deviceStorage: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } }));
const user = '00000000-0000-4000-8000-000000000001';
const old = { push_notifications: true, entry_reminder: false, friend_requests: true, friend_activity: true };

describe('streak notification preference', () => {
  beforeEach(() => { jest.clearAllMocks(); });
  it('defaults the new preference on for an existing cached account', async () => {
    jest.mocked(deviceStorage.getItem).mockResolvedValueOnce(old);
    expect((await PushNotificationService.getNotificationSettings(user))?.[NotificationSettings.STREAK_REMINDERS]).toBe(true);
  });
  it('loads a different device preference from the server', async () => {
    jest.mocked(deviceStorage.getItem).mockResolvedValueOnce({ ...old, streak_reminders: true });
    jest.mocked(supabase.from).mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...old, streak_reminders: false }, error: null }) }) }) } as never);
    expect((await PushNotificationService.getNotificationSettings(user, true))?.streak_reminders).toBe(false);
    expect(deviceStorage.setItem).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ streak_reminders: false }));
  });
  it('rolls the local cache back if saving fails', async () => {
    const previous = { ...old, streak_reminders: true };
    jest.mocked(deviceStorage.getItem).mockResolvedValueOnce(previous);
    jest.mocked(supabase.from).mockReturnValue({ upsert: async () => ({ error: { message: 'offline' } }) } as never);
    await expect(PushNotificationService.saveNotificationSettings(user, { ...previous, streak_reminders: false })).rejects.toThrow('offline');
    expect(deviceStorage.setItem).toHaveBeenLastCalledWith(expect.any(String), previous);
  });
  it('keeps reminders enabled by default for accounts without a settings row', async () => {
    jest.mocked(deviceStorage.getItem).mockResolvedValueOnce(null);
    jest.mocked(supabase.from).mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) } as never);
    expect((await PushNotificationService.getNotificationSettings(user))?.streak_reminders).toBe(true);
  });
  it('serializes concurrent saves so a failed first save cannot overwrite the second', async () => {
    let finishFirst!: (value: any) => void;
    const first = new Promise(resolve => { finishFirst = resolve; });
    jest.mocked(deviceStorage.getItem).mockResolvedValue({ ...old, streak_reminders: true });
    const upsert = jest.fn().mockReturnValueOnce(first).mockResolvedValueOnce({ error: null });
    jest.mocked(supabase.from).mockReturnValue({ upsert } as never);
    const one = PushNotificationService.saveNotificationSettings(user, { ...old, streak_reminders: false });
    const two = PushNotificationService.saveNotificationSettings(user, { ...old, streak_reminders: true });
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    finishFirst({ error: { message: 'failed' } });
    await expect(one).rejects.toThrow('failed');
    await two;
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(deviceStorage.setItem).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ streak_reminders: true }));
  });
  it('returns the latest cache when a refresh fails after a save', async () => {
    let finishRefresh!: (value: any) => void;
    const refresh = new Promise(resolve => { finishRefresh = resolve; });
    let cached = { ...old, streak_reminders: true };
    jest.mocked(deviceStorage.getItem).mockImplementation(async () => cached as never);
    jest.mocked(deviceStorage.setItem).mockImplementation(async (_key, value) => { cached = value as typeof cached; });
    const maybeSingle = jest.fn(() => refresh);
    jest.mocked(supabase.from).mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle }) }),
      upsert: async () => ({ error: null }),
    } as never);
    const pending = PushNotificationService.getNotificationSettings(user, true);
    await waitFor(() => expect(maybeSingle).toHaveBeenCalled());
    await PushNotificationService.saveNotificationSettings(user, { ...old, streak_reminders: false });
    finishRefresh({ data: null, error: { message: 'offline' } });
    expect((await pending)?.streak_reminders).toBe(false);
  });
});
