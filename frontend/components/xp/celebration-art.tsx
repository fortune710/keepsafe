import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import type { MilestoneDiary } from '@/lib/xp/celebration';
import { DiaryCover, DiaryEdges, DiaryHardware, ENTRY_PHOTOS } from './celebration-diary';

const clamp = Extrapolation.CLAMP;
const PRINTS = [
  { left: 0.23, top: 0.09, x: -126, y: -44, rotate: -9, at: 560 },
  { left: 0.47, top: 0.52, x: 145, y: -66, rotate: 10, at: 720 },
  { left: -0.63, top: 0.5, x: -80, y: 122, rotate: -11, at: 870 },
];

function Print({ index, progress, size }: { index: number; progress?: SharedValue<number>; size: number }) {
  const { left, top, x, y, rotate, at } = PRINTS[index];
  const motion = useAnimatedStyle(() => {
    if (!progress) return { opacity: 1, transform: [{ rotate: `${rotate}deg` }] };
    const t = progress.value;
    return {
      opacity: interpolate(t, [at, at + 80, 1180, 1360], [0, 1, 1, 0], clamp),
      transform: [
        { translateX: interpolate(t, [at, at + 210, at + 300], [x, -x * 0.05, 0], clamp) },
        { translateY: interpolate(t, [at, at + 210, at + 300], [y, -y * 0.04, 0], clamp) },
        { rotate: `${interpolate(t, [at, at + 300], [rotate * 3, rotate], clamp)}deg` },
        { scale: interpolate(t, [at, at + 220, at + 300], [1.45, 1.08, 1], clamp) },
      ],
    };
  });
  return (
    <Animated.View style={[styles.print, {
      width: size, height: size * 1.12,
      left: progress ? `${left * 100}%` : ['13%', '49%', '20%'][index] as `${number}%`,
      top: progress ? `${top * 100}%` : ['10%', '39%', '61%'][index] as `${number}%`,
    }, motion]}>
      <Image source={ENTRY_PHOTOS[index]} contentFit="cover" style={styles.image} />
    </Animated.View>
  );
}

type ArtProps = { progress: SharedValue<number>; floatPhase: SharedValue<number>; size: number; previous: MilestoneDiary; next: MilestoneDiary };

/** Opens the previous diary, drops in prints, and transfers the pages to the new binding. */
export function CelebrationArt({ progress, floatPhase, size, previous, next }: ArtProps) {
  const oldWidth = size * previous.width;
  const oldHeight = size * previous.height;
  const newWidth = size * next.width;
  const newHeight = size * next.height;
  const openScale = Math.min(1, (size - 16) / (2 * oldWidth));
  const openOffset = oldWidth * openScale * 0.48;

  const oldBook = useAnimatedStyle(() => {
    const t = progress.value;
    return {
      opacity: interpolate(t, [0, 180, 1450, 1590], [0, 1, 1, 0], clamp),
      transform: [
        { translateX: interpolate(t, [240, 540, 1150, 1450], [0, openOffset, openOffset, 0], clamp) },
        { translateY: interpolate(t, [0, 230], [54, 0], clamp) },
        { rotate: `${interpolate(t, [0, 250, 580, 1160, 1490], [-21, -8, -3, -3, 8], clamp)}deg` },
        { scale: interpolate(t, [0, 220, 510, 1160, 1400], [0.7, 1.06, openScale, openScale, 0.94], clamp) },
      ],
    };
  });
  const oldCover = useAnimatedStyle(() => ({
    transform: [{ perspective: 520 }, { rotateY: `${interpolate(progress.value, [340, 590, 1180, 1440], [0, -179, -179, 0], clamp)}deg` }],
  }));
  const leftPage = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [430, 570, 1210, 1370], [0, 1, 1, 0], clamp),
    transform: [{ perspective: 520 }, { rotateY: `${interpolate(progress.value, [420, 590, 1180, 1420], [70, 0, 0, 70], clamp)}deg` }],
  }));
  const flyingPaper = useAnimatedStyle(() => {
    const t = progress.value;
    return {
      opacity: interpolate(t, [1380, 1500, 1810, 2010], [0, 1, 1, 0], clamp),
      transform: [
        { translateY: interpolate(t, [1370, 1570, 1960], [0, -30, 0], clamp) },
        { rotate: `${interpolate(t, [1370, 1550, 1980], [7, 16, -10], clamp)}deg` },
        { scaleX: interpolate(t, [1370, 1940], [0.93, newWidth / oldWidth], clamp) },
        { scaleY: interpolate(t, [1370, 1940], [0.93, newHeight / oldHeight], clamp) },
      ],
    };
  });
  const newBook = useAnimatedStyle(() => {
    const t = progress.value;
    const floatY = 5 * Math.sin(floatPhase.value * 2 * Math.PI);
    return {
      opacity: interpolate(t, [1560, 1760], [0, 1], clamp),
      transform: [
        { translateY: interpolate(t, [1560, 1810, 2090, 2360], [34, 7, -9, 0], clamp) + floatY },
        { rotate: `${interpolate(t, [1560, 1810, 2090, 2360], [16, 6, -14, -10], clamp)}deg` },
        { scale: interpolate(t, [1560, 1830, 2100, 2360], [0.68, 0.9, 1.05, 1], clamp) },
      ],
    };
  });
  const newCover = useAnimatedStyle(() => ({
    transform: [{ perspective: 640 }, { rotateY: `${interpolate(progress.value, [1710, 1990, 2160], [-94, -28, 0], clamp)}deg` }],
  }));
  const hardware = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [2050, 2190], [0, 1], clamp),
    transform: [{ translateX: interpolate(progress.value, [2050, 2200, 2310], [14, -2, 0], clamp) }],
  }));

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[styles.centered, bookSize(oldWidth, oldHeight), oldBook]}>
        <DiaryEdges diary={previous} />
        <View style={styles.page}><PageLines /></View>
        <Animated.View style={[styles.page, styles.leftPage, leftPage]}><PageLines /></Animated.View>
        {PRINTS.map((_, index) => <Print key={index} index={index} progress={progress} size={oldWidth * 0.43} />)}
        <Animated.View style={[styles.hinged, oldCover]}>
          <DiaryCover diary={previous} width={oldWidth} />
          <DiaryHardware diary={previous} />
        </Animated.View>
      </Animated.View>
      <Animated.View style={[styles.centered, bookSize(oldWidth, oldHeight), flyingPaper]}>
        <View style={[styles.paperFlight, { transform: [{ rotate: '9deg' }, { translateX: -7 }] }]} />
        <View style={[styles.paperFlight, { transform: [{ rotate: '-8deg' }, { translateX: 7 }] }]} />
        <View style={styles.paperFlight} />
      </Animated.View>
      <Animated.View style={[styles.centered, bookSize(newWidth, newHeight), newBook]}>
        <DiaryEdges diary={next} />
        <View style={styles.page}>
          {PRINTS.map((_, index) => <Print key={index} index={index} size={newWidth * 0.39} />)}
        </View>
        <Animated.View style={[styles.hinged, newCover]}><DiaryCover diary={next} width={newWidth} /></Animated.View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, hardware]}><DiaryHardware diary={next} /></Animated.View>
      </Animated.View>
    </View>
  );
}

function bookSize(width: number, height: number) {
  return { width, height, marginLeft: -width / 2, marginTop: -height / 2 };
}

function PageLines() {
  return <View style={styles.lines}>{Array.from({ length: 7 }, (_, index) => <View key={index} style={styles.line} />)}</View>;
}

const styles = StyleSheet.create({
  centered: { position: 'absolute', top: '50%', left: '50%' },
  page: { ...StyleSheet.absoluteFill, backgroundColor: '#fff4dd', borderRadius: 6, borderColor: '#e5ccb1', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  leftPage: { right: '100%', left: undefined, width: '100%', transformOrigin: 'right center' },
  hinged: { ...StyleSheet.absoluteFill, transformOrigin: 'left center', backfaceVisibility: 'hidden' },
  lines: { ...StyleSheet.absoluteFill, top: 7, bottom: 7, justifyContent: 'space-evenly', paddingHorizontal: 6 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#dbc7ab' },
  print: { position: 'absolute', backgroundColor: '#fff9e8', padding: 3, paddingBottom: 8, borderRadius: 2, boxShadow: '1px 2px 4px #341d3345' },
  image: { flex: 1, width: '100%' },
  paperFlight: { ...StyleSheet.absoluteFill, backgroundColor: '#fff9ec', borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: '#dec8af', boxShadow: '0 6px 10px #331c4633' },
});
