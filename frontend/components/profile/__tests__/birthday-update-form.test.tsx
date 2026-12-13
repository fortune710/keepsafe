import React, { createRef } from 'react';
import { act, render } from '@testing-library/react-native';
import { BirthdayUpdateForm } from '../birthday-update-form';
import type { UpdateFormHandle } from '../form-handle';

const mockUpdateProfile = jest.fn();
let mockPickerProps: any;
jest.mock('@/hooks/use-profile-operations', () => ({
  useProfileOperations: () => ({ updateProfile: mockUpdateProfile, isLoading: false }),
}));
jest.mock('@/components/ui/wheel-picker', () => ({
  DateWheelPicker: (props: any) => { mockPickerProps = props; return null; },
}));

beforeEach(() => {
  mockUpdateProfile.mockReset().mockResolvedValue({ success: true, message: 'Saved' });
});

test('initializes an older date and saves the selected local calendar date', async () => {
  const ref = createRef<UpdateFormHandle>();
  const onClose = jest.fn();
  const onSuccess = jest.fn();
  render(<BirthdayUpdateForm ref={ref} currentValue="1901-02-03" onClose={onClose} onSuccess={onSuccess} />);
  expect(mockPickerProps.value.getFullYear()).toBe(1901);
  expect(mockPickerProps.minYear).toBe(1901);
  act(() => mockPickerProps.onValueChange(new Date(2000, 1, 29, 12)));
  await act(async () => { await ref.current?.save(); });
  expect(mockUpdateProfile).toHaveBeenCalledWith({ birthday: '2000-02-29' });
  expect(onSuccess).toHaveBeenCalledWith('Saved');
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('defaults to today and reports a failed save without closing', async () => {
  const ref = createRef<UpdateFormHandle>();
  const onClose = jest.fn();
  const onError = jest.fn();
  mockUpdateProfile.mockResolvedValue({ success: false, message: 'Failed' });
  const today = new Date();
  render(<BirthdayUpdateForm ref={ref} currentValue="" onClose={onClose} onError={onError} />);
  expect(mockPickerProps.value.toDateString()).toBe(today.toDateString());
  expect(mockPickerProps.minYear).toBe(today.getFullYear() - 80);
  expect(mockPickerProps.maxYear).toBe(today.getFullYear());
  await act(async () => { await ref.current?.save(); });
  expect(onError).toHaveBeenCalledWith('Failed');
  expect(onClose).not.toHaveBeenCalled();
});

test('includes an existing future year in the wheel range', () => {
  const futureYear = new Date().getFullYear() + 4;
  render(<BirthdayUpdateForm currentValue={`${futureYear}-06-15`} onClose={jest.fn()} />);
  expect(mockPickerProps.maxYear).toBe(futureYear);
  expect(mockPickerProps.value.getFullYear()).toBe(futureYear);
});
