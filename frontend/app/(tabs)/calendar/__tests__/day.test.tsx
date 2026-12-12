import React from 'react';
import { render } from '@testing-library/react-native';
import CalendarDayScreen from '../day';

jest.mock('expo-router', () => ({ router: { back: jest.fn() }, useLocalSearchParams: () => ({ date: '2026-02-25' }) }));
const mockProfile = { current: null as { id: string } | null };
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: 'user-1' }, profile: mockProfile.current }) }));
jest.mock('@/hooks/use-user-entries', () => ({ useUserEntries: () => ({ entries: [], isLoading: false, error: null }) }));
jest.mock('@/hooks/use-entries', () => ({ useEntries: () => ({ entries: [{ id: 'older', user_id: 'user-1', created_at: '2026-02-25T12:00:00Z' }], isLoading: false, error: null }) }));
jest.mock('@/hooks/use-timezone', () => ({ useTimezone: () => ({ getLocalDateString: (date: string) => date.slice(0, 10), isUTC: () => true }) }));
jest.mock('@/components/entries/vault-entry-card', () => ({ entry }: any) => { const { Text } = require('react-native'); return <Text>{entry.id}:{entry.profile.id}</Text>; });
jest.mock('@/components/date-container', () => ({ DateContainer: () => null }));
jest.mock('@/components/entries/entry-page', () => ({ EntryPage: ({ children }: any) => children }));
jest.mock('@shopify/flash-list', () => { const { createElement, Fragment } = require('react'); return { FlashList: ({ data, renderItem }: any) => data.map((item: any) => createElement(Fragment, { key: item.id }, renderItem({ item }))) }; });
jest.mock('react-native-gesture-handler', () => ({ Gesture: { Pan: () => ({ onEnd() { return this; } }) }, GestureDetector: ({ children }: any) => children }));
jest.mock('react-native-reanimated', () => { const { View } = require('react-native'); const transition = { duration() { return this; }, springify() { return this; }, damping() { return this; }, stiffness() { return this; } }; return { __esModule: true, default: { View }, SlideInRight: transition, SlideOutRight: transition }; });
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));

test('opens an older marked day using the calendar entry collection', () => {
  const screen = render(<CalendarDayScreen />);
  expect(screen.getByText('older:user-1')).toBeTruthy();
});

test('does not attach a stale profile belonging to another account', () => {
  mockProfile.current = { id: 'user-2' };
  const screen = render(<CalendarDayScreen />);
  expect(screen.getByText('older:user-1')).toBeTruthy();
  mockProfile.current = null;
});
