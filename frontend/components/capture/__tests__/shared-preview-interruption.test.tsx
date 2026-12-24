import React from 'react';
import { act, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SharedPreviewProvider, useSharedPreviewLayer } from '../shared-preview-layer';
import { withTiming } from 'react-native-reanimated';

jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock');
  const React = require('react');
  return { ...mock, useSharedValue: (value: unknown) => React.useRef({ value }).current, withDelay: (_delay: number, animation: number) => animation, withTiming: jest.fn((value: number) => value) };
});

function setup() {
  let layer: ReturnType<typeof useSharedPreviewLayer> = null;
  function Consumer() { layer = useSharedPreviewLayer(); return null; }
  const screen = render(<SharedPreviewProvider><Consumer /></SharedPreviewProvider>);
  act(() => layer!.setSource({ x: 0, y: 0, width: 300, height: 500 }));
  return { screen, getLayer: () => layer! };
}

beforeEach(() => jest.clearAllMocks());

test('an interrupted prepare restores the capture controls', async () => {
  const { getLayer, screen } = setup();
  let finish!: (finished: boolean) => void;
  (withTiming as jest.Mock).mockImplementationOnce((value, _config, callback) => { finish = callback; return value; });
  let pending!: Promise<boolean>;
  act(() => { pending = getLayer().prepare(); });
  await act(async () => { finish(false); expect(await pending).toBe(false); });
  expect(getLayer().transitioning).toBe(false);
  expect(getLayer().chromeOpacity.value).toBe(1);
  expect(screen.getByTestId('shared-capture-preview').props.pointerEvents).toBe('box-none');
});

test('a stale interrupted prepare cannot reset a newer transition', async () => {
  const { getLayer } = setup();
  const callbacks: ((finished: boolean) => void)[] = [];
  (withTiming as jest.Mock).mockImplementation((value, _config, callback) => { if (callback) callbacks.push(callback); return value; });
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  act(() => { first = getLayer().prepare(); second = getLayer().prepare(); });
  await act(async () => { callbacks[0](false); expect(await first).toBe(false); });
  expect(getLayer().transitioning).toBe(true);
  await act(async () => { callbacks[1](true); expect(await second).toBe(true); });
  expect(getLayer().transitioning).toBe(true);
});

test('a hide completion queued before reset cannot disable preview interaction', () => {
  const { getLayer, screen } = setup();
  let hideFinished!: (finished: boolean) => void;
  (withTiming as jest.Mock).mockImplementationOnce((value, _config, callback) => { hideFinished = callback; return value; });
  act(() => getLayer().hide());
  act(() => getLayer().reset());
  act(() => hideFinished(true));
  const preview = screen.getByTestId('shared-capture-preview', { includeHiddenElements: true });
  expect(preview.props.pointerEvents).toBe('box-none');
  expect(StyleSheet.flatten(preview.props.style).opacity).toBe(1);
  expect(getLayer().chromeOpacity.value).toBe(1);
});

test('a settle completion queued before reset cannot hide the restored preview', () => {
  const { getLayer, screen } = setup();
  let settleFinished!: (finished: boolean) => void;
  (withTiming as jest.Mock).mockImplementation((value, config, callback) => {
    if (config?.duration === 180 && callback) settleFinished = callback;
    return value;
  });
  act(() => getLayer().animateTo({ x: 10, y: 10, width: 100, height: 100 }, jest.fn()));
  act(() => getLayer().settleAt({ x: 20, y: 30, width: 100, height: 100 }, () => getLayer().hide()));
  act(() => getLayer().reset());
  act(() => settleFinished(true));
  const preview = screen.getByTestId('shared-capture-preview', { includeHiddenElements: true });
  expect(StyleSheet.flatten(preview.props.style).opacity).toBe(1);
  expect(getLayer().chromeOpacity.value).toBe(1);
});
