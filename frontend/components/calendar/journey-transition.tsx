import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Colors } from '@/lib/constants';

type Rect = { x: number; y: number; width: number; height: number };
type Journey = { label: string; count: string; detail: string };
type ContextValue = {
  measure: (view: View, callback: (rect: Rect | null) => void) => void;
  begin: (rect: Rect, journey: Journey, navigate: () => void) => void;
  arrive: (rect: Rect) => void;
  close: (navigate: () => void, target?: Rect | null) => boolean;
  active: boolean;
  closing: boolean;
  reveal: SharedValue<number>;
  surfaceReveal: SharedValue<number>;
};
const Context = createContext<ContextValue | null>(null);

/** Coordinates the journey card across the calendar stack. */
export const useJourneyTransition = () => useContext(Context);

export function JourneyTransitionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [journey, setJourney] = useState<Journey | null>(null);
  const [closing, setClosing] = useState(false);
  const activeRef = useRef(false);
  const session = useRef<{
    source: Rect;
    target: Rect | null;
    journey: Journey;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<View>(null);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const opacity = useSharedValue(1);
  const reveal = useSharedValue(1);
  const surfaceReveal = useSharedValue(1);
  const movement = useSharedValue(0);
  const countWidth = useSharedValue(0);
  const arrived = useRef(false);
  const reducedMotion = useReducedMotion();
  const measure = useCallback(
    (view: View, callback: (rect: Rect | null) => void) => {
      if (!root.current) {
        callback(null);
        return;
      }
      view.measureLayout(
        root.current,
        (x, y, width, height) => callback({ x, y, width, height }),
        () => callback(null),
      );
    },
    [],
  );
  const finish = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    activeRef.current = false;
    setJourney(null);
    setClosing(false);
    reveal.value = 1;
    surfaceReveal.value = 1;
  }, [reveal, surfaceReveal]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const begin = useCallback(
    (rect: Rect, value: Journey, navigate: () => void) => {
      if (activeRef.current) return;
      if (reducedMotion || rect.width <= 0 || rect.height <= 0) {
        navigate();
        return;
      }
      activeRef.current = true;
      setClosing(false);
      session.current = { source: rect, target: null, journey: value };
      arrived.current = false;
      movement.value = 0;
      x.value = rect.x;
      y.value = rect.y;
      width.value = rect.width;
      height.value = rect.height;
      opacity.value = 1;
      reveal.value = 0;
      surfaceReveal.value = 0;
      setJourney(value);
      timer.current = setTimeout(finish, 2000);
      navigate();
    },
    [
      finish,
      height,
      movement,
      opacity,
      reducedMotion,
      reveal,
      surfaceReveal,
      width,
      x,
      y,
    ],
  );
  const arrive = useCallback(
    (rect: Rect) => {
      if (
        !activeRef.current ||
        arrived.current ||
        rect.width <= 0 ||
        rect.height <= 0
      )
        return;
      arrived.current = true;
      if (session.current) session.current.target = rect;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(finish, 1500);
      const moveDuration = 180;
      const easing = Easing.inOut(Easing.cubic);
      const expand = { duration: 300, easing };
      y.value = withTiming(rect.y, {
        duration: moveDuration,
        easing,
      });
      x.value = withDelay(moveDuration, withTiming(rect.x, expand));
      width.value = withDelay(moveDuration, withTiming(rect.width, expand));
      movement.value = withDelay(moveDuration, withTiming(1, expand));
      height.value = withDelay(
        moveDuration,
        withTiming(rect.height, expand, (finished) => {
          if (!finished) return;
          surfaceReveal.value = 1;
          reveal.value = withTiming(1, { duration: 180 });
          opacity.value = withTiming(0, { duration: 180 }, (done) => {
            if (done) runOnJS(finish)();
          });
        }),
      );
    },
    [finish, height, movement, opacity, reveal, surfaceReveal, width, x, y],
  );
  const close = useCallback(
    (navigate: () => void, measuredTarget?: Rect | null) => {
      const current = session.current;
      if (!current?.target || reducedMotion || measuredTarget === null)
        return false;
      if (activeRef.current) return true;
      const target = measuredTarget ?? current.target;
      if (target.y < 0 || target.width <= 0 || target.height <= 0) return false;
      activeRef.current = true;
      setClosing(true);
      const { source } = current;
      x.value = target.x;
      y.value = target.y;
      width.value = target.width;
      height.value = target.height;
      movement.value = 1;
      opacity.value = 0;
      setJourney(current.journey);
      session.current = null;
      timer.current = setTimeout(finish, 2000);
      const startClosing = () => {
        navigate();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const easing = Easing.inOut(Easing.cubic);
            const shrink = { duration: 300, easing };
            x.value = withTiming(source.x, shrink);
            width.value = withTiming(source.width, shrink);
            height.value = withTiming(source.height, shrink);
            movement.value = withTiming(0, shrink);
            y.value = withDelay(
              300,
              withTiming(source.y, { duration: 180, easing }, (done) => {
                if (done) runOnJS(finish)();
              }),
            );
          }),
        );
      };
      requestAnimationFrame(() => {
        opacity.value = withTiming(1, { duration: 120 }, (visible) => {
          if (visible) runOnJS(startClosing)();
        });
      });
      return true;
    },
    [finish, height, movement, opacity, reducedMotion, reveal, width, x, y],
  );
  const animated = useAnimatedStyle(() => ({
    left: x.value,
    top: y.value,
    width: width.value,
    height: height.value,
    opacity: opacity.value,
  }));
  const sourceLabel = useAnimatedStyle(() => ({ opacity: 1 - movement.value }));
  const targetLabel = useAnimatedStyle(() => ({ opacity: movement.value }));
  const title = useAnimatedStyle(() => ({
    left: interpolate(movement.value, [0, 1], [15, 24]),
    top: interpolate(movement.value, [0, 1], [30, 43]),
    fontSize: interpolate(movement.value, [0, 1], [19, 30]),
  }));
  const count = useAnimatedStyle(() => ({
    left: interpolate(
      movement.value,
      [0, 1],
      [Math.max(15, width.value - 15 - countWidth.value), 24],
    ),
    top: interpolate(movement.value, [0, 1], [15, 87]),
    fontSize: interpolate(movement.value, [0, 1], [20, 16]),
  }));
  return (
    <Context.Provider
      value={{
        measure,
        begin,
        arrive,
        close,
        active: !!journey,
        closing,
        reveal,
        surfaceReveal,
      }}
    >
      <View ref={root} collapsable={false} style={styles.root}>
        {children}
        {journey && (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.card, animated]}
          >
            <Animated.Text
              style={[styles.label, styles.sourceLabel, sourceLabel]}
            >
              YOUR JOURNEY
            </Animated.Text>
            <Animated.Text
              style={[styles.label, styles.targetLabel, targetLabel]}
            >
              CURRENT MILESTONE
            </Animated.Text>
            <Animated.Text numberOfLines={1} style={[styles.title, title]}>
              {journey.label}
            </Animated.Text>
            <Animated.Text
              onLayout={(event) => {
                if (movement.value === 0)
                  countWidth.value = event.nativeEvent.layout.width;
              }}
              style={[styles.count, count]}
            >
              {journey.count}
            </Animated.Text>
            <Animated.Text style={[styles.detail, sourceLabel]}>
              {journey.detail}
            </Animated.Text>
          </Animated.View>
        )}
      </View>
    </Context.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  card: {
    position: 'absolute',
    zIndex: 1000,
    backgroundColor: Colors.primary,
    borderRadius: 22,
    overflow: 'hidden',
  },
  label: {
    position: 'absolute',
    color: Colors.white,
    fontSize: 10,
    letterSpacing: 1.4,
    fontFamily: 'Figtree-SemiBold',
  },
  sourceLabel: { top: 15, left: 15 },
  targetLabel: { top: 24, left: 24 },
  title: {
    position: 'absolute',
    color: Colors.white,
    fontFamily: 'Fraunces-SemiBold',
  },
  count: {
    position: 'absolute',
    color: Colors.white,
    fontFamily: 'Figtree-SemiBold',
  },
  detail: {
    position: 'absolute',
    right: 15,
    top: 42,
    color: Colors.white,
    fontSize: 11,
  },
});
