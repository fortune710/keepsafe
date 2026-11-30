import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/providers/auth-provider';
import { TABLES } from '@/constants/supabase';
import { supabase } from '@/lib/supabase';
import { deviceStorage } from '@/services/device-storage';
import { XpCache, XpService } from '@/services/xp-service';
import { startForegroundQueueProcessor } from '@/services/background-task-manager';
import { activateStreakReminders, cancelStreakReminders, reconcileStreakReminders } from '@/services/streak-reminder';
import { PushNotificationService } from '@/services/push-notification-service';
import type { EntryMilestone } from '@/lib/entry-milestones/celebration';

/** Keeps local XP progress responsive and reconciles it with the authoritative account state. */
export function useXpProgress(watch = true) {
  const { user } = useAuthContext();
  const userId = user?.id;
  const queryClient = useQueryClient();
  const queryKey = ['xp', userId];
  const query = useQuery({
    queryKey, enabled: !!userId,
    queryFn: async () => {
      if (!userId) throw new Error('Sign in to see your progress');
      const cache = await XpService.cached(userId);
      if (cache.snapshot) queryClient.setQueryData(['xp', userId], cache);
      if (cache.snapshot && Date.now() - cache.fetchedAt < 300000) return cache;
      try {
        let fresh = await XpService.refresh(userId);
        if (!fresh.snapshot?.time_zone) {
          const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
          fresh = await XpService.setTimeZone(userId, zone, true);
        }
        return fresh;
      } catch (error) {
        const current = await XpService.cached(userId);
        if (current.snapshot) return current;
        throw error;
      }
    },
  });
  const refresh = useMutation({ mutationFn: async () => {
    if (!userId) throw new Error('Sign in to see your progress');
    return XpService.refresh(userId);
  }});
  const setTimeZone = useMutation({ mutationFn: async (zone: string) => {
    if (!userId) throw new Error('Sign in to change your time zone');
    return XpService.setTimeZone(userId, zone);
  }});
  const acknowledge = useMutation({ networkMode: 'always', mutationFn: async (level: number) => {
    if (!userId) throw new Error('Sign in to acknowledge progress');
    return XpService.acknowledge(userId, level);
  }});
  const acknowledgeEntry = useMutation({ networkMode: 'always', mutationFn: async (count: EntryMilestone) => {
    if (!userId) throw new Error('Sign in to acknowledge progress');
    return XpService.acknowledgeEntry(userId, count);
  }});
  useEffect(() => {
    if (!userId || !watch) return;
    activateStreakReminders(userId);
    const reconcile = () => { void reconcileStreakReminders(userId).catch(() => undefined); };
    const syncSettings = () => { void queryClient.fetchQuery({
      queryKey: ['notification-settings', userId],
      queryFn: async () => {
        const settings = await PushNotificationService.getNotificationSettings(userId, true);
        if (!settings) throw new Error('Unable to refresh notification settings');
        return settings;
      },
      staleTime: 0,
    }).then(() => {
      reconcile();
    }).catch(() => undefined); };
    reconcile();
    syncSettings();
    const unsubscribe = deviceStorage.on('xpChanged', ({ userId: changed, value }: { userId: string; value: XpCache }) => {
      if (changed === userId) { queryClient.setQueryData(['xp', userId], value); reconcile(); }
    });
    const sync = () => { void XpService.refresh(userId).catch(() => undefined); };
    const unsubscribeOnline = onlineManager.subscribe(online => {
      if (!online) return;
      sync(); syncSettings(); void startForegroundQueueProcessor();
    });
    const state = AppState.addEventListener('change', next => {
      if (next !== 'active') return;
      void startForegroundQueueProcessor();
      syncSettings();
      reconcile();
      void XpService.cached(userId).then(cache => {
        if (cache.pendingXpAcknowledgement || cache.pendingEntryAcknowledgement || Date.now() - cache.fetchedAt >= 300000) sync();
      });
    });
    const channel = supabase.channel(`xp-progress-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLES.USER_XP, filter: `user_id=eq.${userId}` }, sync)
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLES.NOTIFICATION_SETTINGS, filter: `user_id=eq.${userId}` }, syncSettings)
      .subscribe(status => { if (status === 'SUBSCRIBED') { sync(); syncSettings(); void startForegroundQueueProcessor(); } });
    return () => { unsubscribe(); unsubscribeOnline(); state.remove(); void supabase.removeChannel(channel); void cancelStreakReminders(userId, true); };
  }, [userId, queryClient, watch]);
  return { ...query, refresh, setTimeZone, acknowledge, acknowledgeEntry };
}
