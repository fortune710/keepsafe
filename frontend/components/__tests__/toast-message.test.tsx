import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Button } from 'react-native';
import { ToastProvider, useToastContext } from '@/providers/toast-provider';
import { toast, toastStore } from '@/src/components/toast/toast-store';

jest.mock('@/src/components/toast/toaster', () => ({ Toaster: () => null }));

function Trigger() {
  const { showToast, hideToast } = useToastContext();
  return <>
    <Button title="Success" onPress={() => showToast('Saved.', 'success')} />
    <Button title="Error" onPress={() => showToast('Try again.', 'error', 1000, 'Upload failed')} />
    <Button title="Dismiss" onPress={() => hideToast(toastStore.getSnapshot()[0].id)} />
  </>;
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => {
  for (const item of toastStore.getSnapshot()) toastStore.remove(item.id);
  jest.useRealTimers();
});

test('preserves success defaults and the three-second duration', () => {
  const screen = render(<ToastProvider><Trigger /></ToastProvider>);
  fireEvent.press(screen.getByText('Success'));
  expect(toastStore.getSnapshot()[0]).toMatchObject({ title: 'Success', description: 'Saved.', status: 'success', duration: 3000 });
  act(() => jest.advanceTimersByTime(3000));
  expect(toastStore.getSnapshot()[0].dismissed).toBe(true);
});

test('preserves custom error title and duration and supports consecutive toasts', () => {
  const screen = render(<ToastProvider><Trigger /></ToastProvider>);
  fireEvent.press(screen.getByText('Success'));
  fireEvent.press(screen.getByText('Error'));
  expect(toastStore.getSnapshot()).toHaveLength(2);
  expect(toastStore.getSnapshot()[1]).toMatchObject({ title: 'Upload failed', description: 'Try again.', status: 'error', duration: 1000 });
  act(() => jest.advanceTimersByTime(1000));
  expect(toastStore.getSnapshot()[1].dismissed).toBe(true);
  expect(toastStore.getSnapshot()[0].dismissed).toBe(false);
  fireEvent.press(screen.getByText('Dismiss'));
  expect(toastStore.getSnapshot()[0].dismissed).toBe(true);
});

test('dismisses an empty ID without dismissing other toasts', () => {
  act(() => {
    toast('First', { id: '', duration: 0 });
    toast('Second', { id: 'other', duration: 0 });
    toast.dismiss('');
  });
  expect(toastStore.getSnapshot()).toEqual([
    expect.objectContaining({ id: '', dismissed: true }),
    expect.objectContaining({ id: 'other', dismissed: false }),
  ]);
});
