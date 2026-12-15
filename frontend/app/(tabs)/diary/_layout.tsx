import { Stack } from 'expo-router';
import { DiaryTransitionProvider, useDiaryTransition } from '@/components/vault/diary-transition';

function DiaryNavigator() {
  const transition = useDiaryTransition();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="entries" options={{ animation: transition?.session ? 'none' : 'fade', gestureEnabled: false }} />
    </Stack>
  );
}

export default function DiaryLayout() {
  return <DiaryTransitionProvider><DiaryNavigator /></DiaryTransitionProvider>;
}
