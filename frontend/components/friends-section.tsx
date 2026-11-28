import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { Users } from 'lucide-react-native';
import { UsersIcon } from './icons/users-icon';
import FriendItem, { Friend } from './friend-item';
import { FRIENDSHIP_STATUS } from '@/constants/supabase';
import { scale, verticalScale } from 'react-native-size-matters';

interface FriendsSectionProps {
  friends: Friend[];
  onRemoveFriend: (friendId: string) => void;
  onFriendPress?: (friend: Friend) => void;
  onAcceptRequest?: (friendshipId: string) => void;
  onDeclineRequest?: (friendshipId: string) => void;
  onBlockFriend?: (friendshipId: string) => void;
  isLoading?: boolean;
  searchQuery?: string;
  bottomPadding?: number;
}

export default function FriendsSection({ 
  friends, 
  onRemoveFriend, 
  onFriendPress, 
  onAcceptRequest,
  onDeclineRequest,
  onBlockFriend,
  isLoading = false,
  searchQuery = '',
  bottomPadding = 0,
}: FriendsSectionProps) {
  const filteredFriends = friends.filter(friend => 
    friend.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    friend.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const connectedFriends = filteredFriends.filter(f => f.status === FRIENDSHIP_STATUS.ACCEPTED as string);
  const pendingFriends = filteredFriends.filter(f => f.status === FRIENDSHIP_STATUS.PENDING as string);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>Loading friends...</Text>
      </View>
    );
  }

  if (filteredFriends.length === 0 && searchQuery) {
    return (
      <View style={[styles.searchEmptyState, { paddingBottom: bottomPadding }]}>
        <Image
          source={require('@/assets/illustrations/empty-friends-search.png')}
          style={styles.searchEmptyIllustration}
          contentFit="contain"
          accessible={false}
        />
        <Text style={styles.searchEmptyText}>No friends found</Text>
        <Text style={styles.searchEmptySubtext}>Try searching with a different name or email.</Text>
      </View>
    );
  }

  if (friends.length === 0) {
    return (
      <View style={styles.emptyState}>
        <Users color="#94A3B8" size={48} />
        <Text style={styles.emptyText}>No friends yet</Text>
        <Text style={styles.emptySubtext}>Share your invite link to connect with friends</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: bottomPadding }} showsVerticalScrollIndicator={false}>
      {pendingFriends.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Users color="#F59E0B" size={16} />
            <Text style={styles.sectionTitle}>
              Pending Requests
            </Text>
          </View>
          
          {pendingFriends.map((friend, index) => (
            <FriendItem
              key={friend.id}
              friend={friend}
              onRemove={onRemoveFriend}
              onPress={onFriendPress}
              onAccept={onAcceptRequest}
              onDecline={onDeclineRequest}
              onBlock={onBlockFriend}
              index={connectedFriends.length + index}
            />
          ))}
        </>
      )}

      {connectedFriends.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <UsersIcon color="#64748B" size={26} strokeWidth={1.25} />
            <Text style={styles.sectionTitle}>
              Your Friends
            </Text>
          </View>
          
          {connectedFriends.map((friend, index) => (
            <FriendItem
              key={friend.id}
              friend={friend}
              onRemove={onRemoveFriend}
              onPress={onFriendPress}
              onAccept={onAcceptRequest}
              onDecline={onDeclineRequest}
              onBlock={onBlockFriend}
              index={index}
            />
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  searchEmptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  searchEmptyIllustration: {
    width: scale(150),
    height: scale(150),
    marginBottom: verticalScale(12),
  },
  searchEmptyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 8,
    textAlign: 'center',
  },
  searchEmptySubtext: {
    fontSize: 16,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 22,
  },
  container: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: verticalScale(10),
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#64748B',
    marginLeft: 8,
    fontFamily: 'Figtree-SemiBold',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    fontSize: 16,
    color: '#64748B',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 4,
    textAlign: 'center',
  },
});
