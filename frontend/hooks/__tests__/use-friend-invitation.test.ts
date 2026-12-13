import { act, renderHook } from '@testing-library/react-native';
import { Share } from 'react-native';
import { useFriendInvitation } from '../use-friend-invitation';

jest.mock('@/providers/auth-provider', () => ({ useAuthContext: () => ({ profile: { invite_code: 'ABC123' } }) }));
jest.mock('@/lib/utils', () => ({ generateDeepLinkUrl: () => 'https://example.test' }));

test('shares the invitation title, description, and link together on Android', async () => {
  jest.replaceProperty(require('react-native').Platform, 'OS', 'android');
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
  const { result } = renderHook(() => useFriendInvitation());
  await act(async () => { await result.current.shareInviteLink(); });
  expect(share).toHaveBeenCalledWith(
    {
      title: 'Join me on Keepsafe',
      message: "Join me on Keepsafe\n\nI'd love to share moments with you on Keepsafe! Join me using this link:\n\nhttps://example.test/invite/ABC123",
    },
    { subject: 'Join me on Keepsafe' },
  );
  jest.restoreAllMocks();
});

test('includes the app logo in the iOS share preview while preserving the invitation text', async () => {
  const { Platform } = require('react-native');
  const share = require('react-native-share').default;
  jest.replaceProperty(Platform, 'OS', 'ios');
  share.open.mockResolvedValue({ success: true });
  jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
  const { result } = renderHook(() => useFriendInvitation());
  await act(async () => { await result.current.shareInviteLink(); });
  expect(share.open).toHaveBeenCalledWith(expect.objectContaining({
    activityItemSources: expect.arrayContaining([expect.objectContaining({
      linkMetadata: expect.objectContaining({ title: 'Join me on Keepsafe', icon: 'file:///icon.png' }),
      item: { default: { type: 'text', content: expect.stringContaining('https://example.test/invite/ABC123') } },
    })]),
  }));
  jest.restoreAllMocks();
});

jest.mock('react-native-share', () => ({ __esModule: true, default: { open: jest.fn() } }), { virtual: true });

jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ uri: 'file:///icon.png', localUri: 'file:///icon.png', downloadAsync: jest.fn().mockResolvedValue(undefined) }) } }));
