import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { CountryPickerModal } from '../country-picker-modal';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('lucide-react-native', () => ({ Search: () => null }));
jest.mock('@/components/replay-screen-shield', () => ({ ReplayScreenShield: ({ children }: any) => children }));
jest.mock('@/src/components/bottom-sheet', () => {
  const { View, Text, ScrollView } = require('react-native');
  return {
    BottomSheet: ({ open, children }: any) => open ? <View>{children}</View> : null,
    BottomSheetHeader: ({ title }: any) => <Text>{title}</Text>,
    BottomSheetScrollView: ScrollView,
  };
});

test('filters countries and selects the chosen result before closing', () => {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const screen = render(<CountryPickerModal visible onClose={onClose} onSelect={onSelect} selectedCountryIso="US" />);
  fireEvent.changeText(screen.getByLabelText('Search country or code'), 'ghana');
  expect(screen.getByText('Ghana')).toBeTruthy();
  expect(screen.queryByText('United States')).toBeNull();
  fireEvent.press(screen.getByLabelText(/Ghana/));
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ghana', iso: 'GH' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('keeps the sheet hidden when closed', () => {
  const screen = render(<CountryPickerModal visible={false} onClose={jest.fn()} onSelect={jest.fn()} />);
  expect(screen.queryByText('Select Country')).toBeNull();
});
