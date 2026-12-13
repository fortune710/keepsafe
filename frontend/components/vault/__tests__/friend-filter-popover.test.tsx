import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import FriendFilterPopover from '../friend-filter-popover';

jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: ({ visible, children }: any) => visible ? children : null }));
jest.mock('lucide-react-native', () => ({ Check: () => null, Users: () => null }));

const options = [
  { id: '1', label: 'Alex Rivers', username: 'alex.rivers', avatarUrl: 'https://example.com/avatar.png' },
  { id: '2', label: 'Sam', username: '', avatarUrl: 'https://example.com/other.png' },
];

test('shows friend names and usernames, and selects a friend', () => {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const screen = render(<FriendFilterPopover isVisible onClose={onClose} options={options} onSelect={onSelect} />);
  expect(screen.getByText('Alex Rivers')).toBeTruthy();
  expect(screen.getByText('alex.rivers')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'All friends' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByRole('radio', { name: 'Alex Rivers, alex.rivers' }));
  expect(onSelect).toHaveBeenCalledWith('1');
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('shows the selected friend and clears it with All friends', () => {
  const onSelect = jest.fn();
  const screen = render(<FriendFilterPopover isVisible onClose={jest.fn()} options={options} selectedFriendId="2" onSelect={onSelect} />);
  expect(screen.getByRole('radio', { name: 'Sam' }).props.accessibilityState.selected).toBe(true);
  fireEvent.press(screen.getByRole('radio', { name: 'All friends' }));
  expect(onSelect).toHaveBeenCalledWith(undefined);
});
