import { act, renderHook } from '@testing-library/react-native';
import { usePresence, type PresenceItem } from '../use-presence';

test('removes an exiting item with an empty key', () => {
  jest.useFakeTimers();
  try {
    const { result, rerender } = renderHook<PresenceItem<string>[], { keyValue: string }>(
      ({ keyValue }) => usePresence(keyValue, keyValue, () => 100),
      { initialProps: { keyValue: '' } },
    );
    rerender({ keyValue: 'next' });
    expect(result.current.map((item) => item.key)).toEqual(['', 'next']);
    act(() => jest.advanceTimersByTime(100));
    expect(result.current.map((item) => item.key)).toEqual(['next']);
  } finally {
    jest.useRealTimers();
  }
});
