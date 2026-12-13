import React from 'react';
import { render } from '@testing-library/react-native';
import { withTiming } from 'react-native-reanimated';
import { DiaryOpeningTransition } from '../diary-opening-transition';

jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => false,
  withTiming: jest.fn((value) => value),
}));
jest.mock('@/components/vault/diary-cover-style', () => ({ DiaryCoverStyle: () => null }));

test('does not replay the opening animation after the transition remounts', () => {
  const playedRef = { current: false };
  const props = { color: '#F59E0B', source: { x: 10, y: 20, width: 100, height: 150 }, playedRef };
  const first = render(<DiaryOpeningTransition {...props} />);
  expect(withTiming).toHaveBeenCalledTimes(1);
  first.unmount();

  render(<DiaryOpeningTransition {...props} />);
  expect(withTiming).toHaveBeenCalledTimes(1);
});
