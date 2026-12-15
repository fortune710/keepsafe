import React from 'react';
import { act, render } from '@testing-library/react-native';
import {
  JourneyTransitionProvider,
  useJourneyTransition,
} from '../journey-transition';

let current: ReturnType<typeof useJourneyTransition>;
let mockReducedMotion = false;
let mockAnimations: {
  value: number;
  duration: number;
  delay?: number;
  callback?: (finished: boolean) => void;
}[] = [];
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => mockReducedMotion,
  runOnJS: (fn: (...args: any[]) => void) => fn,
  withTiming: (
    value: number,
    config: { duration: number },
    callback?: (finished: boolean) => void,
  ) => {
    mockAnimations.push({ value, duration: config.duration, callback });
    return value;
  },
  withDelay: (delay: number, value: number) => {
    mockAnimations[mockAnimations.length - 1].delay = delay;
    return value;
  },
}));
function Probe() {
  current = useJourneyTransition();
  return null;
}
const source = { x: 20, y: 100, width: 300, height: 70 };
const target = { x: 24, y: 150, width: 290, height: 200 };
const journey = {
  label: 'First steps',
  count: '10 XP',
  detail: '20 XP to next',
};
beforeEach(() => {
  jest.useFakeTimers();
  mockReducedMotion = false;
  mockAnimations = [];
});
afterEach(() => jest.useRealTimers());

test('moves the card to the target size and reveals it once', () => {
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  const navigate = jest.fn();
  act(() => current!.begin(source, journey, navigate));
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(current!.active).toBe(true);
  act(() => {
    current!.arrive(target);
    current!.arrive(target);
  });
  expect(mockAnimations.map((item) => item.value)).toEqual([
    150, 24, 290, 1, 200,
  ]);
  expect(mockAnimations[0].duration).toBe(180);
  expect(mockAnimations[0].delay).toBeUndefined();
  expect(
    mockAnimations
      .slice(1, 5)
      .every((item) => item.delay === 180 && item.duration === 300),
  ).toBe(true);
  act(() => mockAnimations[4].callback?.(true));
  expect(mockAnimations.slice(5).map((item) => item.value)).toEqual([1, 0]);
  act(() => mockAnimations[6].callback?.(true));
  expect(current!.active).toBe(false);
});

test('clears a transition when the destination card never appears', () => {
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  act(() => current!.begin(source, journey, jest.fn()));
  act(() => jest.advanceTimersByTime(2000));
  expect(current!.active).toBe(false);
  expect(current!.reveal.value).toBe(1);
});

test('returns from the milestone card by shrinking before moving vertically', () => {
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  act(() => current!.begin(source, journey, jest.fn()));
  act(() => current!.arrive(target));
  act(() => mockAnimations[4].callback?.(true));
  act(() => mockAnimations[6].callback?.(true));
  mockAnimations = [];
  const navigate = jest.fn();
  act(() => {
    expect(current!.close(navigate)).toBe(true);
  });
  expect(navigate).not.toHaveBeenCalled();
  expect(current!.active).toBe(true);
  act(() => jest.advanceTimersByTime(20));
  expect(mockAnimations[0].value).toBe(1);
  act(() => mockAnimations[0].callback?.(true));
  expect(navigate).toHaveBeenCalledTimes(1);
  mockAnimations = [];
  act(() => jest.advanceTimersByTime(50));
  expect(mockAnimations.map((item) => item.value)).toEqual([
    20, 300, 70, 0, 100,
  ]);
  expect(mockAnimations[4].delay).toBe(300);
  act(() => mockAnimations[4].callback?.(true));
  expect(current!.active).toBe(false);
});

test('uses a normal back navigation if no destination was measured', () => {
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  expect(current!.close(jest.fn())).toBe(false);
});

test('measures cards relative to the transition container', () => {
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  const callback = jest.fn();
  const view = {
    measureLayout: jest.fn((_root, success) => success(20, 150, 300, 70)),
  };
  act(() => current!.measure(view as any, callback));
  expect(view.measureLayout).toHaveBeenCalled();
  expect(callback).toHaveBeenCalledWith({
    x: 20,
    y: 150,
    width: 300,
    height: 70,
  });
});

test('navigates without the moving card when reduced motion is enabled', () => {
  mockReducedMotion = true;
  render(
    <JourneyTransitionProvider>
      <Probe />
    </JourneyTransitionProvider>,
  );
  const navigate = jest.fn();
  act(() => current!.begin(source, journey, navigate));
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(current!.active).toBe(false);
});
