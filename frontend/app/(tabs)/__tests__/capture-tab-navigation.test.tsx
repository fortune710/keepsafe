import React from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import TabsLayout from '../_layout';
import CaptureLayout, { unstable_settings } from '../capture/_layout';

jest.mock('@/components/replay-screen-shield', () => ({ ReplayScreenShield: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/glass-surface', () => ({ GlassSurface: () => null }));
jest.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({}) }));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ profile: null }) }));
jest.mock('@/services/push-notification-service', () => ({ PushNotificationService: { savePushToken: jest.fn() } }));

function renderTabs(initialUrl: string) {
  return renderRouter({
    '(tabs)/_layout': TabsLayout,
    '(tabs)/calendar': () => <Text>Calendar</Text>,
    '(tabs)/diary': () => null,
    '(tabs)/friends': () => null,
    '(tabs)/settings': () => null,
    '(tabs)/capture/_layout': { default: CaptureLayout, unstable_settings },
    '(tabs)/capture/index': () => <Text>Camera</Text>,
    '(tabs)/capture/details': () => <Text>Entry details</Text>,
  }, { initialUrl });
}

test('first tap on Capture from another tab opens the camera', () => {
  const app = renderTabs('/calendar');
  fireEvent.press(screen.getByLabelText('Capture'));
  expect(app.getPathname()).toBe('/capture');
  expect(screen.getByText('Camera')).toBeTruthy();
});

test('opening entry details directly gives it a camera screen to go back to', () => {
  const app = renderTabs('/capture/details');
  expect(app.getPathname()).toBe('/capture/details');
  act(() => router.back());
  expect(app.getPathname()).toBe('/capture');
});

test('returning to Capture after leaving details opens the camera', async () => {
  const app = renderTabs('/calendar');
  fireEvent.press(screen.getByLabelText('Capture'));
  act(() => router.push('/capture/details'));
  act(() => router.navigate('/calendar'));
  await waitFor(() => expect(app.getPathname()).toBe('/calendar'));
  fireEvent.press(screen.getByLabelText('Capture'));
  await waitFor(() => expect(app.getPathname()).toBe('/capture'));
  expect(screen.getByText('Camera')).toBeTruthy();
});
