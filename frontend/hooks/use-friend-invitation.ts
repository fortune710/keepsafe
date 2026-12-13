import { useCallback } from 'react';
import { ShareOptions } from '@/types/friends';
import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';
import NativeShare from 'react-native-share';
import { Asset } from 'expo-asset';
import { useAuthContext } from '@/providers/auth-provider';
import { generateDeepLinkUrl } from '@/lib/utils';

interface UseFriendInvitationResult {
  inviteLink: string;
  copyInviteLink: () => Promise<boolean>;
  shareInviteLink: (options?: Partial<ShareOptions>) => Promise<boolean>;
}

export function useFriendInvitation(): UseFriendInvitationResult {
  const { profile } = useAuthContext();
  const baseUrl = generateDeepLinkUrl();
  const inviteLink = `${baseUrl}/invite/${profile?.invite_code}`


  const copyInviteLink = useCallback(async (): Promise<boolean> => {
    if (!inviteLink) {
      return false;
    }

    try {
      await Clipboard.setStringAsync(inviteLink);
      return true;
    } catch (error) {
      console.error('Failed to copy invite link:', error);
      return false;
    }
  }, [inviteLink]);

  const shareInviteLink = useCallback(async (options?: Partial<ShareOptions>): Promise<boolean> => {
    if (!inviteLink) {
      return false;
    }

    const shareOptions: ShareOptions = {
      title: 'Join me on Keepsafe',
      message: 'I\'d love to share moments with you on Keepsafe! Join me using this link:',
      url: inviteLink,
      ...options,
    };

    try {
      const message = [shareOptions.title, shareOptions.message, shareOptions.url]
        .filter(Boolean)
        .join('\n\n');
      if (Platform.OS === 'ios') {
        const asset = Asset.fromModule(require('@/assets/images/icon.png'));
        await asset.downloadAsync();
        const icon = asset.localUri ?? asset.uri;
        const result = await NativeShare.open({
          failOnCancel: false,
          activityItemSources: [{
            placeholderItem: { type: 'text', content: message },
            item: { default: { type: 'text', content: message } },
            linkMetadata: { title: shareOptions.title, icon },
          }],
        });
        return !result.dismissedAction && result.success;
      }
      const result = await Share.share(
        { title: shareOptions.title, message },
        { subject: shareOptions.title },
      );

      return result.action !== Share.dismissedAction;
    } catch (error) {
      console.error('Failed to share invite link:', error);
      throw error;
    }
  }, [inviteLink]);


  return {
    inviteLink,
    copyInviteLink,
    shareInviteLink,
  };
}
