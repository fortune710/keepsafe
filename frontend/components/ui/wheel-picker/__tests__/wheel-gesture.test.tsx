import React from 'react';
import { act, render } from '@testing-library/react-native';
import { WheelPicker } from '../wheel-picker';

const mockGestures: Record<string, Record<string, (...args: any[]) => void>> = {};
let mockReducedMotion = true;
let mockDeferTiming = false;
let mockTimingCompletion: ((finished: boolean) => void) | undefined;
jest.mock('@/src/hooks/use-reduced-motion', () => ({ useReducedMotionPreference: () => mockReducedMotion }));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...args: any[]) => void, ...args: any[]) => fn(...args) }));
jest.mock('react-native-gesture-handler', () => {
  const make = (name: string) => {
    const handlers: Record<string, any> = {};
    mockGestures[name] = handlers;
    const chain: any = {};
    for (const key of ['enabled', 'activeOffsetY', 'failOffsetX', 'maxDistance']) chain[key] = () => chain;
    for (const key of ['onBegin', 'onUpdate', 'onEnd', 'onFinalize']) chain[key] = (fn: any) => { handlers[key] = fn; return chain; };
    return chain;
  };
  return { Gesture: { Pan: () => make('pan'), Tap: () => make('tap'), Race: () => ({}) }, GestureDetector: ({ children }: any) => children };
});
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  const ease = () => (value: number) => value;
  return {
    __esModule: true, default: { View, Text },
    Easing: { out: ease, exp: ease, bezier: ease },
    ReduceMotion: { System: 'system' },
    useSharedValue: (value: any) => React.useRef({ value }).current,
    useAnimatedStyle: (fn: () => any) => fn(),
    useAnimatedReaction: () => {},
    cancelAnimation: () => {},
    withTiming: (value: any, _config: any, done?: (finished: boolean) => void) => {
      if (mockDeferTiming) mockTimingCompletion = done;
      else done?.(true);
      return value;
    },
  };
});

afterEach(() => {
  mockReducedMotion = true;
  mockDeferTiming = false;
  mockTimingCompletion = undefined;
});

test('a failed horizontal pan does not select a different row, while a tap can', () => {
  const onValueChange = jest.fn();
  render(<WheelPicker options={['one', 'two', 'three']} value="two" onValueChange={onValueChange} />);
  act(() => {
    mockGestures.pan.onBegin({});
    mockGestures.pan.onFinalize({}, false);
  });
  expect(onValueChange).not.toHaveBeenCalled();
  act(() => {
    mockGestures.pan.onBegin({});
    mockGestures.pan.onFinalize({}, false);
    mockGestures.tap.onEnd({ y: 0 }, true);
  });
  expect(onValueChange).toHaveBeenCalledWith('one');
});

test('clamps a settling wheel when its options shrink', () => {
  mockReducedMotion = false;
  mockDeferTiming = true;
  const onValueCommit = jest.fn();
  const view = render(<WheelPicker options={['1', '2', '3', '4']} value="2" onValueCommit={onValueCommit} />);
  act(() => {
    mockGestures.pan.onBegin({});
    mockGestures.pan.onEnd({ velocityY: -1000 }, true);
  });
  expect(mockTimingCompletion).toBeDefined();
  view.rerender(<WheelPicker options={['1', '2']} value="2" onValueCommit={onValueCommit} />);
  act(() => mockTimingCompletion?.(true));
  expect(onValueCommit).toHaveBeenCalledWith('2');
});
