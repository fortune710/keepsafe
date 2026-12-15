import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { BackButton } from '@/components/back-button';
import { useXpProgress } from '@/hooks/use-xp-progress';
import { Colors } from '@/lib/constants';
import { TimeZoneSavedRefreshError } from '@/services/xp-service';

export default function StreakTimeZoneScreen() {
  const progress = useXpProgress(false);
  const snapshot = progress.data?.snapshot;
  const [editedZone, setEditedZone] = useState<string | null>(null);
  const zone = editedZone ?? snapshot?.time_zone ?? '';
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} />
        <Text style={styles.title}>Streak Time Zone</Text>
        <View style={styles.spacer} />
      </View>
      <View style={styles.content}>
        <Text style={styles.description}>
          Your streak day follows this time zone. Changes apply to future
          entries.
        </Text>
        {progress.isLoading && !snapshot ? (
          <ActivityIndicator color={Colors.primary} />
        ) : (
          <>
            <TextInput
              accessibilityLabel="Streak time zone"
              autoCapitalize="none"
              autoCorrect={false}
              value={zone}
              onChangeText={(value) => {
                setEditedZone(value);
                if (!progress.setTimeZone.isPending)
                  progress.setTimeZone.reset();
              }}
              style={styles.input}
              placeholder="America/New_York"
            />
            <Pressable
              accessibilityRole="button"
              disabled={!zone.trim() || progress.setTimeZone.isPending}
              onPress={() => progress.setTimeZone.mutate(zone.trim())}
              style={[
                styles.button,
                (!zone.trim() || progress.setTimeZone.isPending) &&
                  styles.disabled,
              ]}
            >
              <Text style={styles.buttonText}>
                {progress.setTimeZone.isPending ? 'Saving…' : 'Save time zone'}
              </Text>
            </Pressable>
            {progress.setTimeZone.isError &&
              progress.setTimeZone.variables === zone.trim() && (
                <Text accessibilityRole="alert" style={styles.error}>
                  {progress.setTimeZone.error instanceof
                  TimeZoneSavedRefreshError
                    ? 'Time zone saved, but progress could not refresh.'
                    : 'Couldn’t save this time zone. Check its name and try again.'}
                </Text>
              )}
            {progress.setTimeZone.isSuccess &&
              progress.setTimeZone.variables === zone.trim() && (
                <Text style={styles.description}>Time zone saved.</Text>
              )}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { color: Colors.text, fontFamily: 'Figtree-SemiBold', fontSize: 20 },
  spacer: { width: 36 },
  content: { padding: 20 },
  description: {
    color: Colors.textMuted,
    fontFamily: 'Figtree-Regular',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 16,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    color: Colors.text,
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.primary,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 12,
    marginTop: 16,
  },
  disabled: { opacity: 0.5 },
  buttonText: { color: Colors.white, fontFamily: 'Figtree-SemiBold' },
  error: { color: Colors.dangerDark, marginTop: 12 },
});
