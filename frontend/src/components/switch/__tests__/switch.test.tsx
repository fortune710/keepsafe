import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Switch } from '../switch';

jest.mock('@/src/hooks/use-reduced-motion', () => ({ useReducedMotionPreference: () => true }));
jest.mock('uniwind', () => ({ useResolveClassNames: (name: string) => ({ backgroundColor: name === 'bg-primary' ? '#8B5CF6' : '#E5E7EB' }) }));

test('reports and toggles the controlled state', () => {
  const onCheckedChange = jest.fn();
  const screen = render(<Switch accessibilityLabel="Privacy" checked={false} onCheckedChange={onCheckedChange} />);
  const toggle = screen.getByRole('switch', { name: 'Privacy' });
  expect(toggle.props.accessibilityState.checked).toBe(false);
  fireEvent.press(toggle);
  expect(onCheckedChange).toHaveBeenCalledWith(true);
  screen.rerender(<Switch accessibilityLabel="Privacy" checked onCheckedChange={onCheckedChange} />);
  expect(screen.getByRole('switch', { name: 'Privacy' }).props.accessibilityState.checked).toBe(true);
});

test('reports disabled state and ignores presses', () => {
  const onCheckedChange = jest.fn();
  const screen = render(<Switch accessibilityLabel="Privacy" checked={false} disabled onCheckedChange={onCheckedChange} />);
  const toggle = screen.getByRole('switch', { name: 'Privacy' });
  expect(toggle.props.accessibilityState.disabled).toBe(true);
  fireEvent.press(toggle);
  expect(onCheckedChange).not.toHaveBeenCalled();
});
