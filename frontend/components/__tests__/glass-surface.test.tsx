import React from 'react';
import { render } from '@testing-library/react-native';
import { Platform, Text, View } from 'react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { GlassSurface } from '../glass-surface';

jest.mock('expo-blur', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return { BlurView: ({ children, ...props }: React.ComponentProps<typeof View>) => (
    <MockView {...props} testID="blur">{children}</MockView>
  ) };
});

jest.mock('expo-glass-effect', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
  GlassView: ({ children, ...props }: React.ComponentProps<typeof View>) => (
    <MockView {...props} testID="glass">{children}</MockView>
  ),
  isGlassEffectAPIAvailable: jest.fn(() => true),
  isLiquidGlassAvailable: jest.fn(() => true),
  };
});

describe('GlassSurface', () => {
  const originalOS = Platform.OS;
  const originalVersion = Platform.Version;

  function setPlatform(os: string, version: string | number) {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
    Object.defineProperty(Platform, 'Version', { configurable: true, value: version });
  }

  afterEach(() => {
    setPlatform(originalOS, originalVersion);
    jest.clearAllMocks();
  });

  it.each([['ios', '25.7'], ['android', 26]])(
    'uses blur on %s version %s', (os, version) => {
      setPlatform(os, version);
      const screen = render(<GlassSurface intensity={70}><Text>Content</Text></GlassSurface>);
      expect(screen.getByTestId('blur').props.intensity).toBe(70);
      expect(screen.getByText('Content')).toBeTruthy();
      expect(screen.queryByTestId('glass')).toBeNull();
    },
  );

  it('uses native glass on supported iOS 26 and preserves children and appearance', () => {
    setPlatform('ios', '26.0');
    const screen = render(<GlassSurface tint="dark" intensity={70}><Text>Content</Text></GlassSurface>);
    expect(screen.getByTestId('glass').props.colorScheme).toBe('dark');
    expect(screen.getByText('Content')).toBeTruthy();
    expect(screen.queryByTestId('blur')).toBeNull();
  });

  it('uses blur if the iOS glass API is unavailable', () => {
    setPlatform('ios', '26.0');
    jest.mocked(isGlassEffectAPIAvailable).mockReturnValueOnce(false);
    const screen = render(<GlassSurface />);
    expect(screen.getByTestId('blur')).toBeTruthy();
  });

  it('uses blur if liquid glass is unavailable', () => {
    setPlatform('ios', '26.0');
    jest.mocked(isLiquidGlassAvailable).mockReturnValueOnce(false);
    const screen = render(<GlassSurface />);
    expect(screen.getByTestId('blur')).toBeTruthy();
  });
});
