import { streakReminderDates, activateStreakReminders, cancelStreakReminders, reconcileStreakReminders, resumeStreakReminders, suspendStreakReminders } from '@/services/streak-reminder';
import { deviceStorage } from '@/services/device-storage';
import { XpService } from '@/services/xp-service';
import { PushNotificationService } from '@/services/push-notification-service';
import { LocalNotificationService } from '@/services/local-notification-service';
import * as Notifications from 'expo-notifications';

jest.mock('@/services/device-storage', () => ({ deviceStorage: { getItem: jest.fn() } }));
jest.mock('@/services/xp-service', () => ({ XpService: { cached: jest.fn() } }));
jest.mock('@/services/push-notification-service', () => ({ PushNotificationService: { getNotificationSettings: jest.fn() } }));
jest.mock('@/services/local-notification-service', () => ({ LocalNotificationService: { cancelScheduledNotification: jest.fn(), scheduleNotification: jest.fn() } }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(), SchedulableTriggerInputTypes: { DATE: 'date' } }));

const iso = (dates: Date[]) => dates.map(date => date.toISOString());
describe('streak reminder wall-clock times', () => {
  it('schedules only remaining times today', () => {
    expect(iso(streakReminderDates(new Date('2026-11-29T20:30:00Z'), 'America/New_York', '2026-11-28')))
      .toEqual(['2026-11-29T21:00:00.000Z', '2026-11-30T03:00:00.000Z']);
  });
  it('schedules tomorrow after an entry, including the daylight saving change', () => {
    expect(iso(streakReminderDates(new Date('2026-03-07T22:00:00Z'), 'America/New_York', '2026-03-07')))
      .toEqual(['2026-03-08T16:00:00.000Z', '2026-03-08T20:00:00.000Z', '2026-03-09T02:00:00.000Z']);
  });
  it('does not schedule for an expired streak', () => {
    expect(streakReminderDates(new Date('2026-11-29T20:30:00Z'), 'America/New_York', '2026-11-27')).toEqual([]);
  });
  it('uses the saved time zone', () => {
    expect(iso(streakReminderDates(new Date('2026-11-29T10:00:00Z'), 'Asia/Tokyo', '2026-11-28')))
      .toEqual(['2026-11-29T13:00:00.000Z']);
  });
});

describe('streak reminder reconciliation', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-29T15:00:00Z'));
    jest.clearAllMocks();
    activateStreakReminders('owner');
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: 'granted' } as never);
    jest.mocked(PushNotificationService.getNotificationSettings).mockResolvedValue({ push_notifications: true, streak_reminders: true } as never);
    jest.mocked(XpService.cached).mockResolvedValue({ pending: {}, snapshot: { current_streak: 2, last_entry_date: '2026-11-28', time_zone: 'America/New_York' } } as never);
    jest.mocked(deviceStorage.getItem).mockResolvedValue([]);
  });
  afterEach(() => jest.useRealTimers());
  it('schedules three separately identified reminders', async () => {
    await reconcileStreakReminders('owner');
    expect(jest.mocked(LocalNotificationService.scheduleNotification).mock.calls.map(([v]) => v.identifier)).toEqual(['streak_owner_12', 'streak_owner_16', 'streak_owner_22']);
  });
  it('chooses a matching message at random for each afternoon and evening reminder', async () => {
    const random = jest.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.99);
    try {
      await reconcileStreakReminders('owner');
      const calls = jest.mocked(LocalNotificationService.scheduleNotification).mock.calls;
      expect(calls[0][0].content).toMatchObject({ title: 'How are you doing today?' });
      expect(calls[1][0].content).toMatchObject({
        title: 'Your streak called', body: 'It would love a little moment from your day.',
      });
      expect(calls[2][0].content).toMatchObject({
        title: 'Last call for today’s moment', body: 'Add an entry before midnight to keep your streak going.',
      });
      expect(random).toHaveBeenCalledTimes(2);
    } finally {
      random.mockRestore();
    }
  });
  it('suppresses reminders while any local entry remains queued and restores after failure', async () => {
    jest.mocked(deviceStorage.getItem).mockResolvedValueOnce([{ userId: 'owner' }, { userId: 'owner' }]);
    await reconcileStreakReminders('owner');
    expect(LocalNotificationService.scheduleNotification).not.toHaveBeenCalled();
    await reconcileStreakReminders('owner');
    expect(LocalNotificationService.scheduleNotification).toHaveBeenCalledTimes(3);
  });
  it('respects the preference and device permission', async () => {
    jest.mocked(PushNotificationService.getNotificationSettings).mockResolvedValueOnce({ push_notifications: true, streak_reminders: false } as never);
    await reconcileStreakReminders('owner');
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({ status: 'denied' } as never);
    await reconcileStreakReminders('owner');
    expect(LocalNotificationService.scheduleNotification).not.toHaveBeenCalled();
  });
  it('does not schedule while an opt-out is being saved or settings are unknown', async () => {
    suspendStreakReminders('owner');
    try {
      await reconcileStreakReminders('owner');
      expect(LocalNotificationService.scheduleNotification).not.toHaveBeenCalled();
    } finally {
      resumeStreakReminders('owner');
    }
    jest.mocked(PushNotificationService.getNotificationSettings).mockResolvedValueOnce(null);
    await reconcileStreakReminders('owner');
    expect(LocalNotificationService.scheduleNotification).not.toHaveBeenCalled();
  });
  it('serializes simultaneous refreshes and does not restore after sign-out', async () => {
    const first = reconcileStreakReminders('owner');
    const second = reconcileStreakReminders('owner');
    const signOut = cancelStreakReminders('owner', true);
    await Promise.all([first, second, signOut]);
    expect(LocalNotificationService.scheduleNotification).not.toHaveBeenCalled();
  });
  it('schedules tomorrow on a cross-device confirmation', async () => {
    jest.mocked(XpService.cached).mockResolvedValueOnce({ pending: {}, snapshot: { current_streak: 3, last_entry_date: '2026-11-29', time_zone: 'America/New_York' } } as never);
    await reconcileStreakReminders('owner');
    const trigger = jest.mocked(LocalNotificationService.scheduleNotification).mock.calls[0][0].trigger as { date: Date };
    expect(trigger.date.toISOString()).toBe('2026-11-30T17:00:00.000Z');
  });
});
