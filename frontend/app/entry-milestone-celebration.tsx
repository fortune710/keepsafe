import { useCallback, useRef } from 'react';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { BackHandler, StyleSheet, View } from 'react-native';
import { z } from 'zod';
import { EntryMilestoneCelebration } from '@/components/entry-milestones/celebration';
import { useEntryMilestonePhotos } from '@/hooks/use-entry-milestone-photos';
import { useXpProgress } from '@/hooks/use-xp-progress';
import { entryMilestoneSchema } from '@/lib/validations/xp';
import { useAuthContext } from '@/providers/auth-provider';

const routeCount = z.string().regex(/^\d+$/).transform(Number).pipe(entryMilestoneSchema);

export default function EntryMilestoneCelebrationScreen() {
  const { user, loading } = useAuthContext();
  const { count: rawCount } = useLocalSearchParams<{ count?: string }>();
  const { data, isPending, acknowledgeEntry } = useXpProgress(false);
  const submitting = useRef(false);
  const count = routeCount.safeParse(rawCount).data;
  const snapshot = data?.snapshot;
  const canAcknowledge = count !== undefined && snapshot?.user_id === user?.id && count <= (snapshot?.entry_count ?? 0);
  const photos = useEntryMilestonePhotos(canAcknowledge ? count : undefined);
  const { mutate } = acknowledgeEntry;

  const continueJourney = useCallback(() => {
    if (!canAcknowledge || submitting.current) return;
    submitting.current = true;
    mutate(count, {
      onSuccess: () => {
        if (router.canGoBack()) router.back();
        else router.replace('/calendar');
      },
      onError: () => { submitting.current = false; },
    });
  }, [canAcknowledge, count, mutate]);

  useFocusEffect(useCallback(() => {
    if (!canAcknowledge) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      continueJourney();
      return true;
    });
    return () => listener.remove();
  }, [canAcknowledge, continueJourney]));

  if (loading || (user && isPending)) return <View style={styles.loading} />;
  if (!user) return <Redirect href="/" />;
  if (!canAcknowledge) return <Redirect href="/calendar" />;

  return (
    <EntryMilestoneCelebration
      key={`${user.id}:${count}`}
      count={count}
      onContinue={continueJourney}
      saving={acknowledgeEntry.isPending}
      error={acknowledgeEntry.isError}
      photos={photos}
    />
  );
}

const styles = StyleSheet.create({ loading: { flex: 1, backgroundColor: '#171E3C' } });
