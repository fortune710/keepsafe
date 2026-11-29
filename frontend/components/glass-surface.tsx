import React from 'react';
import { BlurView, type BlurViewProps } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform } from 'react-native';

/** Native glass where available, with the existing blur on other platforms. */
export function GlassSurface(props: BlurViewProps) {
  if (
    Platform.OS !== 'ios' ||
    !(parseInt(String(Platform.Version), 10) >= 26) ||
    !isGlassEffectAPIAvailable() ||
    !isLiquidGlassAvailable()
  ) {
    return <BlurView {...props} />;
  }

  const { tint, intensity, blurTarget, blurReductionFactor, blurMethod, experimentalBlurMethod, ...viewProps } = props;
  const colorScheme = tint === 'dark' || tint?.endsWith('Dark')
    ? 'dark'
    : tint === 'light' || tint === 'extraLight' || tint?.endsWith('Light')
      ? 'light'
      : 'auto';

  return <GlassView {...viewProps} colorScheme={colorScheme} />;
}
