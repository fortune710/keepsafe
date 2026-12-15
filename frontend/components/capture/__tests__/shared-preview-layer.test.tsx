import React from 'react';
import { act, render } from '@testing-library/react-native';
import { SharedPreviewProvider, useSharedPreviewLayer } from '../shared-preview-layer';
import { withDelay, withTiming } from 'react-native-reanimated';

jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock');
  return { ...mock, withDelay: jest.fn((_delay: number, animation: number) => animation), withTiming: jest.fn((value: number, _config: unknown, done?: (finished: boolean) => void) => { done?.(true); return value; }) };
});

test('animates between measured bounds and returns to the source', () => {
  let layer: ReturnType<typeof useSharedPreviewLayer> = null;
  function Consumer() { layer = useSharedPreviewLayer(); return null; }
  render(<SharedPreviewProvider><Consumer /></SharedPreviewProvider>);
  const complete = jest.fn();
  const animateBeforeSourceWasMeasured = layer!.animateTo;
  expect(animateBeforeSourceWasMeasured({ x: 10, y: 20, width: 100, height: 100 }, complete)).toBe(false);
  act(() => layer!.setSource({ x: 0, y: 0, width: 300, height: 500 }));
  act(() => { expect(animateBeforeSourceWasMeasured({ x: 10, y: 20, width: 100, height: 100 }, complete)).toBe(true); });
  expect(withTiming).toHaveBeenCalledWith(0, { duration: 60 });
  expect(withDelay).toHaveBeenCalledWith(60, expect.anything());
  expect(complete).toHaveBeenCalledTimes(1);
  act(() => { expect(layer!.settleAt({ x: 10, y: 40, width: 100, height: 100 }, complete)).toBe(true); });
  expect(withTiming).toHaveBeenCalledWith(expect.any(Number), expect.objectContaining({ duration: 180 }), expect.any(Function));
  expect(complete).toHaveBeenCalledTimes(2);
  act(() => { expect(layer!.animateBack(complete)).toBe(true); });
  expect(complete).toHaveBeenCalledTimes(3);
});

test('prepares the controls before starting the preview motion', async () => {
  let layer: ReturnType<typeof useSharedPreviewLayer> = null;
  function Consumer() { layer = useSharedPreviewLayer(); return null; }
  render(<SharedPreviewProvider><Consumer /></SharedPreviewProvider>);
  act(() => layer!.setSource({ x: 0, y: 0, width: 300, height: 500 }));
  await act(async () => { expect(await layer!.prepare()).toBe(true); });
  expect(layer!.transitioning).toBe(true);
  act(() => { layer!.animateTo({ x: 10, y: 20, width: 100, height: 100 }, jest.fn()); });
  expect(withDelay).toHaveBeenLastCalledWith(0, expect.anything());
});

test('passes background touches through while idle and disables preview controls during transition', async () => {
  let layer: ReturnType<typeof useSharedPreviewLayer> = null;
  function Consumer() { layer = useSharedPreviewLayer(); return null; }
  const screen = render(<SharedPreviewProvider><Consumer /></SharedPreviewProvider>);
  act(() => layer!.setSource({ x: 0, y: 0, width: 300, height: 500 }));
  expect(screen.getByTestId('shared-capture-preview').props.pointerEvents).toBe('box-none');
  await act(async () => { await layer!.prepare(); });
  expect(screen.getByTestId('shared-capture-preview', { includeHiddenElements: true }).props.pointerEvents).toBe('none');
});
