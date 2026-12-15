import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import StreakTimeZoneScreen from '../streak-time-zone';

const mockSave = jest.fn();
jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
jest.mock('@/components/back-button', () => ({ BackButton: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({
    data: { snapshot: { time_zone: 'UTC' } },
    isLoading: false,
    setTimeZone: { mutate: mockSave, isPending: false },
  }),
}));

test('allows changing an existing streak time zone from settings', () => {
  const screen = render(<StreakTimeZoneScreen />);
  const input = screen.getByLabelText('Streak time zone');
  expect(input.props.value).toBe('UTC');
  fireEvent.changeText(input, 'America/New_York');
  fireEvent.press(screen.getByRole('button', { name: 'Save time zone' }));
  expect(mockSave).toHaveBeenCalledWith('America/New_York');
});
