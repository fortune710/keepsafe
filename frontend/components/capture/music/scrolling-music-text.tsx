import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useReducedMotionPreference } from '@/src/hooks/use-reduced-motion';

/** Centers a single line and scrolls it when it exceeds its available width. */
export function ScrollingMusicText({ text, style, centered = false, active = true }: { text: string; style: TextStyle; centered?: boolean; active?: boolean }) {
  const reducedMotion = useReducedMotionPreference();
  const [windowWidth, setWindowWidth] = useState(0);
  const [textWidth, setTextWidth] = useState(0);
  const offset = useRef(new Animated.Value(0)).current;
  const overflow = Math.max(0, textWidth - windowWidth);

  useEffect(() => {
    offset.setValue(0);
    if (!active || reducedMotion || !windowWidth || !overflow) return;
    const animation = Animated.loop(Animated.sequence([
      Animated.delay(1000),
      Animated.timing(offset, { toValue: -overflow, duration: Math.max(2000, overflow * 45), easing: Easing.linear, useNativeDriver: true, isInteraction: false }),
      Animated.delay(1000),
      Animated.timing(offset, { toValue: 0, duration: Math.max(2000, overflow * 45), easing: Easing.linear, useNativeDriver: true, isInteraction: false }),
    ]));
    animation.start();
    return () => { animation.stop(); offset.setValue(0); };
  }, [active, reducedMotion, offset, overflow, windowWidth]);

  return <View testID="music-text-window" style={styles.window} onLayout={(event) => setWindowWidth(event.nativeEvent.layout.width)}>
    <Text testID="music-text-measurement" numberOfLines={1} style={[style, styles.measure]} onTextLayout={(event) => setTextWidth(Math.ceil(event.nativeEvent.lines[0]?.width ?? 0))} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{text}</Text>
    <Animated.View style={{ width: textWidth || undefined, alignSelf: centered && !overflow ? 'center' : 'flex-start', transform: [{ translateX: offset }] }}>
      <Text numberOfLines={1} style={style}>{text}</Text>
    </Animated.View>
  </View>;
}

const styles = StyleSheet.create({
  window: { width: '100%', overflow: 'hidden', justifyContent: 'center' },
  measure: { position: 'absolute', opacity: 0, width: 10000, textAlign: 'left' },
});
