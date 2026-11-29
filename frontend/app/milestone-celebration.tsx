import React, { useRef } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { z } from 'zod';
import { XpCelebration } from '@/components/xp/celebration';
import { useXpProgress } from '@/hooks/use-xp-progress';
import { MILESTONES, milestoneForXp } from '@/lib/xp/progression';
import { useAuthContext } from '@/providers/auth-provider';

const routeLevel = z.string().regex(/^[1-9]$/).transform(Number);

export default function MilestoneCelebrationScreen() {
  const { user, loading } = useAuthContext();
  const params = useLocalSearchParams<{ level?: string }>();
  const { data, isPending, acknowledge } = useXpProgress(false);
  const continued = useRef(false);
  const selected = routeLevel.safeParse(params.level);
  const snapshot = data?.snapshot;

  if (loading || (user && isPending)) return <View style={styles.loading} />;
  if (!user) return <Redirect href="/" />;
  if (!snapshot || snapshot.user_id !== user.id || !selected.success) return <Redirect href="/calendar" />;

  const level = selected.data;
  const thresholds = snapshot.milestones.map(item => item.threshold);
  if (level <= snapshot.acknowledged_milestone || level > milestoneForXp(snapshot.total_xp, thresholds)) {
    return <Redirect href="/calendar" />;
  }

  const names = snapshot.milestones.map(item => item.name);
  const previousLevel = snapshot.acknowledged_milestone;
  const continueJourney = () => {
    if (continued.current) return;
    continued.current = true;
    acknowledge.mutate(level, {
      onSuccess: () => {
        if (router.canGoBack()) router.back();
        else router.replace('/calendar');
      },
      onError: () => { continued.current = false; },
    });
  };

  return (
    <XpCelebration
      key={`${user.id}:${level}`}
      userId={user.id}
      name={names[level] ?? MILESTONES[level]}
      previousName={names[previousLevel] ?? MILESTONES[previousLevel]}
      level={level}
      previousLevel={previousLevel}
      totalXp={snapshot.total_xp}
      passed={names.slice(previousLevel + 1, level)}
      onContinue={continueJourney}
    />
  );
}

const styles = StyleSheet.create({ loading: { flex: 1, backgroundColor: '#281741' } });
