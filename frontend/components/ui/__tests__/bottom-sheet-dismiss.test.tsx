import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Modal, Platform, Text, View } from 'react-native';
import { BottomSheet } from '../bottom-sheet';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('uniwind', () => ({ useResolveClassNames: () => ({ color: '#333' }) }));
jest.mock('@/src/hooks/use-reduced-motion', () => ({ useReducedMotionPreference: () => false }));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...args: any[]) => void, ...args: any[]) => fn(...args) }));
jest.mock('react-native-gesture-handler', () => {
  const chain: any = {};
  for (const method of ['enabled', 'activeOffsetY', 'failOffsetX', 'onUpdate', 'onEnd']) chain[method] = () => chain;
  return { Gesture: { Pan: () => chain }, GestureDetector: ({ children }: any) => children, GestureHandlerRootView: ({ children }: any) => children };
});
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const easing = () => () => 0;
  return {
    __esModule: true, default: { View },
    Easing: { bezier: easing }, ReduceMotion: { System: 'system' },
    useSharedValue: (value: number) => ({ value }), useAnimatedStyle: (fn: () => object) => fn(),
    useAnimatedKeyboard: () => ({ height: { value: 0 } }),
    withSpring: (value: number) => value,
    withTiming: (value: number, _options: object, callback?: (done: boolean) => void) => { callback?.(true); return value; },
  };
});

function measure(screen: ReturnType<typeof render>) {
  const layer = screen.UNSAFE_getAllByType(View).find((element) => typeof element.props.onLayout === 'function');
  if (!layer) throw new Error('Sheet measurement view was not rendered');
  fireEvent(layer, 'layout', { nativeEvent: { layout: { height: 200 } } });
}

test('reports iOS dismissal after native modal dismissal', () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  try {
    const onDismiss = jest.fn();
    const screen = render(<BottomSheet visible onClose={jest.fn()} onDismiss={onDismiss}><Text>Sheet</Text></BottomSheet>);
    measure(screen);
    screen.rerender(<BottomSheet visible={false} onClose={jest.fn()} onDismiss={onDismiss}><Text>Sheet</Text></BottomSheet>);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent(screen.UNSAFE_getByType(Modal), 'dismiss');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  } finally { Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true }); }
});

test('reports Android dismissal after the overlay is removed', () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  let nextFrame: FrameRequestCallback | undefined;
  const frameSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => { nextFrame = callback; return 1; });
  const cancelSpy = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
  try {
    const onDismiss = jest.fn();
    const screen = render(<BottomSheet visible onClose={jest.fn()} onDismiss={onDismiss}><Text>Sheet</Text></BottomSheet>);
    measure(screen);
    screen.rerender(<BottomSheet visible={false} onClose={jest.fn()} onDismiss={onDismiss}><Text>Sheet</Text></BottomSheet>);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(nextFrame).toBeDefined();
    act(() => nextFrame?.(0));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  } finally {
    frameSpy.mockRestore(); cancelSpy.mockRestore();
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  }
});
