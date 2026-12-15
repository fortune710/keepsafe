import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import ProgressScreen from '../progress';

const mockMeasure = jest.fn();
const mockArrive = jest.fn();
let mockActive = false;
let mockPreventRemove: ((event: any) => void) | undefined;
let mockTransitionEnd:
  ((event: { data?: { closing?: boolean } }) => void) | undefined;
const mockNavigation = {
  addListener: jest.fn((_name, listener) => {
    mockTransitionEnd = listener;
    return jest.fn();
  }),
  dispatch: jest.fn(),
};
jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useNavigation: () => mockNavigation,
}));
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (enabled: boolean, callback: (event: any) => void) => {
    mockPreventRemove = enabled ? callback : undefined;
  },
}));
jest.mock('lucide-react-native', () => ({
  ChevronLeft: () => null,
  LockKeyhole: () => null,
}));
jest.mock('@/components/glass-surface', () => ({ GlassSurface: () => null }));
jest.mock('@/components/calendar/journey-transition', () => ({
  useJourneyTransition: () => ({
    active: mockActive,
    measure: mockMeasure,
    arrive: mockArrive,
    reveal: { value: 0 },
  }),
}));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({
    data: {
      snapshot: {
        total_xp: 0,
        current_streak: 0,
        milestones: [
          { name: 'Beginning', threshold: 0 },
          { name: 'Wanderer', threshold: 100 },
          { name: 'Explorer', threshold: 250 },
        ],
      },
    },
    refresh: {},
    setTimeZone: {},
  }),
}));
jest.mock('react-native-reanimated', () =>
  jest.requireActual('react-native-reanimated/mock'),
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));

test('waits for the route transition to finish before measuring the destination', () => {
  mockActive = true;
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  const screen = render(<ProgressScreen />);
  const hero = screen.getByText('CURRENT MILESTONE').parent!.parent!.parent!;
  fireEvent(hero, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 200 } },
  });
  expect(mockMeasure).not.toHaveBeenCalled();
  act(() => mockTransitionEnd?.({ data: { closing: false } }));
  expect(mockMeasure).toHaveBeenCalledTimes(1);
  mockActive = false;
  jest.restoreAllMocks();
});

test('replays one back action after the opening transition', () => {
  mockNavigation.dispatch.mockClear();
  mockActive = true;
  const screen = render(<ProgressScreen />);
  const action = { type: 'GO_BACK' };
  act(() => {
    mockPreventRemove?.({ data: { action } });
    mockPreventRemove?.({ data: { action } });
  });
  expect(mockNavigation.dispatch).not.toHaveBeenCalled();
  mockActive = false;
  screen.rerender(<ProgressScreen />);
  expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1);
  expect(mockNavigation.dispatch).toHaveBeenCalledWith(action);
});

test('mounts the page content after the card transition completes', () => {
  mockActive = true;
  const screen = render(<ProgressScreen />);
  expect(screen.queryByText('Your milestones')).toBeNull();
  expect(screen.queryByLabelText('Go back')).toBeNull();
  expect(screen.getByText('CURRENT MILESTONE')).toBeTruthy();
  mockActive = false;
  screen.rerender(<ProgressScreen />);
  expect(screen.getByText('Your milestones')).toBeTruthy();
  expect(screen.getByLabelText('Go back')).toBeTruthy();
});

test('marks future milestones as locked while showing the current step', () => {
  const screen = render(<ProgressScreen />);
  expect(screen.getByText('0 XP · You are here')).toBeTruthy();
  expect(screen.getByText('100 XP · Locked')).toBeTruthy();
  expect(screen.getByText('250 XP · Locked')).toBeTruthy();
  expect(screen.getByLabelText('Go back')).toBeTruthy();
});
