
import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import CaptureScreen from '../index';
import { useMonthlyDump } from '@/hooks/use-monthly-dump';
import { useAuthContext } from '@/providers/auth-provider';
import { useCameraPermissions } from 'expo-camera';
import { AppState, Linking } from 'react-native';

// Mock dependencies
jest.mock('@/hooks/use-monthly-dump');
jest.mock('@/providers/auth-provider');
jest.mock('@/providers/save-lock-provider', () => ({
  SaveLockProvider: ({ children }: any) => children,
  useSaveLock: () => ({ 
    unlockSave: jest.fn(), 
    isSaveLocked: false 
  }),
}));
jest.mock('expo-camera', () => ({
  useCameraPermissions: jest.fn(),
  CameraView: () => null,
}));
jest.mock('@/hooks/use-responsive', () => ({
  useResponsive: () => ({
    minTouchTarget: 44,
    contentPadding: 20,
    maxContentWidth: 600,
  }),
}));
jest.mock('@/hooks/use-timezone', () => ({
  useTimezone: () => ({
    convertToLocalTimezone: (d: any) => d,
  }),
}));
jest.mock('@/hooks/use-media-capture', () => ({
  useMediaCapture: () => ({
    isCapturing: false,
    recordingDuration: 0,
    clearCapture: jest.fn(),
  }),
}));
jest.mock('@/providers/capture-provider', () => ({ useCaptureContext: () => ({ setPendingLocationAttachment: jest.fn() }) }));
jest.mock('@/hooks/use-vault-preloader', () => ({
  useVaultPreloader: jest.fn(),
}));
jest.mock('@/hooks/phone-number/use-manage-phone-sheet', () => ({
  useManagePhoneSheet: () => ({
    showPhoneSheet: false,
    setShowPhoneSheet: jest.fn(),
  }),
}));
jest.mock('@/hooks/capture/use-camera-control', () => ({
  useCameraControl: () => ({
    facing: 'back',
    toggleCameraFacing: jest.fn(),
    cameraRef: { current: null },
  }),
}));
jest.mock('@/hooks/capture/use-video-capture', () => ({
  useVideoCapture: () => ({
    isVideoRecording: false,
    videoDuration: 0,
    onCameraReady: jest.fn(),
  }),
}));
jest.mock('@/hooks/capture/use-photo-capture', () => ({
  usePhotoCapture: () => ({
    takePicture: jest.fn(),
  }),
}));
jest.mock('@/hooks/capture/use-audio-capture', () => ({
  useAudioCapture: () => ({
    toggleRecording: jest.fn(),
  }),
}));
jest.mock('@/hooks/capture/use-media-upload', () => ({
  useMediaUpload: () => ({
    handleUpload: jest.fn(),
  }),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: any) => cb(),
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn() }),
}));

// Mock sub-components to avoid rendering issues
jest.mock('@/components/capture/capture-mode-selector', () => ({
  __esModule: true,
  CaptureModeSelector: () => null,
}));
jest.mock('@/components/capture/media-display', () => ({
  __esModule: true,
  MediaDisplay: () => null,
}));
jest.mock('@/components/capture/capture-actions', () => ({
  __esModule: true,
  CaptureActions: () => null,
}));
jest.mock('@/components/phone-number-bottom-sheet', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/monthly-dumps/monthly-dump-banner', () => {
    const React = require('react');
    const { View } = require('react-native');
    return {
        __esModule: true,
        default: () => <View testID="monthly-dump-banner" />,
    };
});
jest.mock('react-native-safe-area-context', () => ({
    SafeAreaView: ({ children }: any) => children,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('CaptureScreen - Monthly Dump Banner Visibility', () => {
  beforeEach(() => {
    (useCameraPermissions as jest.Mock).mockReturnValue([{ granted: true }, jest.fn()]);
    (useAuthContext as jest.Mock).mockReturnValue({ profile: { full_name: 'Test User' } });
  });

  it('does not show the recap chip when no dump is ready and it is not recap season', () => {
    (useMonthlyDump as jest.Mock).mockReturnValue({
      month: null,
      hasDump: false,
      isEnabled: false,
      isLoading: false,
    });

    const { queryByText } = render(<CaptureScreen />);
    
    // Header should not contain recap text
    expect(queryByText(/Recap/)).toBeNull();
  });

  it('shows an inline camera permission state and requests access directly', () => {
    const requestPermission = jest.fn();
    (useCameraPermissions as jest.Mock).mockReturnValue([{ granted: false, canAskAgain: true }, requestPermission]);
    (useMonthlyDump as jest.Mock).mockReturnValue({ month: null, hasDump: false, isEnabled: false });
    const screen = render(<CaptureScreen />);
    expect(screen.getByText('Camera access is off')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Allow camera access' }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Not now')).toBeNull();
  });

  it('opens system settings if camera permission cannot be requested again', () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    (useCameraPermissions as jest.Mock).mockReturnValue([{ granted: false, canAskAgain: false }, jest.fn()]);
    (useMonthlyDump as jest.Mock).mockReturnValue({ month: null, hasDump: false, isEnabled: false });
    const screen = render(<CaptureScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    openSettings.mockRestore();
  });

  it('refreshes camera permission after returning from settings and removes the listener', async () => {
    const refresh = jest.fn().mockResolvedValue({ granted: true });
    const remove = jest.fn();
    let onChange: ((state: string) => void) | undefined;
    const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => {
      onChange = callback as (state: string) => void;
      return { remove };
    });
    (useCameraPermissions as jest.Mock).mockReturnValue([{ granted: false, canAskAgain: false }, jest.fn(), refresh]);
    (useMonthlyDump as jest.Mock).mockReturnValue({ month: null, hasDump: false, isEnabled: false });
    const screen = render(<CaptureScreen />);
    await act(async () => { onChange?.('background'); onChange?.('active'); });
    expect(refresh).toHaveBeenCalledTimes(1);
    screen.unmount();
    expect(remove).toHaveBeenCalled();
    listener.mockRestore();
  });

  it('shows the recap chip when a dump is ready', () => {
    (useMonthlyDump as jest.Mock).mockReturnValue({
      month: '2026-04',
      hasDump: true,
      isEnabled: true,
      isLoading: false,
    });

    const { getByText } = render(<CaptureScreen />);
    
    expect(getByText('April Recap')).toBeTruthy();
  });

  it('toggles the banner when the date/chip is pressed', async () => {
    (useMonthlyDump as jest.Mock).mockReturnValue({
      month: '2026-04',
      hasDump: true,
      isEnabled: true,
      isLoading: false,
    });

    const { getByTestId, getByText, queryByText } = render(<CaptureScreen />);
    
    // The banner container itself should have pointerEvents="none" initially
    // and opacity 0 (though opacity is harder to check in plain RNTL without getting styles).
    // We can check if the Banner component is rendered.
    expect(getByTestId('monthly-dump-banner')).toBeTruthy();

    const trigger = getByText('April Recap');
    
    // Toggle ON
    await act(async () => {
      fireEvent.press(trigger);
    });

    expect(queryByText('April Recap')).toBeNull();
  });
});
