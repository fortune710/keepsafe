import { TZDate } from '@date-fns/tz';
import * as Notifications from 'expo-notifications';
import { deviceStorage } from './device-storage';
import { LocalNotificationService } from './local-notification-service';
import { PushNotificationService } from './push-notification-service';
import { XpService } from './xp-service';
import { NotificationSettings } from '@/types/notifications';

const hours = [12, 16, 22] as const;
const afternoonMessages = [
  { title: 'Your streak called', body: 'It would love a little moment from your day.' },
  { title: 'A little something for the diary?', body: 'Save a moment today and keep your streak going.' },
  { title: 'Your day has a story', body: 'Save a piece of it and keep your streak alive.' },
  { title: 'The diary is listening', body: 'Got a moment worth keeping? Your streak would love to see it.' },
  { title: 'One for the memories', body: 'Add today’s moment and give your streak another day.' },
  { title: 'Your streak likes the afternoon', body: 'Save a moment whenever you’re ready.' },
  { title: 'A small moment goes a long way', body: 'Add something from today and keep your streak going.' },
  { title: 'Today called for a page', body: 'Save a moment before the day gets away from you.' },
  { title: 'Your diary has room for today', body: 'Add a moment and keep that streak growing.' },
  { title: 'Keep a little of today', body: 'Your next diary entry keeps your streak going, too.' },
];
const eveningMessages = [
  { title: 'A little before midnight', body: 'Save a moment now to keep your streak going.' },
  { title: 'One last thing before bed', body: 'Add today’s moment and tuck your streak in safely.' },
  { title: 'Your streak is still awake', body: 'Save an entry before midnight to keep it going.' },
  { title: 'Today’s almost a memory', body: 'Save a piece of it before midnight and keep your streak alive.' },
  { title: 'A quick note from your streak', body: 'There’s still time to save a moment today.' },
  { title: 'The diary can stay up a little longer', body: 'Add today’s entry before midnight to keep your streak.' },
  { title: 'Before you call it a day', body: 'Save one moment and give your streak another day.' },
  { title: 'Psst. Your streak.', body: 'Add a moment before midnight to keep it going.' },
  { title: 'A page before the pillow?', body: 'Save today’s moment before midnight and keep your streak alive.' },
  { title: 'Last call for today’s moment', body: 'Add an entry before midnight to keep your streak going.' },
];
const locks = new Map<string, Promise<void>>();
const inactive = new Set<string>();
const suspended = new Map<string, number>();
const identifiers = (userId: string) => [`streak_${userId}`, ...hours.map(hour => `streak_${userId}_${hour}`)];

function serialized(userId: string, work: () => Promise<void>): Promise<void> {
  const next = (locks.get(userId) ?? Promise.resolve()).catch(() => undefined).then(work);
  locks.set(userId, next);
  return next.finally(() => { if (locks.get(userId) === next) locks.delete(userId); });
}

/** Compute eligible wall-clock delivery times in the account's streak time zone. */
export function streakReminderDates(now: Date, timeZone: string, lastEntryDate: string | null): Date[] {
  if (!lastEntryDate) return [];
  const today = new TZDate(now, timeZone);
  const dateKey = (date: TZDate) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const yesterday = new TZDate(now, timeZone);
  yesterday.setDate(yesterday.getDate() - 1);
  const target = new TZDate(now, timeZone);
  if (lastEntryDate === dateKey(today)) target.setDate(target.getDate() + 1);
  else if (lastEntryDate !== dateKey(yesterday)) return [];
  return hours.map(hour => {
    const date = new TZDate(target, timeZone);
    date.setHours(hour, 0, 0, 0);
    return new Date(date.getTime());
  }).filter(date => date.getTime() > now.getTime());
}

async function cancel(userId: string) {
  for (const id of identifiers(userId)) await LocalNotificationService.cancelScheduledNotification(id);
}

/** Activate scheduling for the signed-in account. */
export function activateStreakReminders(userId: string) { inactive.delete(userId); }

/** Suppress scheduling while an opt-out is being saved. */
export function suspendStreakReminders(userId: string) {
  suspended.set(userId, (suspended.get(userId) ?? 0) + 1);
}

/** Release a pending opt-out after its save or rollback completes. */
export function resumeStreakReminders(userId: string) {
  const remaining = (suspended.get(userId) ?? 1) - 1;
  if (remaining > 0) suspended.set(userId, remaining);
  else suspended.delete(userId);
}

/** Cancel reminders and prevent stale asynchronous refreshes from restoring them after sign-out. */
export function cancelStreakReminders(userId: string, deactivate = false): Promise<void> {
  if (deactivate) inactive.add(userId);
  return serialized(userId, () => cancel(userId));
}

/** Rebuild the account's reminders from confirmed progress, settings and the persisted entry queue. */
export function reconcileStreakReminders(userId: string): Promise<void> {
  return serialized(userId, async () => {
    await cancel(userId);
    if (inactive.has(userId)) return;
    const [settings, progress, queue, permission] = await Promise.all([
      PushNotificationService.getNotificationSettings(userId), XpService.cached(userId),
      deviceStorage.getItem<{ userId: string }[]>('entry_processing_queue'), Notifications.getPermissionsAsync(),
    ]);
    if (inactive.has(userId) || suspended.has(userId) || !settings || settings[NotificationSettings.PUSH_NOTIFICATIONS] === false
      || settings?.[NotificationSettings.STREAK_REMINDERS] === false || permission.status !== 'granted'
      || queue?.some(item => item.userId === userId) || Object.keys(progress.pending).length > 0 || !progress.snapshot?.current_streak) return;
    const snapshot = progress.snapshot;
    for (const date of streakReminderDates(new Date(), snapshot.time_zone || 'UTC', snapshot.last_entry_date)) {
      if (inactive.has(userId) || suspended.has(userId)) return;
      const hour = new TZDate(date, snapshot.time_zone || 'UTC').getHours();
      const messages = hour === 16 ? afternoonMessages : hour === 22 ? eveningMessages : null;
      const message = messages
        ? messages[Math.floor(Math.random() * messages.length)]
        : { title: 'How are you doing today?', body: `Capture your day to keep your ${snapshot.current_streak} day streak alive!` };
      await LocalNotificationService.scheduleNotification({
        identifier: `streak_${userId}_${hour}`,
        content: { ...message, data: { page: '/capture' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
      });
    }
  });
}
