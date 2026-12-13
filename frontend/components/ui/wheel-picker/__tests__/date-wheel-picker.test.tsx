import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { DateWheelPicker } from '../date-wheel-picker';

jest.mock('../wheel-picker', () => ({
  WheelPicker: ({ accessibilityLabel, options, onValueChange }: any) => {
    const { Text, View } = require('react-native');
    return <View>{options.map((option: any) => {
      const value = typeof option === 'string' ? option : option.value;
      return <Text key={value} onPress={() => onValueChange(value)}>{accessibilityLabel}:{value}</Text>;
    })}</View>;
  },
}));

test('clamps the selected day when changing month or leap year', () => {
  function Example() {
    const [date, setDate] = useState(new Date(2024, 0, 31, 12));
    return <DateWheelPicker value={date} onValueChange={setDate} minYear={2023} maxYear={2024} />;
  }
  const screen = render(<Example />);
  fireEvent.press(screen.getByText('Month:1'));
  expect(screen.queryByText('Day:30')).toBeNull();
  expect(screen.getByText('Day:29')).toBeTruthy();
  fireEvent.press(screen.getByText('Year:2023'));
  expect(screen.queryByText('Day:29')).toBeNull();
  expect(screen.getByText('Day:28')).toBeTruthy();
});
