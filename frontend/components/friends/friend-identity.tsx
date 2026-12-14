import React, { type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FriendAvatar } from './friend-avatar';
import { moderateScale } from 'react-native-size-matters';
import { Colors } from '@/lib/constants';

/** The avatar, name and username used in friend list rows. */
export function FriendIdentity({ name, username, avatarUrl, previousAvatarUrl, avatarIcon }: { name: string; username?: string; avatarUrl?: string; previousAvatarUrl?: string; avatarIcon?: ReactNode }) {
  return (
    <View style={styles.container}>
      <View style={styles.avatarContainer}>
        {avatarUrl ? <FriendAvatar uri={avatarUrl} previousUri={previousAvatarUrl} name={name} /> : <View style={styles.iconAvatar}>{avatarIcon}</View>}
      </View>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {username ? <Text style={styles.username} numberOfLines={1}>{username}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  avatarContainer: { marginRight: 16 },
  iconAvatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F9' },
  info: { flex: 1 },
  name: { fontSize: moderateScale(14), fontFamily: 'Figtree-Bold', fontWeight: '600', color: '#1E293B', marginBottom: 2 },
  username: { fontSize: moderateScale(12), fontFamily: 'Figtree-SemiBold', color: Colors.textMuted },
});
