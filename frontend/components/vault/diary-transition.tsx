import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { ImageBackground } from 'expo-image';
import Animated, { cancelAnimation, Easing, Extrapolation, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { DiaryCoverVisual } from './diary-cover-card';

export type DiaryRect = { x: number; y: number; width: number; height: number };
type Session = { diaryId: string; color: string; diaryStyle?: string; source: DiaryRect };
type Measure = () => Promise<DiaryRect | null>;
type Phase = 'waiting' | 'opening' | 'open' | 'closing';
type DiaryTransition = {
  session: Session | null;
  phase: Phase | null;
  registerCover: (id: string, measure: Measure) => () => void;
  begin: (session: Session) => boolean;
  contentReady: (id: string) => void;
  close: (id: string, complete: () => void) => boolean;
  cancel: () => void;
};
const Context = createContext<DiaryTransition | null>(null);
/** Coordinates the selected diary's visual across its stack screens. */
export const useDiaryTransition = () => useContext(Context);

export function DiaryTransitionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const generation = useRef(0);
  const phaseRef = useRef<Phase | null>(null);
  const covers = useRef(new Map<string, Measure>());
  const root = useRef<View>(null);
  const origin = useRef({ x: 0, y: 0 });
  const [rect, setRect] = useState<DiaryRect | null>(null);
  const progress = useSharedValue(0);
  const overlayOpacity = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const setCurrentPhase = useCallback((next: Phase | null) => { phaseRef.current = next; setPhase(next); }, []);
  const registerCover = useCallback((id: string, measure: Measure) => {
    covers.current.set(id, measure);
    return () => { if (covers.current.get(id) === measure) covers.current.delete(id); };
  }, []);
  const begin = useCallback((next: Session) => {
    if (phaseRef.current) return false;
    generation.current += 1;
    sessionRef.current = next;
    setSession(next);
    setRect(next.source);
    progress.value = 0;
    overlayOpacity.value = 1;
    setCurrentPhase('waiting');
    return true;
  }, [overlayOpacity, progress, setCurrentPhase]);
  const finishOpening = useCallback((openingGeneration: number) => { if (generation.current === openingGeneration && phaseRef.current === 'opening') setCurrentPhase('open'); }, [setCurrentPhase]);
  const contentReady = useCallback((id: string) => {
    if (sessionRef.current?.diaryId !== id || phaseRef.current !== 'waiting') return;
    setCurrentPhase('opening');
    const openingGeneration = generation.current;
    progress.value = withTiming(1, { duration: reduceMotion ? 120 : 650, easing: Easing.inOut(Easing.cubic) }, finished => {
      if (finished) runOnJS(finishOpening)(openingGeneration);
    });
  }, [finishOpening, progress, reduceMotion, setCurrentPhase]);
  const close = useCallback((id: string, complete: () => void) => {
    if (sessionRef.current?.diaryId !== id) return false;
    if (phaseRef.current === 'closing') return true;
    setCurrentPhase('closing');
    cancelAnimation(progress);
    const closingGeneration = generation.current;
    void (async () => {
      const measure = covers.current.get(id);
      const target = measure ? await new Promise<DiaryRect | null>(resolve => {
        const timeout = setTimeout(() => resolve(null), 250);
        Promise.resolve().then(measure).catch(() => null).then(value => { clearTimeout(timeout); resolve(value); });
      }) : null;
      if (generation.current !== closingGeneration || sessionRef.current?.diaryId !== id) return;
      const valid = target && target.width > 0 && target.height > 0 && target.x + target.width > 0 && target.y + target.height > 0 && target.x < width && target.y < height;
      if (valid) setRect(target);
      const finish = () => {
        if (generation.current !== closingGeneration) return;
        sessionRef.current = null; setSession(null); setCurrentPhase(null);
      };
      // Pop first while the full-page overlay masks the route change, then
      // close over the actual grid so the book settles into its own tile.
      complete();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (generation.current !== closingGeneration) return;
          if (!valid || reduceMotion) {
            overlayOpacity.value = withTiming(0, { duration: 120 }, finished => { if (finished) runOnJS(finish)(); });
            return;
          }
          progress.value = withTiming(0, { duration: 550, easing: Easing.inOut(Easing.cubic) }, finished => { if (finished) runOnJS(finish)(); });
        });
      });
    })();
    return true;
  }, [height, overlayOpacity, progress, reduceMotion, setCurrentPhase, width]);
  const cancel = useCallback(() => {
    generation.current += 1;
    cancelAnimation(progress);
    cancelAnimation(overlayOpacity);
    sessionRef.current = null;
    setSession(null);
    setCurrentPhase(null);
  }, [overlayOpacity, progress, setCurrentPhase]);
  const value = useMemo(() => ({ session, phase, registerCover, begin, contentReady, close, cancel }), [session, phase, registerCover, begin, contentReady, close, cancel]);
  const originX = origin.current.x;
  const originY = origin.current.y;
  const book = useAnimatedStyle(() => {
    if (!rect) return {};
    const p = progress.value;
    const t = interpolate(p, [0, 0.3, 1], [0, 1, 1], Extrapolation.CLAMP);
    const zoom = interpolate(p, [0, 0.55, 1], [0, 0, 1], Extrapolation.CLAMP);
    return {
      opacity: overlayOpacity.value * (reduceMotion && phase !== 'closing' ? interpolate(p, [0, 1], [1, 0]) : 1),
      transform: [
        { translateX: (width / 2 - rect.x - rect.width / 2) * t },
        { translateY: (height / 2 - rect.y - rect.height / 2) * t },
        { scaleX: 1 + (width / rect.width - 1) * zoom },
        { scaleY: 1 + (height / rect.height - 1) * zoom },
      ],
    };
  });
  // Resize the page itself instead of stretching an image cropped to the
  // cover's aspect ratio. At the end it has the same bounds and crop as EntryPage.
  const page = useAnimatedStyle(() => {
    if (!rect) return {};
    const p = progress.value;
    const t = interpolate(p, [0, 0.3, 1], [0, 1, 1], Extrapolation.CLAMP);
    const zoom = interpolate(p, [0, 0.55, 1], [0, 0, 1], Extrapolation.CLAMP);
    const pageWidth = rect.width + (width - rect.width) * zoom;
    const pageHeight = rect.height + (height - rect.height) * zoom;
    const centerX = rect.x + rect.width / 2 + (width / 2 - rect.x - rect.width / 2) * t;
    const centerY = rect.y + rect.height / 2 + (height / 2 - rect.y - rect.height / 2) * t;
    return {
      left: centerX - pageWidth / 2 - originX,
      top: centerY - pageHeight / 2 - originY,
      width: pageWidth,
      height: pageHeight,
      opacity: overlayOpacity.value * (reduceMotion && phase !== 'closing' ? interpolate(p, [0, 1], [1, 0]) : 1),
    };
  });
  const cover = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0.43, 0.62], [1, 0], Extrapolation.CLAMP),
    transform: [{ perspective: 800 }, { translateX: -(rect?.width ?? 0) / 2 }, { rotateY: `${interpolate(progress.value, [0.28, 0.58], [0, -110], Extrapolation.CLAMP)}deg` }, { translateX: (rect?.width ?? 0) / 2 }],
  }));
  const overlay = session && rect && phase !== 'open';
  useEffect(() => () => { generation.current += 1; sessionRef.current = null; }, []);
  return <Context.Provider value={value}>
    <View ref={root} collapsable={false} style={styles.root} onLayout={() => root.current?.measureInWindow((x, y) => { origin.current = { x, y }; })}>
      <View style={styles.root} pointerEvents={phase === 'opening' || phase === 'closing' ? 'none' : 'auto'} accessibilityElementsHidden={phase === 'opening' || phase === 'closing'} importantForAccessibility={phase === 'opening' || phase === 'closing' ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {overlay && <>
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.page, page]}>
          <ImageBackground source={require('@/assets/templates/diary-page-template-1.jpeg')} style={StyleSheet.absoluteFill} contentFit="cover" />
        </Animated.View>
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.book, { left: rect.x - origin.current.x, top: rect.y - origin.current.y, width: rect.width, height: rect.height }, book]}>
          <Animated.View style={[StyleSheet.absoluteFill, cover]}><DiaryCoverVisual color={session.color} diaryStyle={session.diaryStyle} style={styles.cover} /></Animated.View>
        </Animated.View>
      </>}
    </View>
  </Context.Provider>;
}
const styles = StyleSheet.create({ root: { flex: 1 }, page: { position: 'absolute', zIndex: 999, backgroundColor: '#fff' }, book: { position: 'absolute', zIndex: 1000 }, cover: { width: '100%', height: '100%', aspectRatio: undefined } });
