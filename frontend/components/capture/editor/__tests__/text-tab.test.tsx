import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Keyboard, StyleSheet } from 'react-native';
import TextTab from '../text-tab';

jest.mock('@/src/components/tabs', () => {
  const React = require('react');
  const { Pressable, View } = require('react-native');
  const Context = React.createContext(() => {});
  return {
    Tabs: ({ children, onValueChange }: any) => <Context.Provider value={onValueChange}>{children}</Context.Provider>,
    TabsList: ({ children }: any) => <View>{children}</View>,
    TabsTrigger: ({ value, accessibilityLabel }: any) => {
      const select = React.useContext(Context);
      return <Pressable accessibilityRole="tab" accessibilityLabel={accessibilityLabel} onPress={() => select(value)} />;
    },
  };
});
jest.mock('@/src/components/color-picker', () => {
  const { Pressable, Text, View } = require('react-native');
  return {
    ColorPicker: ({ children, value, onValueChange }: any) => <View><Text>{value}</Text><Pressable accessibilityLabel="Choose red" onPress={() => onValueChange?.('#FF0000')} />{children}</View>,
    ColorPickerArea: () => null, ColorPickerHue: () => null, ColorPickerHexInput: () => null,
    ColorPickerSwatch: () => null, ColorPickerPresets: ({ children }: any) => children, ColorPickerPreset: () => null,
  };
});
jest.mock('../font-style-selector', () => () => null);

test('lets the user dismiss the text keyboard and select colors independently', () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  const onColorChange = jest.fn();
  const onBackgroundColorChange = jest.fn();
  const screen = render(<TextTab textInput="Hello" onTextChange={jest.fn()} selectedColor="#FFFFFF" onColorChange={onColorChange} selectedFont="Figtree-Regular" onFontChange={jest.fn()} selectedBackgroundColor="#000000" onBackgroundColorChange={onBackgroundColorChange} />);
  expect(screen.queryByLabelText('Done editing text')).toBeNull();
  fireEvent(screen.getByLabelText('Text'), 'focus');
  fireEvent.press(screen.getByLabelText('Done editing text'));
  expect(dismiss).toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Text color'));
  expect(screen.getByText('#FFFFFF')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Choose red'));
  expect(onColorChange).toHaveBeenCalledWith('#FF0000');
  expect(onBackgroundColorChange).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Background color'));
  expect(screen.getByText('#000000')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Choose red'));
  expect(onBackgroundColorChange).toHaveBeenCalledWith('#FF0000');
  dismiss.mockRestore();
});

test('uses the measured color picker height for every tab without stretching the text input', () => {
  const screen = render(<TextTab textInput="Hello" onTextChange={jest.fn()} selectedColor="#FFFFFF" onColorChange={jest.fn()} selectedFont="Figtree-Regular" onFontChange={jest.fn()} />);
  fireEvent(screen.getByTestId('color-height-measurement', { includeHiddenElements: true }), 'layout', { nativeEvent: { layout: { height: 300 } } });
  const height = screen.getByTestId('editor-tab-content').props.style.height;
  expect(height).toBe(300);
  expect(StyleSheet.flatten(screen.getByLabelText('Text').props.style)).toMatchObject({ minHeight: 100, maxHeight: expect.any(Number) });
  for (const tab of ['Text color', 'Background color', 'Font', 'Edit text']) {
    fireEvent.press(screen.getByLabelText(tab));
    expect(screen.getByTestId('editor-tab-content').props.style.height).toBe(height);
  }
});
