import { Stack } from 'expo-router';
import { JourneyTransitionProvider } from '@/components/calendar/journey-transition';

export default function CalendarLayout() {
  return (
    <JourneyTransitionProvider>
      <Stack screenOptions={{ headerShown: false, animation: 'ios_from_left' }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="day" />
        <Stack.Screen
          name="progress"
          options={{ animation: 'fade', animationDuration: 300 }}
        />
      </Stack>
    </JourneyTransitionProvider>
  );
}
