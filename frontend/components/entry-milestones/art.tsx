import { useState } from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Line, Polygon } from 'react-native-svg';
import type { ENTRY_THEMES, EntryMilestone } from '@/lib/entry-milestones/celebration';

type Theme = typeof ENTRY_THEMES[EntryMilestone];
type PieceKind = 'print' | 'paper' | 'tape' | 'film' | 'sheet' | 'edges' | 'ribbon' | 'bow' | 'drawer' | 'index' | 'face' | 'book' | 'ledge';
type Piece = [kind: PieceKind, x: number, y: number, width: number, height: number, angle: number, delay: number, frames?: number[], tint?: string];
type Scene = { pieces: Piece[]; trail: number };

const SCENES: Record<Theme['scene'], Scene> = {
  print: { trail: -35, pieces: [
    ['paper', 23, 25, 52, 57, 12, 40],
    ['print', 21, 16, 57, 63, -9, 150, [0]],
    ['tape', 38, 13, 23, 8, -13, 435],
  ] },
  film: { trail: 36, pieces: [
    ['film', 10, 21, 78, 29, -20, 0, [0, 1, 2, 3]],
    ['film', 14, 49, 78, 29, 16, 145, [4, 5, 6, 7]],
    ['print', 58, 62, 25, 28, -9, 340, [8]],
  ] },
  sheet: { trail: 16, pieces: [
    ['paper', 20, 22, 64, 65, 12, 0],
    ['sheet', 11, 20, 74, 57, -11, 70, [0, 1, 2, 3, 4, 5]],
    ['tape', 9, 21, 21, 7, -37, 345],
    ['print', 67, 56, 25, 28, 14, 290, [6]],
  ] },
  bundle: { trail: 19, pieces: [
    ['edges', 16, 36, 70, 44, 8, 0],
    ['paper', 15, 35, 70, 37, -2, 65],
    ['print', 19, 20, 34, 39, -16, 110, [0]],
    ['print', 45, 20, 34, 40, 13, 165, [1]],
    ['ribbon', 15, 50, 73, 9, 9, 315],
    ['ribbon', 48, 22, 8, 59, 8, 350],
    ['bow', 33, 42, 42, 17, 6, 415],
  ] },
  drawer: { trail: -19, pieces: [
    ['drawer', 13, 44, 74, 32, -6, 0],
    ['index', 22, 31, 57, 37, -8, 135],
    ['index', 20, 37, 58, 37, -3, 195],
    ['print', 44, 26, 27, 31, 11, 265, [0]],
    ['index', 24, 44, 56, 33, -7, 310],
    ['face', 12, 60, 78, 23, -6, 350],
  ] },
  shelf: { trail: 0, pieces: [
    ['book', 13, 38, 11, 38, -8, 80, undefined, '#935B62'],
    ['book', 24, 24, 13, 51, -6, 125, undefined, '#495D90'],
    ['book', 37, 18, 14, 57, -2, 170, undefined, '#795396'],
    ['book', 51, 29, 11, 47, 3, 215, undefined, '#AC7252'],
    ['book', 63, 35, 11, 40, 6, 260, undefined, '#4C756D'],
    ['book', 75, 37, 10, 39, 12, 305, undefined, '#A25475'],
    ['ledge', 8, 75, 84, 6, 0, 0],
    ['print', 58, 53, 22, 24, 10, 405, [0]],
  ] },
  stars: { trail: -25, pieces: [
    ['print', 12, 37, 21, 23, -19, 25, [0]],
    ['print', 35, 13, 20, 23, 9, 95, [1]],
    ['print', 60, 27, 27, 30, 16, 155, [2]],
    ['print', 41, 56, 18, 20, -9, 225, [3]],
  ] },
};

const SPARKS = [[12, 27, 1.8], [82, 16, 2.7], [80, 74, 1.4], [13, 73, 1.7], [91, 58, 1], [32, 83, 1], [20, 14, 1], [71, 8, 1.2]];
const NIGHT_SPARKS = [[79, 13, 3], [88, 71, 2], [63, 76, 1.5], [16, 75, 2], [37, 8, 1], [54, 39, 1.5], [38, 82, 1.2]];
const STAR_LINKS = [[22, 44, 44, 23], [44, 23, 70, 37], [70, 37, 48, 64], [48, 64, 22, 44]];
const PAPER_RULE = '#8C67483B';
const GOLD = '#F8DBA2';

function PaperRules({ count = 6, color = PAPER_RULE }: { count?: number; color?: string }) {
  return (
    <View style={styles.rules}>
      {Array.from({ length: count }, (_, index) => <View key={index} style={[styles.rule, { backgroundColor: color }]} />)}
    </View>
  );
}

function PhotoFrame({ uri, theme, style }: { uri?: string; theme: Theme; style: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={[style, styles.frame, { backgroundColor: theme.light }]}>
      <PaperRules count={4} />
      {uri && !failed && <Image
        source={{ uri }}
        contentFit="cover"
        style={StyleSheet.absoluteFill}
        transition={180}
        cachePolicy="memory"
        onError={() => setFailed(true)}
      />}
    </View>
  );
}

function PieceFace({ kind, theme, photos, tint, width }: {
  kind: PieceKind; theme: Theme; photos: (string | undefined)[]; tint?: string; width: number;
}) {
  switch (kind) {
    case 'print':
      return (
        <View style={[styles.print, { backgroundColor: theme.paper, padding: width * 0.074, paddingBottom: width * 0.18 }]}>
          <PhotoFrame key={photos[0]} uri={photos[0]} theme={theme} style={styles.image} />
          <View style={styles.captionRule} />
        </View>
      );
    case 'film':
    case 'sheet': {
      const film = kind === 'film';
      const rows = film ? [photos] : [photos.slice(0, 3), photos.slice(3)];
      return (
        <View style={[styles.contact, { backgroundColor: film ? theme.object : theme.paper, padding: width * (film ? 0.04 : 0.06) }]}>
          {film && <Perforations color={theme.paper} />}
          {rows.map((row, index) => <View key={index} style={styles.photoRow}>
            {row.map((uri, column) => <PhotoFrame key={`${column}:${uri ?? ''}`} uri={uri} theme={theme} style={styles.photoFrame} />)}
          </View>)}
          {film && <Perforations color={theme.paper} />}
        </View>
      );
    }
    case 'paper':
    case 'index':
    case 'edges':
      return (
        <View style={[styles.paper, { backgroundColor: theme.paper }]}>
          {kind === 'index' && <View style={[styles.tab, { backgroundColor: theme.paper }]} />}
          <PaperRules count={kind === 'edges' ? 13 : 6} />
        </View>
      );
    case 'bow':
      return <Svg width="100%" height="100%" viewBox="0 0 100 38">
        <Ellipse cx={31} cy={19} rx={23} ry={11} rotation={23} origin="31, 19" stroke={theme.object} strokeWidth={6} fill="none" />
        <Ellipse cx={69} cy={19} rx={23} ry={11} rotation={-23} origin="69, 19" stroke={theme.object} strokeWidth={6} fill="none" />
        <Ellipse cx={50} cy={21} rx={11} ry={9} fill={theme.accent} />
      </Svg>;
    case 'tape':
      return <View style={[styles.tape, { backgroundColor: theme.accent }]}><PaperRules count={5} color="#FFFFFF25" /></View>;
    case 'book':
      return (
        <View style={[styles.book, { backgroundColor: tint ?? theme.object }]}>
          <LinearGradient colors={['#FFFFFF47', '#FFFFFF00', '#23152B40']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          <View style={styles.bookPanel} />
          {[13, 16, 81, 84].map(top => <View key={top} style={[styles.goldBand, { top: percent(top) }]} />)}
        </View>
      );
    default:
      return (
        <LinearGradient colors={[theme.accent, theme.object]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={[styles.solid, kind === 'face' && styles.drawerFace]}>
          {kind === 'face' && <View style={[styles.drawerLabel, { backgroundColor: theme.paper }]}><PaperRules count={3} /></View>}
        </LinearGradient>
      );
  }
}

function Perforations({ color }: { color: string }) {
  return <View style={styles.perforations}>
    {Array.from({ length: 15 }, (_, index) => <View key={index} style={[styles.perforation, { backgroundColor: color }]} />)}
  </View>;
}

const percent = (value: number) => `${value}%` as const;
const horizontal = ['film', 'ledge', 'drawer', 'face', 'ribbon'];

function ArtPiece({ piece, progress, theme, size, photos }: {
  piece: Piece; progress: SharedValue<number>; theme: Theme; size: number; photos: readonly string[];
}) {
  const [kind, x, y, width, height, angle, delay, frames = [], tint] = piece;
  const sideways = horizontal.includes(kind);
  const distanceX = sideways ? (y > 45 ? 28 : -34) : 0;
  const distanceY = kind === 'print' || kind === 'tape' ? -27 : sideways ? 5 : 26;
  const start = 165 + delay;

  const motion = useAnimatedStyle(() => {
    const t = interpolate(progress.value, [start, start + 550], [0, 1], Extrapolation.CLAMP);
    const offset = (1 - t) ** 3;
    return {
      opacity: interpolate(t, [0, 0.55, 1], [0, 0.96, 1], Extrapolation.CLAMP),
      transform: [{ translateX: distanceX * offset }, { translateY: distanceY * offset }],
    };
  });

  return (
    <Animated.View style={[styles.piece, { left: percent(x), top: percent(y), width: percent(width), height: percent(height) }, motion]}>
      <View style={[
        styles.pose,
        kind === 'bow' || kind === 'tape' ? undefined : styles.shadow,
        { transform: [{ rotate: `${angle}deg` }] },
      ]}>
        <PieceFace kind={kind} theme={theme} photos={frames.map(index => photos[index])} tint={tint} width={width * size / 100} />
      </View>
    </Animated.View>
  );
}

export function EntryMilestoneArt({ size, theme, progress, phase, photos }: {
  size: number; theme: Theme; progress: SharedValue<number>; phase: SharedValue<number>; photos: readonly string[];
}) {
  const { pieces, trail } = SCENES[theme.scene];
  const night = theme.scene === 'stars';
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: 4 * Math.sin(phase.value * Math.PI * 2) }] }));
  const marks = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [450, 990], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(progress.value, [450, 990], [0.95, 1], Extrapolation.CLAMP) }],
  }));

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Animated.View style={[StyleSheet.absoluteFill, float]}>
        <Animated.View style={[StyleSheet.absoluteFill, marks]}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100">
            <Ellipse cx={50} cy={49} rx={42} ry={theme.scene === 'shelf' ? 42 : 30} rotation={trail} origin="50, 49" fill="none"
              stroke={night ? theme.accent : theme.ink} strokeWidth={0.4} strokeOpacity={night ? 0.32 : 0.28} strokeDasharray={night ? undefined : '1 1.4'} />
            {night && STAR_LINKS.map(([x1, y1, x2, y2], index) => (
              <Line key={index} x1={x1} y1={y1} x2={x2} y2={y2} stroke={theme.accent} strokeWidth={0.45} strokeOpacity={0.56} />
            ))}
            {(night ? [...SPARKS, ...NIGHT_SPARKS] : SPARKS).map(([x, y, r], index) => index % 3 === 2
              ? <Circle key={index} cx={x} cy={y} r={r / 2} fill={theme.accent} />
              : <Polygon key={index} points={`${x},${y - r} ${x + r * 0.25},${y - r * 0.25} ${x + r},${y} ${x + r * 0.25},${y + r * 0.25} ${x},${y + r} ${x - r * 0.25},${y + r * 0.25} ${x - r},${y} ${x - r * 0.25},${y - r * 0.25}`} fill={theme.accent} />
            )}
          </Svg>
        </Animated.View>
        {pieces.map((piece, index) => <ArtPiece key={index} piece={piece} theme={theme} size={size} progress={progress} photos={photos} />)}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: 'absolute' },
  pose: { flex: 1 },
  shadow: { boxShadow: '0 7px 14px #35213646' },
  image: { flex: 1, width: '100%' },
  frame: { overflow: 'hidden' },
  print: { flex: 1, borderRadius: 2 },
  captionRule: { position: 'absolute', left: '10%', bottom: '8%', width: '19%', height: 1, backgroundColor: PAPER_RULE, borderRadius: 1 },
  contact: { flex: 1, borderRadius: 2, gap: 3 },
  photoRow: { flex: 1, flexDirection: 'row', gap: 3 },
  photoFrame: { flex: 1, borderRadius: 1 },
  perforations: { height: 2.5, flexDirection: 'row', justifyContent: 'space-between' },
  perforation: { width: '3%', borderRadius: 0.5 },
  paper: { flex: 1, borderRadius: 3 },
  rules: { ...StyleSheet.absoluteFill, justifyContent: 'space-evenly', marginHorizontal: '8%' },
  rule: { height: StyleSheet.hairlineWidth },
  tab: { position: 'absolute', left: '15%', width: '33%', top: '-11%', height: '15%', borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  tape: { flex: 1, borderRadius: 1, opacity: 0.94 },
  solid: { flex: 1, borderRadius: 3 },
  drawerFace: { borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  drawerLabel: { width: '27%', height: '36%', borderColor: '#AE8842', borderWidth: 2, borderRadius: 3 },
  book: { flex: 1, borderRadius: 3, overflow: 'hidden' },
  bookPanel: { position: 'absolute', top: '24%', left: '22%', width: '56%', height: '25%', borderColor: GOLD, borderWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  goldBand: { position: 'absolute', width: '100%', height: StyleSheet.hairlineWidth, backgroundColor: GOLD },
});
