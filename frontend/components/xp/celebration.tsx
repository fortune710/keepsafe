import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue,
  withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Button } from '@/components/ui/button';
import { diaryForMilestone, pickMilestoneCopy } from '@/lib/xp/celebration';
import { CelebrationArt } from './celebration-art';

const COVER_LANDS = 2190;
const REVEAL_DURATION = 2520;
const FLOAT_PERIOD = 3200;
const MILESTONE_INTRO = 'You earned a new diary milestone';
const clamp = Extrapolation.CLAMP;

type CelebrationProps = {
  userId: string;
  name: string;
  previousName: string;
  level: number;
  previousLevel: number;
  totalXp: number;
  passed: string[];
  onContinue: () => void;
};

/** Full-screen sequence for a confirmed milestone, with a stationary reduced-motion version. */
export function XpCelebration({ userId, name, previousName, level, previousLevel, totalXp, passed, onContinue }: CelebrationProps) {
  const focused = useIsFocused();
  const [reduceMotion, setReduceMotion] = useState(true);
  const [motionReady, setMotionReady] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [settled, setSettled] = useState(false);
  const [landed, setLanded] = useState(false);
  const hapticPlayed = useRef(false);
  const [description] = useState(() => pickMilestoneCopy(level));
  const progress = useSharedValue(0);
  const floatPhase = useSharedValue(0);
  const { width, height } = useWindowDimensions();
  const size = Math.min(width - 26, Math.max(180, height * 0.42), 340);
  const radius = Math.hypot(width / 2, height * 0.64) + 16;
  const previous = diaryForMilestone(userId, previousLevel);
  const next = diaryForMilestone(userId, level);
  const { palette } = next;

  useEffect(() => {
    let active = true;
    let changed = false;
    void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (!active || changed) return;
      setReduceMotion(enabled);
      setMotionReady(true);
    }).catch(() => { if (active) setMotionReady(true); });
    const appState = AppState.addEventListener('change', state => setForeground(state === 'active'));
    const preference = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      changed = true;
      setMotionReady(true);
      setReduceMotion(enabled);
      if (enabled) {
        setSettled(true);
        setLanded(true);
      }
    });
    return () => { active = false; appState.remove(); preference.remove(); };
  }, []);

  useEffect(() => {
    if (!motionReady || !reduceMotion || !focused || !foreground || hapticPlayed.current) return;
    hapticPlayed.current = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }, [motionReady, reduceMotion, focused, foreground]);

  useEffect(() => {
    if (!motionReady) return;
    if (reduceMotion || settled) {
      progress.value = REVEAL_DURATION;
      return;
    }
    const finish = () => setSettled(true);
    const land = () => {
      setLanded(true);
      if (AppState.currentState === 'active' && !hapticPlayed.current) {
        hapticPlayed.current = true;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    };
    progress.value = withSequence(
      withTiming(COVER_LANDS, { duration: COVER_LANDS, easing: Easing.linear }, finished => {
        if (finished) scheduleOnRN(land);
      }),
      withTiming(REVEAL_DURATION, { duration: REVEAL_DURATION - COVER_LANDS, easing: Easing.linear }, finished => {
        if (finished) scheduleOnRN(finish);
      }),
    );
    return () => cancelAnimation(progress);
  }, [progress, reduceMotion, settled, motionReady]);

  useEffect(() => {
    if (!motionReady || reduceMotion || !settled || !focused || !foreground) {
      floatPhase.value = 0;
      return;
    }
    floatPhase.value = withRepeat(withTiming(1, { duration: FLOAT_PERIOD, easing: Easing.linear }), -1);
    return () => cancelAnimation(floatPhase);
  }, [focused, foreground, reduceMotion, settled, floatPhase, motionReady]);

  const wipe = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [1590, 1700], [0, 1], clamp),
    transform: [{ scale: interpolate(progress.value, [1590, 1750, 2010, 2220], [0.001, 0.26, 0.88, 1], clamp) }],
  }));
  const finalBackground = useAnimatedStyle(() => ({ opacity: interpolate(progress.value, [2060, 2240], [0, 1], clamp) }));
  const previousTitle = useAnimatedStyle(() => ({ opacity: interpolate(progress.value, [80, 300, 1170, 1460], [0, 1, 1, 0], clamp) }));
  const finalTitle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [2050, 2300], [0, 1], clamp),
    transform: [{ translateY: interpolate(progress.value, [2050, 2350, 2500], [18, -2, 0], clamp) }],
  }));
  const actions = useAnimatedStyle(() => ({ opacity: interpolate(progress.value, [2180, 2450], [0, 1], clamp) }));

  return (
    <View style={styles.screen}>
      <StatusBar style={(!landed && !reduceMotion) || palette.dark ? 'light' : 'dark'} />
      <Animated.View pointerEvents="none" style={[styles.wipe, { width: radius * 2, height: radius * 2, borderRadius: radius, left: width / 2 - radius, top: height * 0.36 - radius, backgroundColor: palette.paper }, wipe]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, finalBackground]}>
        <LinearGradient colors={[palette.paper, palette.glow, palette.paper]} locations={[0, 0.43, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} bounces={false}>
          <CelebrationArt progress={progress} floatPhase={floatPhase} size={size} previous={previous} next={next} />
          <View style={styles.copyStage}>
            <Animated.Text accessibilityElementsHidden importantForAccessibility="no" style={[styles.previous, previousTitle]}>{previousName}</Animated.Text>
            <Animated.View style={[styles.copy, finalTitle]}>
              <View accessible accessibilityRole="header" accessibilityLabel={`${MILESTONE_INTRO}. ${name}.`}>
                <Text style={[styles.milestoneIntro, { color: palette.ink }]}>{MILESTONE_INTRO}</Text>
                <Text style={[styles.title, { color: palette.ink }]}>{name}</Text>
              </View>
              <Text style={[styles.description, { color: palette.ink }]}>{description}</Text>
              <Text style={[styles.reward, { color: palette.button }]}>{totalXp.toLocaleString()} XP</Text>
              {passed.length > 0 && <Text style={[styles.passed, { color: palette.ink }]}>Also reached {passed.join(', ')}</Text>}
            </Animated.View>
          </View>
        </ScrollView>
        <Animated.View style={[styles.footer, actions]}>
          <Button accessibilityRole="button" onPress={onContinue} style={{ minHeight: 56, backgroundColor: palette.button }}>
            <Text style={[styles.buttonLabel, { color: palette.onButton }]}>Continue</Text>
          </Button>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden', backgroundColor: '#281741' },
  safe: { flex: 1 },
  wipe: { position: 'absolute' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 18 },
  copyStage: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  copy: { alignItems: 'center', width: '100%', maxWidth: 420 },
  previous: { position: 'absolute', fontSize: 34, fontFamily: 'Fraunces-SemiBold', color: '#ffebdd', textAlign: 'center', paddingHorizontal: 12 },
  milestoneIntro: { fontSize: 16, fontFamily: 'Figtree-SemiBold', textAlign: 'center', marginBottom: 4 },
  title: { fontSize: 52, fontFamily: 'Fraunces-SemiBold', letterSpacing: -1.7, textAlign: 'center' },
  description: { fontSize: 16, lineHeight: 23, fontFamily: 'Figtree-Regular', textAlign: 'center', marginTop: 9, maxWidth: 275 },
  reward: { fontSize: 36, fontFamily: 'Outfit-Bold', letterSpacing: -1.1, textAlign: 'center', marginTop: 12 },
  passed: { fontSize: 13, lineHeight: 18, fontFamily: 'Figtree-Regular', textAlign: 'center', marginTop: 8 },
  footer: { alignSelf: 'center', width: '100%', maxWidth: 460, paddingHorizontal: 24, paddingBottom: 7 },
  buttonLabel: { fontFamily: 'Figtree-SemiBold', fontSize: 17, textAlign: 'center' },
});
