import { ReplayScreenShield } from '@/components/replay-screen-shield';
import { isReplaySafeNavigatorScreen } from '@/lib/analytics/replay';
import { Stack } from 'expo-router';

export default function SettingsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} screenLayout={({ route, children }) => (
      <ReplayScreenShield allow={isReplaySafeNavigatorScreen('settings', route.name)}>{children}</ReplayScreenShield>
    )}>
      <Stack.Screen name="index" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="privacy" />
      <Stack.Screen name="streak-time-zone" />
      <Stack.Screen name="storage" />
      <Stack.Screen name="about" />
    </Stack>
  );
}
