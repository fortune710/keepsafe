import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, usePathname, useRootNavigationState, type Href } from 'expo-router';
import { useAuthContext } from '@/providers/auth-provider';
import { useSaveLock } from '@/providers/save-lock-provider';
import { useXpProgress } from '@/hooks/use-xp-progress';
import { milestoneForXp } from '@/lib/xp/progression';
import { nextEntryMilestone } from '@/lib/entry-milestones/celebration';
import { XpService } from '@/services/xp-service';

const CELEBRATION_ROUTE = '/milestone-celebration';
const ENTRY_CELEBRATION_ROUTE = '/entry-milestone-celebration';

/** Synchronizes progress throughout the signed-in app and presents confirmed milestones. */
export function XpRuntime() {
  const { user, loading } = useAuthContext();
  const { isSaveLocked } = useSaveLock();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const previous = useRef<string | undefined>(undefined);
  const shown = useRef(0);
  const showingEntry = useRef<number | undefined>(undefined);
  // A second save can publish while the router is still opening the first celebration.
  const openingCelebration = useRef(false);
  const pathname = usePathname();
  const navigation = useRootNavigationState();
  const client = useQueryClient();
  const { mutate: clearXp } = useMutation({
    mutationFn: XpService.clear,
    networkMode: 'always',
    onError: error => console.error('Unable to clear cached progress', error),
  });
  const { data } = useXpProgress();
  const snapshot = data?.snapshot;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (loading) return;
    const old = previous.current;
    if (old && old !== user?.id) {
      client.removeQueries({ queryKey: ['xp', old] });
      clearXp(old);
    }
    if (old !== user?.id) {
      shown.current = 0;
      showingEntry.current = undefined;
      openingCelebration.current = false;
    }
    previous.current = user?.id;
  }, [user?.id, loading, client, clearXp]);

  useEffect(() => {
    if (pathname === CELEBRATION_ROUTE || pathname === ENTRY_CELEBRATION_ROUTE) {
      openingCelebration.current = false;
      return;
    }
    if (openingCelebration.current || loading || !foreground || !user || !navigation?.key
      || isSaveLocked || snapshot?.user_id !== user.id) return;
    if (pathname === '/' || pathname.startsWith('/onboarding') || pathname === '/capture/details') return;

    const entryMilestone = nextEntryMilestone(snapshot.entry_count ?? 0,
      Math.max(snapshot.acknowledged_entry_milestone ?? 0, data?.pendingEntryAcknowledgement ?? 0));
    if (entryMilestone !== undefined) {
      if (showingEntry.current === entryMilestone) return;
      showingEntry.current = entryMilestone;
      openingCelebration.current = true;
      router.push({ pathname: ENTRY_CELEBRATION_ROUTE, params: { count: entryMilestone } } as Href);
      return;
    }
    showingEntry.current = undefined;

    const level = milestoneForXp(snapshot.total_xp, snapshot.milestones.map(item => item.threshold));
    if (level <= Math.max(snapshot.acknowledged_milestone, data?.pendingXpAcknowledgement ?? 0, shown.current)) return;

    shown.current = level;
    openingCelebration.current = true;
    router.push({ pathname: CELEBRATION_ROUTE, params: { level } } as Href);
  }, [loading, foreground, user, navigation?.key, pathname, isSaveLocked, snapshot, data?.pendingEntryAcknowledgement, data?.pendingXpAcknowledgement]);

  return null;
}
