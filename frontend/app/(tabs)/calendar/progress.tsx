import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { ChevronLeft, LockKeyhole } from 'lucide-react-native';
import { scale, verticalScale } from 'react-native-size-matters';
import Animated, {
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useXpProgress } from '@/hooks/use-xp-progress';
import {
  MILESTONES,
  milestoneForXp,
  streakMultiplier,
  THRESHOLDS,
} from '@/lib/xp/progression';
import { Colors } from '@/lib/constants';
import { useJourneyTransition } from '@/components/calendar/journey-transition';
import { GlassSurface } from '@/components/glass-surface';

export default function ProgressScreen() {
  const progress = useXpProgress(false);
  const snapshot = progress.data?.snapshot;
  const transition = useJourneyTransition();
  const contentVisible = !transition?.active || !!transition.closing;
  const navigation = useNavigation();
  const heroRef = useRef<View>(null);
  const routeSettled = useRef(false);
  const measure = transition?.measure;
  const arrive = transition?.arrive;
  const measureSettledHero = useCallback(() => {
    if (!routeSettled.current || !heroRef.current || !measure || !arrive)
      return;
    requestAnimationFrame(() => {
      if (!heroRef.current) return;
      measure(heroRef.current, (rect) => {
        if (rect) arrive(rect);
      });
    });
  }, [arrive, measure]);
  useEffect(() => {
    const unsubscribe = (navigation as any).addListener(
      'transitionEnd',
      (event: { data?: { closing?: boolean } }) => {
        if (event.data?.closing) return;
        routeSettled.current = true;
        measureSettledHero();
      },
    );
    return unsubscribe;
  }, [navigation, measureSettledHero]);
  const [pendingAction, setPendingAction] = useState<any>(null);
  const backPending = useRef(false);
  const queuedBack = useRef<any>(null);
  usePreventRemove(!pendingAction, ({ data }) => {
    if (backPending.current) return;
    if (transition?.active) {
      if (!transition.closing && !queuedBack.current)
        queuedBack.current = data.action;
      return;
    }
    backPending.current = true;
    const finish = () => setPendingAction(data.action);
    if (
      !['GO_BACK', 'POP', 'POP_TO_TOP'].includes(data.action.type) ||
      !transition ||
      !heroRef.current
    ) {
      finish();
      return;
    }
    transition.measure(heroRef.current, (rect) => {
      if (!transition.close(finish, rect)) finish();
    });
  });
  useEffect(() => {
    if (pendingAction) navigation.dispatch(pendingAction);
  }, [navigation, pendingAction]);
  useEffect(() => {
    if (transition?.active || !queuedBack.current) return;
    const action = queuedBack.current;
    queuedBack.current = null;
    navigation.dispatch(action);
  }, [navigation, transition?.active]);
  const defaultReveal = useSharedValue(1);
  const reveal = transition?.reveal ?? defaultReveal;
  const surfaceReveal = transition?.surfaceReveal ?? defaultReveal;
  const heroReveal = useAnimatedStyle(() => ({ opacity: reveal.value }));
  const heroSurfaceReveal = useAnimatedStyle(() => ({
    opacity: surfaceReveal.value,
  }));
  const xp = snapshot?.total_xp ?? 0;
  const names = snapshot?.milestones.map((item) => item.name) ?? MILESTONES;
  const thresholds =
    snapshot?.milestones.map((item) => item.threshold) ?? THRESHOLDS;
  const level = milestoneForXp(xp, thresholds);
  const next = thresholds[level + 1];
  const fraction = next
    ? Math.min(1, (xp - thresholds[level]) / (next - thresholds[level]))
    : 1;
  const pending = Object.values(progress.data?.pending ?? {}).reduce(
    (sum, value) => sum + value,
    0,
  );

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.backSlot}>
          {contentVisible && (
            <Animated.View
              entering={FadeIn.duration(300).reduceMotion(ReduceMotion.System)}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back"
                onPress={() => router.back()}
                style={styles.back}
              >
                <GlassSurface
                  intensity={90}
                  tint="light"
                  style={StyleSheet.absoluteFill}
                />
                <ChevronLeft color={Colors.textMuted} size={24} />
              </Pressable>
            </Animated.View>
          )}
        </View>
        {!snapshot && progress.isLoading ? (
          <ActivityIndicator color={Colors.primary} />
        ) : !snapshot ? (
          <View>
            <Text style={styles.description}>
              Your progress is unavailable right now.
            </Text>
            <Pressable onPress={() => progress.refetch()}>
              <Text style={styles.action}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View
              ref={heroRef}
              collapsable={false}
              onLayout={measureSettledHero}
            >
              <View style={styles.hero}>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    styles.heroSurface,
                    heroSurfaceReveal,
                  ]}
                />
                <Animated.View style={heroReveal}>
                  <Text style={styles.heroLabel}>CURRENT MILESTONE</Text>
                  <Text style={styles.heroTitle}>{names[level]}</Text>
                  <Text style={styles.heroXp}>{xp.toLocaleString()} XP</Text>
                  <View style={styles.track}>
                    <View
                      style={[styles.fill, { width: `${fraction * 100}%` }]}
                    />
                  </View>
                  <Text style={styles.heroDetail}>
                    {next
                      ? `${(next - xp).toLocaleString()} XP to ${names[level + 1]}`
                      : 'You’ve reached the final milestone'}
                  </Text>
                  {pending > 0 && (
                    <Text style={styles.heroDetail}>
                      +{pending} estimated XP awaiting sync
                    </Text>
                  )}
                </Animated.View>
              </View>
            </View>
            {contentVisible && (
              <Animated.View
                entering={FadeIn.duration(300).reduceMotion(
                  ReduceMotion.System,
                )}
              >
                <View style={styles.stats}>
                  <View>
                    <Text style={styles.statValue}>
                      {snapshot.current_streak ?? 0} days
                    </Text>
                    <Text style={styles.statLabel}>CURRENT STREAK</Text>
                  </View>
                  <View>
                    <Text style={styles.statValue}>
                      {streakMultiplier(snapshot.current_streak ?? 0).toFixed(
                        2,
                      )}
                      ×
                    </Text>
                    <Text style={styles.statLabel}>XP MULTIPLIER</Text>
                  </View>
                </View>
                <Text style={styles.section}>Your milestones</Text>
                <Text style={styles.description}>
                  Each step takes a little more, and every entry moves you
                  forward.
                </Text>
                {names.map((name, index) => (
                  <View key={name} style={styles.row}>
                    <View style={styles.stepMarkerColumn}>
                      <View style={styles.stepMarker}>
                        {index > level ? (
                          <LockKeyhole
                            color={Colors.primaryDark}
                            size={scale(16)}
                            accessibilityElementsHidden
                          />
                        ) : (
                          <View style={styles.stepDot} />
                        )}
                      </View>
                      {index < names.length - 1 && (
                        <View style={styles.stepLine} />
                      )}
                    </View>
                    <View style={styles.rowContent}>
                      <Text
                        style={[
                          styles.name,
                          index === level && styles.nameActive,
                        ]}
                      >
                        {name}
                      </Text>
                      <Text style={styles.rowDetail}>
                        {thresholds[index].toLocaleString()} XP
                        {index === level
                          ? ' · You are here'
                          : index > level
                            ? ' · Locked'
                            : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 24, paddingBottom: 90 },
  backSlot: {
    marginBottom: 24,
    alignSelf: 'flex-start',
    width: scale(40),
    height: scale(40),
  },
  back: {
    width: scale(40),
    height: scale(40),
    borderRadius: scale(20),
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: { borderRadius: 22, padding: 24, overflow: 'hidden' },
  heroSurface: { backgroundColor: Colors.primary, borderRadius: 22 },
  heroLabel: {
    color: '#EDE9FE',
    fontSize: 10,
    letterSpacing: 1.5,
    fontFamily: 'Figtree-SemiBold',
  },
  heroTitle: {
    color: Colors.white,
    fontSize: 30,
    fontFamily: 'Fraunces-SemiBold',
    marginTop: 9,
  },
  heroXp: {
    color: Colors.white,
    fontSize: 16,
    fontFamily: 'Figtree-SemiBold',
    marginTop: 9,
  },
  track: {
    height: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.3)',
    marginTop: 24,
    overflow: 'hidden',
  },
  fill: { height: 6, backgroundColor: Colors.white, borderRadius: 6 },
  heroDetail: { color: '#EDE9FE', fontSize: 13, marginTop: 10 },
  stats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 26,
    borderBottomWidth: 1,
    borderColor: Colors.border,
  },
  statValue: { color: Colors.text, fontSize: 34, fontWeight: '600' },
  statLabel: {
    color: Colors.textMuted,
    fontSize: 10,
    letterSpacing: 1,
    marginTop: 5,
  },
  section: {
    color: Colors.text,
    fontSize: 23,
    fontFamily: 'Fraunces-SemiBold',
    marginTop: 30,
  },
  description: {
    color: Colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
    marginBottom: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  rowContent: { flex: 1, paddingBottom: verticalScale(20) },
  stepMarkerColumn: {
    alignItems: 'center',
    width: scale(28),
    marginRight: scale(10),
  },
  stepMarker: {
    width: scale(24),
    height: scale(24),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDot: {
    width: scale(10),
    height: scale(10),
    borderRadius: scale(5),
    backgroundColor: Colors.primary,
  },
  stepLine: {
    flex: 1,
    width: 1,
    backgroundColor: '#DDD6FE',
    marginVertical: verticalScale(4),
  },
  name: { color: Colors.textMuted, fontSize: 16 },
  nameActive: { color: Colors.text, fontWeight: '700' },
  rowDetail: { color: Colors.textSubtle, fontSize: 12, marginTop: 3 },
  action: { color: Colors.primaryDark, fontWeight: '700' },
});
