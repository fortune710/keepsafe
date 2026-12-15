import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import StreakTimeZoneScreen from '../streak-time-zone';
import { TimeZoneSavedRefreshError } from '@/services/xp-service';

const mockSave = jest.fn();
const mockReset = jest.fn();
let mockMutation: any;
beforeEach(() => {
  mockSave.mockClear();
  mockReset.mockClear();
  mockMutation = { mutate: mockSave, reset: mockReset, isPending: false };
});
jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));
jest.mock('@/components/back-button', () => ({ BackButton: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({
    data: { snapshot: { time_zone: 'UTC' } },
    isLoading: false,
    setTimeZone: mockMutation,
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

test('only shows saved feedback for the submitted value', () => {
  mockMutation = { ...mockMutation, isSuccess: true, variables: 'UTC' };
  const screen = render(<StreakTimeZoneScreen />);
  expect(screen.getByText('Time zone saved.')).toBeTruthy();
  fireEvent.changeText(
    screen.getByLabelText('Streak time zone'),
    'Europe/London',
  );
  expect(mockReset).toHaveBeenCalled();
  expect(screen.queryByText('Time zone saved.')).toBeNull();
});

test('explains when saving succeeded but refreshing failed', () => {
  mockMutation = {
    ...mockMutation,
    isError: true,
    variables: 'UTC',
    error: new TimeZoneSavedRefreshError(),
  };
  const screen = render(<StreakTimeZoneScreen />);
  expect(
    screen.getByText('Time zone saved, but progress could not refresh.'),
  ).toBeTruthy();
});
