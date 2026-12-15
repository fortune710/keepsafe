import React, { useEffect } from 'react';
import { Image } from 'expo-image';
import { type StyleProp, type ViewStyle } from 'react-native';
import { FriendAvatar } from '@/components/friends/friend-avatar';
import { getDefaultAvatarUrl } from '@/lib/utils';
import { useAuthContext } from '@/providers/auth-provider';

/** Preloads the signed-in user's portrait before the relevant screens mount. */
export function UserAvatarPreloader() {
  const { user, profile } = useAuthContext();
  const currentProfile = user && profile?.id === user.id ? profile : null;
  const uri = currentProfile?.avatar_url || (currentProfile ? getDefaultAvatarUrl(currentProfile.full_name || 'You') : null);
  useEffect(() => {
    if (!uri) return;
    void Image.prefetch(uri, 'memory-disk').catch(() => false);
  }, [uri]);
  return null;
}

/** Displays the signed-in user's cached portrait with a name-based fallback. */
export function UserAvatar({ style }: { style?: StyleProp<ViewStyle> }) {
  const { user, profile } = useAuthContext();
  const currentProfile = user && profile?.id === user.id ? profile : null;
  const name = currentProfile?.full_name || 'You';
  const uri = currentProfile?.avatar_url || getDefaultAvatarUrl(name);
  return <FriendAvatar key={user?.id ?? 'signed-out'} uri={uri} name={name} style={style} />;
}
