import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { MilestoneDiary } from '@/lib/xp/celebration';

export const ENTRY_PHOTOS = [
  require('@/assets/images/celebration/dusk.jpg'),
  require('@/assets/images/celebration/friends.jpg'),
  require('@/assets/images/celebration/ride.jpg'),
];

type CoverProps = { diary: MilestoneDiary; width: number };

export function DiaryCover({ diary, width }: CoverProps) {
  const { binding, palette } = diary;
  const { cover, highlight, spine, trim } = palette;
  const starter = binding === 'starter';
  const soft = binding === 'wrap' || binding === 'field' || binding === 'stitched';
  const smooth = starter || binding === 'spiral' || binding === 'wrap';
  const spineWidth = width * (binding === 'library' ? 0.23 : 0.10);

  return (
    <View style={[styles.cover, { backgroundColor: cover, borderRadius: soft ? 13 : 7 }]}>
      <LinearGradient colors={[highlight, cover, spine]} locations={[0, 0.68, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {!smooth && (
        <View style={styles.grain}>
          {Array.from({ length: 39 }, (_, index) => <View key={index} style={styles.thread} />)}
        </View>
      )}
      {binding !== 'spiral' && binding !== 'wrap' && binding !== 'stitched' && (
        <LinearGradient colors={[spine, cover]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.spine, { width: spineWidth }]}>
          {binding === 'library' && [17, 35, 65, 83].map(top => <View key={top} style={[styles.rib, { top: `${top}%`, backgroundColor: trim }]} />)}
        </LinearGradient>
      )}
      {starter && <View style={[styles.starterLabel, { borderColor: spine, backgroundColor: highlight }]} />}
      {(['cloth', 'library', 'atlas', 'archive'] as const).some(style => style === binding) && (
        <View style={[styles.frame, { left: spineWidth + 7, borderColor: trim }]} />
      )}
      {(binding === 'cloth' || binding === 'atlas') && (
        <>
          <View style={[styles.corner, styles.topCorner, { borderRightColor: trim }]} />
          <View style={[styles.corner, styles.bottomCorner, { borderRightColor: trim }]} />
        </>
      )}
      {binding === 'stitched' && (
        <>
          <View style={[styles.stitches, { borderColor: trim }]} />
          <View style={[styles.pocket, { borderColor: trim }]} />
        </>
      )}
      {binding === 'wrap' && (
        <>
          <LinearGradient colors={[highlight, cover, spine]} style={styles.flap} />
          <View style={[styles.cord, { backgroundColor: trim }]}><View style={[styles.knot, { backgroundColor: trim, borderColor: spine }]} /></View>
        </>
      )}
      {binding === 'field' && <View style={[styles.elastic, { backgroundColor: spine }]} />}
      {binding === 'atlas' && (
        <View style={styles.contours}>
          {[0, 1, 2, 3].map(index => <View key={index} style={[styles.contour, { width: `${46 + index * 13}%`, height: `${36 + index * 14}%`, borderColor: trim }]} />)}
        </View>
      )}
      {binding === 'scrap' && (
        <View style={styles.photoMount}>
          <Image source={ENTRY_PHOTOS[0]} contentFit="cover" style={styles.photo} />
          <View style={styles.tape} />
        </View>
      )}
      {binding === 'archive' && (
        <>
          <View style={[styles.archiveEdge, { backgroundColor: spine }]} />
          <View style={[styles.archivePlate, { backgroundColor: highlight, borderColor: trim }]} />
        </>
      )}
    </View>
  );
}

export function DiaryEdges({ diary }: { diary: MilestoneDiary }) {
  const { binding, palette } = diary;
  return (
    <>
      <View style={[styles.backCover, { backgroundColor: palette.spine }]} />
      <View style={styles.paper}>
        {[0, 1, 2].map(index => <View key={index} style={[styles.paperEdge, { bottom: index * 2, right: index, opacity: 0.35 + index * 0.15 }]} />)}
      </View>
      {binding === 'field' && <View style={styles.tabs}>{[palette.trim, palette.spine, palette.highlight].map(color => <View key={color} style={[styles.tab, { backgroundColor: color }]} />)}</View>}
      {binding !== 'spiral' && binding !== 'wrap' && binding !== 'field' && <View style={[styles.ribbon, { backgroundColor: palette.trim }]} />}
    </>
  );
}

export function DiaryHardware({ diary }: { diary: MilestoneDiary }) {
  const { binding, palette } = diary;
  if (binding === 'spiral') {
    return <View style={styles.coils}>{Array.from({ length: 7 }, (_, index) => <LinearGradient key={index} colors={['#534a4c', '#fff5e1', '#ae9276', '#514137']} style={styles.coil} />)}</View>;
  }
  if (binding === 'cloth') {
    return <View style={[styles.clasp, { backgroundColor: palette.spine }]}><View style={[styles.stud, { backgroundColor: palette.trim }]} /></View>;
  }
  return null;
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#1f132d38' },
  grain: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'space-evenly' },
  thread: { width: StyleSheet.hairlineWidth, height: '100%', backgroundColor: '#FFFFFF24' },
  spine: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRightWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF45' },
  rib: { position: 'absolute', width: '100%', height: 2, opacity: 0.7 },
  frame: { position: 'absolute', top: 10, bottom: 10, right: 10, borderWidth: 1, borderRadius: 3, opacity: 0.8 },
  starterLabel: { position: 'absolute', top: '25%', left: '23%', right: '18%', bottom: '28%', borderRadius: 2, borderWidth: 1 },
  corner: { position: 'absolute', right: 0, width: 0, height: 0, borderRightWidth: 20, borderTopWidth: 20, borderTopColor: 'transparent' },
  topCorner: { top: 0, transform: [{ scaleY: -1 }] },
  bottomCorner: { bottom: 0 },
  stitches: { position: 'absolute', top: 8, left: 8, right: 8, bottom: 8, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 6 },
  pocket: { position: 'absolute', top: '50%', left: 9, right: 9, bottom: 9, borderTopWidth: 1, backgroundColor: '#21182823' },
  flap: { position: 'absolute', width: '46%', right: 0, top: 0, bottom: 0, borderTopLeftRadius: 65, borderBottomLeftRadius: 65, borderLeftWidth: 1, borderColor: '#26162550' },
  cord: { position: 'absolute', top: '50%', width: '100%', height: 5, transform: [{ rotate: '-3deg' }] },
  knot: { position: 'absolute', right: '25%', top: -4, width: 13, height: 13, borderRadius: 7, borderWidth: 1 },
  elastic: { position: 'absolute', right: '12%', top: 0, bottom: 0, width: '8%', borderLeftWidth: 1, borderColor: '#FFFFFF44' },
  contours: { position: 'absolute', top: '11%', right: '9%', bottom: '11%', left: '21%', justifyContent: 'center', alignItems: 'center' },
  contour: { position: 'absolute', borderRadius: '44%', transform: [{ rotate: '29deg' }], borderWidth: 1, opacity: 0.8 },
  photoMount: { position: 'absolute', top: '15%', left: '23%', right: '16%', bottom: '14%', backgroundColor: '#FFF2DC', padding: 5, paddingBottom: 16, transform: [{ rotate: '-7deg' }] },
  photo: { width: '100%', height: '100%' },
  tape: { position: 'absolute', top: -6, width: '42%', height: 12, left: '30%', backgroundColor: '#FBDC9ACE', transform: [{ rotate: '6deg' }] },
  archiveEdge: { position: 'absolute', inset: 0, height: '12%' },
  archivePlate: { position: 'absolute', width: '44%', height: '10%', left: '33%', top: '45%', borderWidth: 2, borderRadius: 2 },
  backCover: { ...StyleSheet.absoluteFill, borderRadius: 8, transform: [{ translateX: 7 }, { translateY: 8 }], boxShadow: '0 14px 18px #2c152936' },
  paper: { position: 'absolute', top: 3, left: 5, bottom: -5, right: -4, backgroundColor: '#FFF0D6', borderRadius: 6, overflow: 'hidden' },
  paperEdge: { position: 'absolute', left: 0, height: 1, width: '100%', backgroundColor: '#AF9777' },
  tabs: { position: 'absolute', right: -10, top: '14%', gap: 8 },
  tab: { width: 16, height: 10, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  ribbon: { position: 'absolute', bottom: -15, left: '17%', width: 12, height: 16, transform: [{ rotate: '-7deg' }] },
  coils: { position: 'absolute', top: '5%', bottom: '5%', left: -7, width: 20, justifyContent: 'space-between' },
  coil: { height: 8, borderRadius: 5 },
  clasp: { position: 'absolute', top: '56%', right: -4, height: 20, width: 27, borderRadius: 5, alignItems: 'center', justifyContent: 'center', boxShadow: '1px 2px 3px #30191c64' },
  stud: { width: 6, height: 6, borderRadius: 4 },
});
