import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming,
} from 'react-native-reanimated';
import { Button } from '@/components/ui/button';
import { ENTRY_THEMES, pickEntryMilestoneCopy, type EntryMilestone } from '@/lib/entry-milestones/celebration';
import { EntryMilestoneArt } from './art';

const REVEAL_MS = 1180;
const FLOAT_MS = 3400;
const clamp = Extrapolation.CLAMP;

type Props = {
  count: EntryMilestone;
  onContinue: () => void;
  saving: boolean;
  error: boolean;
  photos: readonly string[];
};

export function EntryMilestoneCelebration({ count, onContinue, saving, error, photos }: Props) {
  const focused = useIsFocused();
  const [reduceMotion, setReduceMotion] = useState(true);
  const [motionReady, setMotionReady] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [description] = useState(() => pickEntryMilestoneCopy(count));
  const played = useRef(false);
  const progress = useSharedValue(0);
  const phase = useSharedValue(0);
  const { width, height } = useWindowDimensions();
  const theme = ENTRY_THEMES[count];
  const textWidth = width - 48;
  const countSize = count === 1000 ? Math.min(130, textWidth * 0.37)
    : count >= 100 ? Math.min(149, textWidth * 0.42)
    : Math.min(162, textWidth * 0.48);
  const artSize = Math.min(248, textWidth * 0.77, height * 0.34);
  const number = count.toLocaleString();
  const label = count === 1 ? 'entry saved' : 'entries saved';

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
    });
    return () => { active = false; appState.remove(); preference.remove(); };
  }, []);

  useEffect(() => {
    if (!motionReady) return;
    if (reduceMotion || !focused || !foreground) {
      if (reduceMotion || played.current) {
        played.current = true;
        progress.value = REVEAL_MS;
      }
      phase.value = 0;
      return;
    }

    const delay = played.current ? 0 : REVEAL_MS;
    if (!played.current) {
      played.current = true;
      progress.value = withTiming(REVEAL_MS, { duration: REVEAL_MS, easing: Easing.linear });
    }
    phase.value = withDelay(delay, withRepeat(withTiming(1, { duration: FLOAT_MS, easing: Easing.linear }), -1));
    return () => {
      cancelAnimation(progress);
      cancelAnimation(phase);
    };
  }, [focused, foreground, reduceMotion, progress, phase, motionReady]);

  const numberMotion = useAnimatedStyle(() => {
    const t = interpolate(progress.value, [0, 490], [0, 1], clamp);
    const offset = (1 - t) ** 3;
    return {
      opacity: 1 - 0.45 * offset,
      transform: [{ translateY: 16 * offset }, { scale: 1 - 0.09 * offset }],
    };
  });
  const captionMotion = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [610, 970], [0, 1], clamp),
    transform: [{ translateY: interpolate(progress.value, [610, 970], [7, 0], clamp) }],
  }));

  return (
    <View style={[styles.screen, { backgroundColor: theme.ground }]}>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <LinearGradient colors={[theme.ground, theme.light, theme.ground]} locations={[0, 0.41, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} bounces={false}>
          <View accessible accessibilityRole="header" accessibilityLabel={`${number} ${label}`} style={styles.heading}>
            <Animated.Text maxFontSizeMultiplier={1} style={[
              styles.number, { color: theme.ink, fontSize: countSize, lineHeight: countSize * 1.1, letterSpacing: -countSize * 0.036 }, numberMotion,
            ]}>{number}</Animated.Text>
            <Text style={[styles.label, { color: theme.ink }]}>{label}</Text>
          </View>
          <View style={styles.art}>
            <EntryMilestoneArt size={artSize} theme={theme} progress={progress} phase={phase} photos={photos} />
          </View>
          <Animated.Text style={[styles.description, { color: theme.ink }, captionMotion]}>{description}</Animated.Text>
        </ScrollView>
        <View style={styles.footer}>
          {error && <Text accessibilityRole="alert" style={[styles.error, { color: theme.ink }]}>Couldn’t save your progress. Try again.</Text>}
          <Button accessibilityRole="button" accessibilityLabel="Continue" disabled={saving} onPress={onContinue} style={{ backgroundColor: theme.action }}>
            <Text style={[styles.buttonLabel, { color: theme.onAction }]}>Continue</Text>
          </Button>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 20 },
  heading: { width: '100%', alignItems: 'center' },
  number: { fontFamily: 'Fraunces-SemiBold', fontVariant: ['lining-nums'], includeFontPadding: false, textAlign: 'center' },
  label: { fontSize: 19, fontFamily: 'Figtree-SemiBold', textAlign: 'center' },
  art: { marginTop: 12, marginBottom: 4 },
  description: { maxWidth: 265, fontSize: 16, lineHeight: 23, fontFamily: 'Figtree-Regular', textAlign: 'center' },
  footer: { alignSelf: 'center', width: '100%', maxWidth: 460, paddingHorizontal: 24, paddingBottom: 8 },
  buttonLabel: { fontFamily: 'Figtree-SemiBold', fontSize: 17, textAlign: 'center' },
  error: { marginBottom: 8, textAlign: 'center', fontFamily: 'Figtree-Regular', fontSize: 14 },
});
