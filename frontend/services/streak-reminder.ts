import { TZDate } from '@date-fns/tz';
import * as Notifications from 'expo-notifications';
import { LocalNotificationService } from './local-notification-service';

/** Refreshes the next-day reminder after the server confirms an entry. */
export async function scheduleStreakReminder(userId: string, streak: number, timeZone = 'UTC'): Promise<void> {
  const identifier = `streak_${userId}`;
  const nextNoon = new TZDate(Date.now(), timeZone);
  nextNoon.setDate(nextNoon.getDate() + 1);
  nextNoon.setHours(12, 0, 0, 0);
  await LocalNotificationService.cancelScheduledNotification(identifier);
  await LocalNotificationService.scheduleNotification({
    identifier,
    content: { title: 'How are you doing today?', body: `Capture your day to keep your ${streak} day streak alive!`, data: { page: '/capture' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: nextNoon },
  });
}
