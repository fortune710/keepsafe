import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

export type PreviewRect = { x: number; y: number; width: number; height: number };

type PreviewLayer = {
  setPreview: (preview: React.ReactNode) => void;
  setSource: (rect: PreviewRect) => void;
  chromeOpacity: SharedValue<number>;
  progress: SharedValue<number>;
  scaleX: SharedValue<number>;
  transitioning: boolean;
  prepare: () => Promise<boolean>;
  animateTo: (rect: PreviewRect, onComplete: () => void) => boolean;
  settleAt: (rect: PreviewRect, onComplete: () => void) => boolean;
  animateBack: (onComplete: () => void) => boolean;
  hide: (immediate?: boolean) => void;
  reset: () => void;
};

const PreviewLayerContext = createContext<PreviewLayer | null>(null);

/** Access the persistent capture preview hosted above the capture navigator. */
export function useSharedPreviewLayer() {
  return useContext(PreviewLayerContext);
}

/** Keeps the native preview mounted while capture routes are added and removed. */
export function SharedPreviewProvider({ children }: { children: React.ReactNode }) {
  const [preview, setPreview] = useState<React.ReactNode>(null);
  const [source, setSource] = useState<PreviewRect | null>(null);
  const sourceRef = useRef<PreviewRect | null>(null);
  const [visible, setVisible] = useState(true);
  const [interactive, setInteractive] = useState(true);
  const [transitioning, setTransitioning] = useState(false);
  const root = useRef<View>(null);
  const prepared = useRef(false);
  const transitionGeneration = useRef(0);
  const lastTarget = useRef<PreviewRect | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const progress = useSharedValue(0);
  const chromeOpacity = useSharedValue(1);
  const previewOpacity = useSharedValue(1);
  const targetX = useSharedValue(0);
  const targetY = useSharedValue(0);
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);

  const updateSource = useCallback((rect: PreviewRect) => {
    sourceRef.current = rect;
    setSource(rect);
  }, []);

  const reset = useCallback(() => {
    transitionGeneration.current += 1;
    prepared.current = false;
    lastTarget.current = null;
    cancelAnimation(targetX); cancelAnimation(targetY); cancelAnimation(scaleX); cancelAnimation(scaleY);
    cancelAnimation(progress); cancelAnimation(previewOpacity);
    progress.value = 0;
    previewOpacity.value = 1;
    chromeOpacity.value = withTiming(1, { duration: 120 });
    setVisible(true); setInteractive(true); setTransitioning(false);
  }, [progress, previewOpacity, chromeOpacity, targetX, targetY, scaleX, scaleY]);

  const prepare = useCallback(() => {
    const generation = ++transitionGeneration.current;
    setTransitioning(true);
    setInteractive(false);
    return new Promise<boolean>((resolve) => {
      chromeOpacity.value = withTiming(0, { duration: 60 }, (finished) => {
        runOnJS(resolve)(Boolean(finished));
      });
    }).then((finished) => {
      if (generation !== transitionGeneration.current) return false;
      if (!finished) { reset(); return false; }
      prepared.current = true;
      return true;
    });
  }, [chromeOpacity, reset]);

  const animateTo = useCallback((target: PreviewRect, onComplete: () => void) => {
    const source = sourceRef.current;
    if (!source || !source.width || !source.height || !target.width || !target.height) return false;
    const generation = ++transitionGeneration.current;
    const complete = () => { if (generation === transitionGeneration.current) onComplete(); };
    lastTarget.current = target;
    targetX.value = target.x + target.width / 2 - source.x - source.width / 2;
    targetY.value = target.y + target.height / 2 - source.y - source.height / 2;
    scaleX.value = target.width / source.width;
    scaleY.value = target.height / source.height;
    setVisible(true);
    previewOpacity.value = 1;
    setInteractive(false);
    setTransitioning(true);
    const delay = prepared.current ? 0 : 60;
    prepared.current = false;
    chromeOpacity.value = withTiming(0, { duration: delay });
    progress.value = withDelay(delay, withTiming(1, { duration: 350 }, (finished) => {
      if (finished) runOnJS(complete)();
    }));
    return true;
  }, [progress, targetX, targetY, scaleX, scaleY, previewOpacity, chromeOpacity]);

  const animateBack = useCallback((onComplete: () => void) => {
    if (!sourceRef.current) return false;
    const generation = ++transitionGeneration.current;
    const complete = () => { if (generation === transitionGeneration.current) onComplete(); };
    setVisible(true);
    previewOpacity.value = 1;
    setInteractive(false);
    progress.value = withTiming(0, { duration: 350 }, (finished) => {
      if (finished) runOnJS(complete)();
    });
    return true;
  }, [progress, previewOpacity]);
  const settleAt = useCallback((target: PreviewRect, onComplete: () => void) => {
    const source = sourceRef.current;
    if (!source || !source.width || !source.height || !target.width || !target.height) return false;
    const generation = transitionGeneration.current;
    const complete = () => { if (generation === transitionGeneration.current) onComplete(); };
    const previous = lastTarget.current;
    lastTarget.current = target;
    if (previous && Math.abs(previous.x - target.x) < 1 && Math.abs(previous.y - target.y) < 1 && Math.abs(previous.width - target.width) < 1 && Math.abs(previous.height - target.height) < 1) {
      onComplete();
      return true;
    }
    const config = { duration: 180, easing: Easing.out(Easing.cubic) };
    targetX.value = withTiming(target.x + target.width / 2 - source.x - source.width / 2, config);
    scaleX.value = withTiming(target.width / source.width, config);
    scaleY.value = withTiming(target.height / source.height, config);
    targetY.value = withTiming(target.y + target.height / 2 - source.y - source.height / 2, config, (finished) => {
      if (finished) runOnJS(complete)();
    });
    return true;
  }, [targetX, targetY, scaleX, scaleY]);
  const hide = useCallback((immediate = false) => {
    const generation = transitionGeneration.current;
    const finishHide = () => { if (generation === transitionGeneration.current) setVisible(false); };
    setInteractive(false);
    if (immediate) { previewOpacity.value = 0; setVisible(false); return; }
    previewOpacity.value = withTiming(0, { duration: 100 }, (finished) => {
      if (finished) runOnJS(finishHide)();
    });
  }, [previewOpacity]);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: previewOpacity.value,
    transform: [
      { translateX: targetX.value * progress.value },
      { translateY: targetY.value * progress.value },
      { scaleX: 1 + (scaleX.value - 1) * progress.value },
      { scaleY: 1 + (scaleY.value - 1) * progress.value },
    ],
  }));
  const value = useMemo(() => ({ setPreview, setSource: updateSource, prepare, animateTo, settleAt, animateBack, hide, reset, chromeOpacity, progress, scaleX, transitioning }), [updateSource, prepare, animateTo, settleAt, animateBack, hide, reset, chromeOpacity, progress, scaleX, transitioning]);

  return <PreviewLayerContext.Provider value={value}>
    <View ref={root} collapsable={false} style={styles.container} onLayout={() => root.current?.measureInWindow((x, y) => setOrigin({ x, y }))}>
      {children}
      {source && <Animated.View testID="shared-capture-preview" pointerEvents={visible && interactive ? 'box-none' : 'none'} accessibilityElementsHidden={!interactive} importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'} style={[styles.preview, { left: source.x - origin.x, top: source.y - origin.y, width: source.width, height: source.height }, animatedStyle]}>{preview}</Animated.View>}
    </View>
  </PreviewLayerContext.Provider>;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  preview: { position: 'absolute', zIndex: 100 },
});
