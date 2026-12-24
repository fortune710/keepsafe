import React from 'react';
import { Animated } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { ScrollingMusicText } from '../scrolling-music-text';

let mockReducedMotion = false;
jest.mock('@/src/hooks/use-reduced-motion', () => ({ useReducedMotionPreference: () => mockReducedMotion }));

beforeEach(() => { mockReducedMotion = false; });
afterEach(() => jest.restoreAllMocks());

test('animates only when the title exceeds the available width', () => {
  const loop = jest.spyOn(Animated, 'loop').mockReturnValue({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() } as any);
  const screen = render(<ScrollingMusicText text="A song" style={{ fontSize: 12 }} />);
  fireEvent(screen.getByTestId('music-text-window'), 'layout', { nativeEvent: { layout: { width: 100 } } });
  fireEvent(screen.getByTestId('music-text-measurement', { includeHiddenElements: true }), 'textLayout', { nativeEvent: { lines: [{ width: 80 }] } });
  expect(loop).not.toHaveBeenCalled();
  fireEvent(screen.getByTestId('music-text-measurement', { includeHiddenElements: true }), 'textLayout', { nativeEvent: { lines: [{ width: 200 }] } });
  expect(loop).toHaveBeenCalledTimes(1);
});

test('keeps overflowing text still when reduced motion is enabled', () => {
  mockReducedMotion = true;
  const loop = jest.spyOn(Animated, 'loop');
  const screen = render(<ScrollingMusicText text="A long song" style={{ fontSize: 12 }} />);
  fireEvent(screen.getByTestId('music-text-window'), 'layout', { nativeEvent: { layout: { width: 100 } } });
  fireEvent(screen.getByTestId('music-text-measurement', { includeHiddenElements: true }), 'textLayout', { nativeEvent: { lines: [{ width: 200 }] } });
  expect(loop).not.toHaveBeenCalled();
});
