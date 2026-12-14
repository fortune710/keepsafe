import React, { useState, useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, LayoutAnimation, Platform, StyleSheet, UIManager, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { BlurTargetView } from 'expo-blur';

import { useFriends } from '@/hooks/use-friends';
import { useAuthContext } from '@/providers/auth-provider';
import { useSuggestedFriends } from '@/hooks/use-suggested-friends';
import { useFriendInvitation } from '@/hooks/use-friend-invitation';
import { useToast } from '@/hooks/use-toast';
import { useResponsive } from '@/hooks/use-responsive';
import { LocalNotificationService } from '@/services/local-notification-service';
import { logger } from '@/lib/logger';
import { useContactSearch, ContactSearchResult } from '@/hooks/use-contact-search';
import { getDefaultAvatarUrl } from '@/lib/utils';
import { Colors } from '@/lib/constants';

// Import refactored components
import { FriendsHeader } from '@/components/friends/friends-header';
import { LoadingState } from '@/components/friends/loading-state';
import { ErrorState } from '@/components/friends/error-state';
import { FriendsDefaultView } from '@/components/friends/friends-default-view';
import { ContactSearchView } from '@/components/friends/contact-search-view';
import { FriendsSearchView } from '@/components/friends/friends-search-view';
import { SearchMode } from '@/types/friends';
import { HeaderFade } from '@/components/ui/header-fade';



/**
 * Main screen for managing friends and contacts.
 * Refactored to use modular components and searchMode state.
 */
export default function FriendsScreen() {
  const { user } = useAuthContext();
  const { refresh } = useLocalSearchParams();
  const { toast: showToast } = useToast();
  const initialReduceMotion = useReducedMotion();
  const [reduceMotion, setReduceMotion] = useState(initialReduceMotion);
  const webOpacity = useRef(new Animated.Value(1)).current;
  const blurTarget = useRef<View>(null);

  useEffect(() => {
    if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active && !changed) setReduceMotion(value);
    });
    return () => { active = false; subscription.remove(); };
  }, []);

  const {
    friends,
    cachedFriendships = [],
    pendingRequests,
    isLoading,
    error,
    removeFriend: removeFriendAction,
    blockFriend: blockFriendAction,
    acceptFriendRequest: acceptFriendRequestAction,
    declineFriendRequest: declineFriendRequestAction,
    refetch,
    refreshFriends,
    sendFriendRequest: sendFriendRequestAction,
  } = useFriends(user?.id);


  const { suggestedFriends } = useSuggestedFriends();
  const { shareInviteLink } = useFriendInvitation();


  // Local state
  const [searchMode, setSearchMode] = useState<SearchMode>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Contact search fetching using useQuery through hook
  const { results: contactResults, isLoading: isContactSearchLoading } = useContactSearch(
    searchMode === 'contacts' ? searchQuery : ''
  );

  // Event Handlers
  const handleRemoveFriend = async (friendshipId: string) => {
    const result = await removeFriendAction(friendshipId);
    if (result.success) {
      showToast('Friend removed successfully', 'success');
    } else {
      showToast(result.error || 'Failed to remove friend', 'error');
    }
  };

  const handleBlockFriend = async (friendshipId: string) => {
    const result = await blockFriendAction(friendshipId);
    if (result.success) {
      showToast('Friend blocked successfully', 'success');
      await refetch();
    } else {
      showToast(result.error || 'Failed to block friend', 'error');
    }
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    const result = await acceptFriendRequestAction(friendshipId);
    if (result.success) {
      await LocalNotificationService.sendNotification({
        title: 'Friend Request Accepted',
        body: 'You are now friends!',
        sound: true,
      });
    } else {
      showToast(result.error || 'Failed to accept request', 'error');
    }
  };

  const handleDeclineRequest = async (friendshipId: string) => {
    const result = await declineFriendRequestAction(friendshipId);
    if (result.success) {
      showToast('Friend request declined', 'success');
    } else {
      showToast(result.error || 'Failed to decline request', 'error');
    }
  };

  const handleAddKeepsafeFriend = async (friendId: string) => {
    try {
      const result = await sendFriendRequestAction(friendId);
      if (result.success) {
        showToast('Friend request sent', 'success');
      } else {
        showToast(result.error || 'Failed to send friend request', 'error');
      }
    } catch (err) {
      showToast('Failed to send friend request', 'error');
    }
  };

  const handleInviteContact = (contact: ContactSearchResult) => {
    handleShareLink();
  };

  const handleShareLink = async () => {
    try {
      await shareInviteLink();
    } catch {
      showToast('Failed to share invite link', 'error');
    }
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
  };

  const handleSearchToggle = (mode: Exclude<SearchMode, null>) => {
    if (!reduceMotion && Platform.OS === 'web') {
      webOpacity.setValue(0);
      Animated.timing(webOpacity, { toValue: 1, duration: 220, easing: Easing.in(Easing.ease), useNativeDriver: false }).start();
    } else if (!reduceMotion) {
      LayoutAnimation.configureNext({
        duration: 220,
        create: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
        update: { type: LayoutAnimation.Types.easeIn },
        delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
      });
    }
    setSearchMode(prev => (prev === mode ? null : mode));
    setSearchQuery('');
  };

  const handleRetry = () => {
    refetch();
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshFriends();
    } catch (err) {
      logger.warn('Error refreshing friends data:', err);
    } finally {
      setRefreshing(false);
    }
  };

  // Helper to format friendships for the list component
  const allFriends = [...friends, ...pendingRequests].map((friendship) => ({
    id: friendship.id,
    name: friendship.friend_profile?.full_name || 'Unknown User',
    email: friendship.friend_profile?.email || '',
    username: friendship.friend_profile?.username || "",
    avatar: friendship.friend_profile?.avatar_url || getDefaultAvatarUrl(friendship.friend_profile?.full_name || 'U'),
    previousAvatar: cachedFriendships.find(cached => cached.id === friendship.id)?.friend_profile?.avatar_url ?? undefined,
    status: friendship.status,
    connectedAt: friendship.status === 'accepted' ? new Date(friendship.updated_at) : undefined,
    invitedAt: friendship.status === 'pending' ? new Date(friendship.created_at) : undefined,
    isOnline: false,
  }));


  const isSearching = searchMode !== null;

  return (
    <SafeAreaView style={styles.container}>
      <BlurTargetView ref={blurTarget} style={[StyleSheet.absoluteFill, { backgroundColor: Colors.background }]} pointerEvents="none" />
      {!isSearching && (
        <View>
          <FriendsHeader title="Friends" />
        </View>
      )}

      <Animated.View style={[styles.viewContainer, Platform.OS === 'web' && { opacity: webOpacity }]}>
        {error ? (
          <ErrorState
            title="Unable to Load Friends"
            message={error.message || 'Something went wrong'}
            onRetry={handleRetry}
          />
        ) : isLoading ? (
          <LoadingState message="Loading friends..." />
        ) : searchMode === 'contacts' ? (
          <ContactSearchView
            blurTarget={blurTarget}
            searchQuery={searchQuery}
            onSearch={handleSearch}
            onClose={() => handleSearchToggle('contacts')}
            isContactSearchLoading={isContactSearchLoading}
            contactResults={contactResults}
            onAdd={handleAddKeepsafeFriend}
            onInvite={handleInviteContact}
          />
        ) : searchMode === 'friends' ? (
          <FriendsSearchView
            blurTarget={blurTarget}
            searchQuery={searchQuery}
            onSearch={handleSearch}
            onClose={() => handleSearchToggle('friends')}
            allFriends={allFriends}
            handleRemoveFriend={handleRemoveFriend}
            handleAcceptRequest={handleAcceptRequest}
            handleDeclineRequest={handleDeclineRequest}
            handleBlockFriend={handleBlockFriend}
          />
        ) : (
          <FriendsDefaultView
            blurTarget={blurTarget}
            allFriends={allFriends}
            suggestedFriends={suggestedFriends}
            onSearchToggle={handleSearchToggle}
            handleRemoveFriend={handleRemoveFriend}
            handleAcceptRequest={handleAcceptRequest}
            handleDeclineRequest={handleDeclineRequest}
            handleBlockFriend={handleBlockFriend}
            refreshing={refreshing}
            handleRefresh={handleRefresh}
          />
        )}
        {!isSearching && <HeaderFade style={styles.headerFade} />}
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  viewContainer: {
    flex: 1,
    paddingHorizontal: 20,
  },
  headerFade: {
    left: -20,
    right: -20,
    height: 12,
  },
});
