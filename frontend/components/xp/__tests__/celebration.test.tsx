import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import MilestoneCelebrationScreen from '@/app/milestone-celebration';
import { MILESTONES, THRESHOLDS } from '@/lib/xp/progression';
import { diaryForMilestone } from '@/lib/xp/celebration';

const mockAcknowledge = jest.fn();
let mockAcknowledged = 0;
let mockTotal = 100;
const mockUserId = 'da336cb9-1cee-469e-9bab-08aa3b639a84';
const mockMilestones = MILESTONES.map((name, index) => ({ name, threshold: THRESHOLDS[index] }));
jest.mock('expo-router', () => ({
  router: { canGoBack: () => true, back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ level: '1' }),
  useIsFocused: () => true,
  Redirect: () => null,
}));
jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ user: { id: mockUserId }, loading: false }) }));
jest.mock('@/hooks/use-xp-progress', () => ({
  useXpProgress: () => ({
    data: { snapshot: {
      user_id: mockUserId, total_xp: mockTotal, acknowledged_milestone: mockAcknowledged,
      milestones: mockMilestones,
    } },
    acknowledge: { mutate: mockAcknowledge },
  }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: { Heavy: 'heavy' }, notificationAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }));

beforeEach(() => {
  jest.clearAllMocks();
  mockAcknowledged = 0;
  mockTotal = 100;
});

afterEach(() => jest.restoreAllMocks());

test('shows the earned milestone and acknowledges it when returning to the previous screen', () => {
  mockAcknowledge.mockImplementationOnce((_level, options) => options.onSuccess());
  render(<MilestoneCelebrationScreen />);
  expect(screen.getByText('You earned a new diary milestone')).toBeTruthy();
  expect(screen.getByRole('header', { name: 'You earned a new diary milestone. Wanderer.' })).toBeTruthy();
  expect(screen.getByText('100 XP')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Pause animation' })).toBeNull();
  const continueButton = screen.getByRole('button', { name: 'Continue' });
  expect(continueButton).toHaveStyle({ borderRadius: 36 });
  fireEvent.press(continueButton);
  expect(mockAcknowledge).toHaveBeenCalledWith(1, expect.objectContaining({ onSuccess: expect.any(Function) }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('randomly selects copy for the same milestone on each presentation and keeps it through a rerender', () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0.3);
  const first = render(<MilestoneCelebrationScreen />);
  expect(screen.getByText('Well, that escalated to hardcover.')).toBeTruthy();

  random.mockReturnValue(0.99);
  mockTotal = 112;
  first.rerender(<MilestoneCelebrationScreen />);
  expect(screen.getByText('112 XP')).toBeTruthy();
  expect(screen.getByText('Well, that escalated to hardcover.')).toBeTruthy();

  first.unmount();
  render(<MilestoneCelebrationScreen />);
  expect(screen.getByText('A new cover for the days you kept.')).toBeTruthy();
});

test('does not display an acknowledged or unearned milestone', () => {
  mockAcknowledged = 1;
  const rendered = render(<MilestoneCelebrationScreen />);
  expect(screen.queryByText('Wanderer')).toBeNull();
  mockAcknowledged = 0;
  mockTotal = 99;
  rendered.rerender(<MilestoneCelebrationScreen />);
  expect(screen.queryByText('Wanderer')).toBeNull();
});

test('every promotion yields a larger diary with a distinct binding and palette', () => {
  const diaries = MILESTONES.map((_, level) => diaryForMilestone(mockUserId, level));
  expect(new Set(diaries.map(diary => diary.binding)).size).toBe(diaries.length);
  expect(new Set(diaries.map(diary => diary.palette.cover)).size).toBe(diaries.length);
  for (let level = 1; level < diaries.length; level++) {
    expect(diaries[level].width).toBeGreaterThan(diaries[level - 1].width);
    expect(diaries[level].height).toBeGreaterThan(diaries[level - 1].height);
  }
});

test('plays one heavy impact for a milestone even when reduced motion is enabled', async () => {
  const { AccessibilityInfo, AppState } = require('react-native');
  const Haptics = require('expo-haptics');
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const previousState = AppState.currentState;
  AppState.currentState = 'active';
  Haptics.impactAsync.mockResolvedValue(undefined);
  Haptics.notificationAsync.mockResolvedValue(undefined);
  const view = render(<MilestoneCelebrationScreen />);
  await require('@testing-library/react-native').waitFor(() => {
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
  });
  view.rerender(<MilestoneCelebrationScreen />);
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
  expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  AppState.currentState = previousState;
});
