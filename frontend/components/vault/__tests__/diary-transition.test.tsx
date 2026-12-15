import React from 'react';
import { act, render } from '@testing-library/react-native';
import { DiaryTransitionProvider, useDiaryTransition } from '../diary-transition';

let current: ReturnType<typeof useDiaryTransition>;
let mockReducedMotion = false;
let mockCallbacks: ((finished: boolean) => void)[] = [];
let mockDurations: number[] = [];
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useReducedMotion: () => mockReducedMotion,
  runOnJS: (fn: (...args: any[]) => void) => fn,
  withTiming: (value: number, config: { duration: number }, callback: (finished: boolean) => void) => { mockDurations.push(config.duration); if (callback) mockCallbacks.push(callback); return value; },
}));
jest.mock('expo-image', () => ({ ImageBackground: () => null }));
jest.mock('../diary-cover-card', () => ({ DiaryCoverVisual: () => null }));
function Probe() { current = useDiaryTransition(); return null; }
const source = { x: 10, y: 20, width: 100, height: 150 };
function setup() { render(<DiaryTransitionProvider><Probe /></DiaryTransitionProvider>); }
beforeEach(() => { mockCallbacks = []; mockDurations = []; mockReducedMotion = false; jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 1; }); });
afterEach(() => jest.restoreAllMocks());

test('opens once when the matching diary is loaded', () => {
  setup();
  act(() => current!.begin({ diaryId: 'a', color: '#fff', source }));
  act(() => current!.contentReady('other'));
  expect(current!.phase).toBe('waiting');
  act(() => { current!.contentReady('a'); current!.contentReady('a'); });
  expect(current!.phase).toBe('opening');
  expect(mockCallbacks).toHaveLength(1);
  act(() => mockCallbacks[0](true));
  expect(current!.phase).toBe('open');
});

test('uses the registered diary ID after reorder and ignores duplicate close requests', async () => {
  setup();
  const first = jest.fn().mockResolvedValue(source);
  const selected = jest.fn().mockResolvedValue({ ...source, x: 140 });
  const complete = jest.fn();
  act(() => { current!.registerCover('a', first); current!.registerCover('b', selected); current!.begin({ diaryId: 'b', color: '#fff', source }); });
  act(() => current!.contentReady('b'));
  act(() => mockCallbacks[0](true));
  await act(async () => { expect(current!.close('b', complete)).toBe(true); expect(current!.close('b', complete)).toBe(true); await Promise.resolve(); });
  expect(selected).toHaveBeenCalledTimes(1);
  expect(first).not.toHaveBeenCalled();
  expect(mockCallbacks).toHaveLength(2);
  expect(complete).toHaveBeenCalledTimes(1);
  act(() => mockCallbacks[1](true));
  expect(complete).toHaveBeenCalledTimes(1);
});

test('falls back safely when the selected cover is missing', async () => {
  setup();
  const complete = jest.fn();
  act(() => current!.begin({ diaryId: 'missing', color: '#fff', source }));
  await act(async () => { expect(current!.close('missing', complete)).toBe(true); await Promise.resolve(); });
  act(() => mockCallbacks[0](true));
  expect(complete).toHaveBeenCalledTimes(1);
});

test('uses the short fade when reduced motion is enabled', async () => {
  mockReducedMotion = true;
  setup();
  act(() => current!.begin({ diaryId: 'a', color: '#fff', source }));
  act(() => current!.contentReady('a'));
  expect(mockDurations[0]).toBe(120);
  act(() => mockCallbacks[0](true));
  await act(async () => { current!.close('a', jest.fn()); await Promise.resolve(); });
  expect(mockDurations[1]).toBe(120);
});

test('cancelling a session prevents a late measurement from closing a later diary', async () => {
  setup();
  let finishMeasure: (value: typeof source) => void = () => {};
  const measured = new Promise<typeof source>(resolve => { finishMeasure = resolve; });
  const complete = jest.fn();
  act(() => { current!.registerCover('a', () => measured); current!.begin({ diaryId: 'a', color: '#fff', source }); });
  act(() => { current!.close('a', complete); current!.cancel(); current!.begin({ diaryId: 'b', color: '#000', source }); });
  await act(async () => { finishMeasure(source); await Promise.resolve(); });
  expect(complete).not.toHaveBeenCalled();
  expect(current!.session?.diaryId).toBe('b');
});

test('ignores a second open request while a transition is active', () => {
  setup();
  act(() => {
    expect(current!.begin({ diaryId: 'a', color: '#fff', source })).toBe(true);
    expect(current!.begin({ diaryId: 'b', color: '#000', source })).toBe(false);
  });
  expect(current!.session?.diaryId).toBe('a');
});
