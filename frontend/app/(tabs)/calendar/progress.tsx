import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useXpProgress } from '@/hooks/use-xp-progress';
import { MILESTONES, milestoneForXp, streakMultiplier, THRESHOLDS } from '@/lib/xp/progression';

export default function ProgressScreen() {
  const progress = useXpProgress(false);
  const snapshot = progress.data?.snapshot;
  const [editedZone, setZone] = useState<string | null>(null);
  const zone = editedZone ?? snapshot?.time_zone ?? 'UTC';
  const xp = snapshot?.total_xp ?? 0;
  const names = snapshot?.milestones.map(item => item.name) ?? MILESTONES;
  const thresholds = snapshot?.milestones.map(item => item.threshold) ?? THRESHOLDS;
  const level = milestoneForXp(xp, thresholds);
  const next = thresholds[level + 1];
  const fraction = next ? Math.min(1, (xp - thresholds[level]) / (next - thresholds[level])) : 1;
  const pending = Object.values(progress.data?.pending ?? {}).reduce((sum, value) => sum + value, 0);
  return <SafeAreaView style={styles.screen}><ScrollView contentContainerStyle={styles.content}>
    <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.back}><ArrowLeft color="#243D33" size={24} /></Pressable>
    <Text style={styles.eyebrow}>YOUR JOURNEY</Text><Text style={styles.heading}>Every moment counts.</Text>
    {!snapshot && progress.isLoading ? <ActivityIndicator /> : !snapshot ? <View><Text style={styles.description}>Your progress is unavailable right now.</Text><Pressable onPress={() => progress.refetch()}><Text style={styles.action}>Try again</Text></Pressable></View> : <>
      <View style={styles.hero}><Text style={styles.heroLabel}>CURRENT MILESTONE</Text><Text style={styles.heroTitle}>{names[level]}</Text>
        <Text style={styles.heroXp}>{xp.toLocaleString()} XP</Text>
        <View style={styles.track}><View style={[styles.fill, { width: `${fraction * 100}%` }]} /></View>
        <Text style={styles.heroDetail}>{next ? `${(next - xp).toLocaleString()} XP to ${names[level + 1]}` : 'You’ve reached the final milestone'}</Text>
        {pending > 0 && <Text style={styles.heroDetail}>+{pending} estimated XP awaiting sync</Text>}
        {!!progress.data?.fetchedAt && <Text style={styles.heroDetail}>Last synced {new Date(progress.data.fetchedAt).toLocaleString()}</Text>}
      </View>
      <Pressable accessibilityRole="button" onPress={() => progress.refresh.mutate()} style={styles.zoneButton}><Text style={styles.action}>{progress.refresh.isPending ? 'Syncing…' : 'Refresh progress'}</Text></Pressable>
      {progress.refresh.isError && <Text style={styles.error}>Unable to refresh. Showing saved progress.</Text>}
      <View style={styles.stats}><View><Text style={styles.statValue}>{snapshot.current_streak ?? 0} days</Text><Text style={styles.statLabel}>CURRENT STREAK</Text></View><View><Text style={styles.statValue}>{streakMultiplier(snapshot.current_streak ?? 0).toFixed(2)}×</Text><Text style={styles.statLabel}>XP MULTIPLIER</Text></View></View>
      <Text style={styles.section}>Your milestones</Text><Text style={styles.description}>Each step takes a little more, and every entry moves you forward.</Text>
      {names.map((name, index) => <View key={name} style={styles.row}><View style={[styles.dot, index <= level && styles.dotActive]} /><View style={{ flex: 1 }}><Text style={[styles.name, index === level && styles.nameActive]}>{name}</Text><Text style={styles.rowDetail}>{thresholds[index].toLocaleString()} XP{index === level ? ' · You are here' : ''}</Text></View><Text style={styles.rowNumber}>{String(index + 1).padStart(2, '0')}</Text></View>)}
      <Text style={styles.section}>Streak time zone</Text><Text style={styles.description}>Your streak day follows this time zone. Changes apply to future entries.</Text>
      <TextInput accessibilityLabel="Streak time zone" autoCapitalize="none" value={zone} onChangeText={setZone} style={styles.input} placeholder="America/New_York" />
      <Pressable accessibilityRole="button" onPress={() => progress.setTimeZone.mutate(zone)} style={styles.zoneButton}><Text style={styles.action}>{progress.setTimeZone.isPending ? 'Saving…' : 'Save time zone'}</Text></Pressable>
      {progress.setTimeZone.isError && <Text style={styles.error}>Couldn’t save this time zone. Check its name and try again.</Text>}
      {progress.setTimeZone.isSuccess && <Text style={styles.description}>Time zone saved.</Text>}
    </>}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8F7EF' }, content: { padding: 24, paddingBottom: 90 }, back: { marginBottom: 24, alignSelf: 'flex-start' },
  eyebrow: { color: '#6B836B', fontSize: 11, letterSpacing: 2, fontWeight: '700' }, heading: { color: '#253D35', fontSize: 34, lineHeight: 41, fontFamily: 'Fraunces-SemiBold', marginTop: 10, marginBottom: 24 },
  hero: { backgroundColor: '#253D35', borderRadius: 22, padding: 24 }, heroLabel: { color: '#AEC4AF', fontSize: 10, letterSpacing: 1.5, fontWeight: '700' }, heroTitle: { color: '#FFFDF4', fontSize: 30, fontFamily: 'Fraunces-SemiBold', marginTop: 9 }, heroXp: { color: '#FFFDF4', fontSize: 16, marginTop: 9 }, track: { height: 6, borderRadius: 6, backgroundColor: '#5A7060', marginTop: 24, overflow: 'hidden' }, fill: { height: 6, backgroundColor: '#C3D9A5', borderRadius: 6 }, heroDetail: { color: '#C8D8C7', fontSize: 13, marginTop: 10 },
  stats: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 26, borderBottomWidth: 1, borderColor: '#E1E5D9' }, statValue: { color: '#253D35', fontSize: 20, fontWeight: '600' }, statLabel: { color: '#728476', fontSize: 10, letterSpacing: 1, marginTop: 5 }, section: { color: '#253D35', fontSize: 23, fontFamily: 'Fraunces-SemiBold', marginTop: 30 }, description: { color: '#728074', fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 15 }, row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderColor: '#E6E9DF' }, dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: '#A8B5A4', marginRight: 16 }, dotActive: { backgroundColor: '#6F9870', borderColor: '#6F9870' }, name: { color: '#657469', fontSize: 16 }, nameActive: { color: '#253D35', fontWeight: '700' }, rowDetail: { color: '#8B988C', fontSize: 12, marginTop: 3 }, rowNumber: { color: '#AAB7A8', fontSize: 12 }, input: { borderWidth: 1, borderColor: '#C8D1C4', borderRadius: 12, padding: 12, color: '#253D35' }, zoneButton: { alignSelf: 'flex-start', paddingVertical: 14 }, action: { color: '#315D45', fontWeight: '700' }, error: { color: '#A33B34', marginTop: 6 },
});
