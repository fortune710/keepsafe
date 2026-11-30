import { PushNotificationService } from '@/services/push-notification-service';
import { deviceStorage } from '@/services/device-storage';
import { NotificationSettings } from '@/types/notifications';
import { supabase } from '@/lib/supabase';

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
});
