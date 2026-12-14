import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { TABLES, FRIENDSHIP_STATUS } from '@/constants/supabase';
import { Database } from '@/types/database';
import { deviceStorage } from '@/services/device-storage';
import { FriendService } from '@/services/friend-service';
import { useAuthContext } from '@/providers/auth-provider';
import { posthog } from '@/constants/posthog';
import { FriendWithProfile } from '@/types/friends';
import { logger } from '@/lib/logger';
import { useFriendships } from '@/hooks/use-friendships';





interface UseFriendsResult {
  friends: FriendWithProfile[];
  cachedFriendships: FriendWithProfile[];
  pendingRequests: FriendWithProfile[];
  blockedFriends: FriendWithProfile[];
  isLoading: boolean;
  error: Error | null;
  checkFriendStatus: (friendId: string) => typeof FRIENDSHIP_STATUS.ACCEPTED | typeof FRIENDSHIP_STATUS.PENDING | typeof FRIENDSHIP_STATUS.BLOCKED | null;
  sendFriendRequest: (friendId: string) => Promise<{ success: boolean; error?: string }>;
  acceptFriendRequest: (friendshipId: string) => Promise<{ success: boolean; error?: string }>;
  declineFriendRequest: (friendshipId: string) => Promise<{ success: boolean; error?: string }>;
  removeFriend: (friendshipId: string) => Promise<{ success: boolean; error?: string }>;
  blockFriend: (friendshipId: string) => Promise<{ success: boolean; error?: string }>;
  unblockFriend: (friendshipId: string) => Promise<{ success: boolean; error?: string }>;
  refetch: () => void;
  prefetchSuggestedFriends: () => Promise<{ success: boolean; error: string | null }>;
  refreshFriends: () => Promise<void>;
}

/**
 * Custom hook to manage friends, friend requests, and blocking.
 * 
 * @param userId - The ID of the current user.
 * @returns An object containing friends lists, status checks, and friendship actions.
 */
export function useFriends(userId?: string): UseFriendsResult {
  const queryClient = useQueryClient();
  const { profile } = useAuthContext();

  const { data: friendships = [], cachedData: cachedFriendships = [], isLoading, error, refetch } = useFriendships(userId);

  const friends = friendships.filter(f => f.status === FRIENDSHIP_STATUS.ACCEPTED);
  const pendingRequests = friendships.filter(f =>
    f.status === FRIENDSHIP_STATUS.PENDING && f.friend_id === userId
  );
  const blockedFriends = friendships.filter(f =>
    f.status === FRIENDSHIP_STATUS.BLOCKED && f.blocked_by === userId
  );

  const checkFriendStatus = (
    friendId: string
  ): typeof FRIENDSHIP_STATUS.ACCEPTED | typeof FRIENDSHIP_STATUS.PENDING | typeof FRIENDSHIP_STATUS.BLOCKED | null => {
    if (friends.find(f => f.id === friendId)) {
      return FRIENDSHIP_STATUS.ACCEPTED;
    } else if (pendingRequests.find(f => f.id === friendId)) {
      return FRIENDSHIP_STATUS.PENDING;
    } else if (blockedFriends.find(f => f.id === friendId)) {
      return FRIENDSHIP_STATUS.BLOCKED;
    } else {
      return null;
    }
  };

  const sendFriendRequestMutation = useMutation({
    mutationFn: async (friendId: string) => {
      return await FriendService.sendFriendRequest(userId!, friendId);
    },
    onSuccess: async () => {
      // Cancel older reads before clearing the saved snapshot.
      await queryClient.cancelQueries({ queryKey: ['friendships', userId] });
      if (userId) {
        await deviceStorage.clearFriends(userId).catch(error => logger.warn('Failed to clear cached friends:', error));
      }
      queryClient.removeQueries({ queryKey: ['friendships-storage', userId] });
      queryClient.invalidateQueries({ queryKey: ['friendships', userId] });
    },
  });

  const updateFriendshipMutation = useMutation({
    mutationFn: async ({ id, status, blocked_by }: { id: string; status: typeof FRIENDSHIP_STATUS.ACCEPTED | typeof FRIENDSHIP_STATUS.DECLINED | typeof FRIENDSHIP_STATUS.BLOCKED; blocked_by?: string | null }) => {
      logger.debug('Updating friendship:', { id, status, blocked_by });

      const updateData: any = { status };
      if (blocked_by !== undefined) {
        updateData.blocked_by = blocked_by;
      }

      const { error } = await supabase
        .from(TABLES.FRIENDSHIPS)
        .update(updateData as never)
        .eq('id', id);

      if (error) {
        logger.error('Error updating friendship:', error);
        throw new Error(error.message);
      }

      logger.debug('Updated friendship status successfully');
      return { id, status };
    },
    onSuccess: async () => {
      // Cancel older reads before clearing the saved snapshot.
      await queryClient.cancelQueries({ queryKey: ['friendships', userId] });
      if (userId) {
        await deviceStorage.clearFriends(userId).catch(error => logger.warn('Failed to clear cached friends:', error));
      }
      queryClient.removeQueries({ queryKey: ['friendships-storage', userId] });
      queryClient.invalidateQueries({ queryKey: ['friendships', userId] });
    },
  });

  const deleteFriendshipMutation = useMutation({
    mutationFn: async (id: string) => {
      return await FriendService.removeFriend(id);
    },
    onSuccess: async () => {
      // Cancel older reads before clearing the saved snapshot.
      await queryClient.cancelQueries({ queryKey: ['friendships', userId] });
      if (userId) {
        await deviceStorage.clearFriends(userId).catch(error => logger.warn('Failed to clear cached friends:', error));
      }
      queryClient.removeQueries({ queryKey: ['friendships-storage', userId] });
      queryClient.invalidateQueries({ queryKey: ['friendships', userId] });
    },
  });

  const sendFriendRequest = useCallback(async (friendId: string) => {
    try {
      await sendFriendRequestMutation.mutateAsync(friendId);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to send friend request'
      };
    }
  }, [sendFriendRequestMutation]);

  const acceptFriendRequest = useCallback(async (friendshipId: string) => {
    try {
      await updateFriendshipMutation.mutateAsync({ id: friendshipId, status: FRIENDSHIP_STATUS.ACCEPTED });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to accept friend request'
      };
    }
  }, [updateFriendshipMutation]);

  const declineFriendRequest = useCallback(async (friendshipId: string) => {
    try {
      await updateFriendshipMutation.mutateAsync({ id: friendshipId, status: FRIENDSHIP_STATUS.DECLINED });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to decline friend request'
      };
    }
  }, [updateFriendshipMutation]);

  const blockFriend = useCallback(async (friendshipId: string) => {
    // Guard: ensure userId is present before proceeding
    if (!userId) {
      return {
        success: false,
        error: 'User ID is required to block a friend',
      };
    }

    try {
      await updateFriendshipMutation.mutateAsync({
        id: friendshipId,
        status: FRIENDSHIP_STATUS.BLOCKED,
        blocked_by: userId
      });
      try {
        // Omitting friendship_id for privacy compliance
        posthog.capture('friend_blocked', {});
      } catch (error) {
        logger.warn('Analytics capture failed:', error);
      }
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to block friend',
      };
    }
  }, [updateFriendshipMutation, userId]);

  const unblockFriend = useCallback(async (friendshipId: string) => {
    try {
      await updateFriendshipMutation.mutateAsync({
        id: friendshipId,
        status: FRIENDSHIP_STATUS.ACCEPTED,
        blocked_by: null
      });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to unblock friend',
      };
    }
  }, [updateFriendshipMutation]);

  const removeFriend = useCallback(async (friendshipId: string) => {
    try {
      await deleteFriendshipMutation.mutateAsync(friendshipId);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to remove friend'
      };
    }
  }, [deleteFriendshipMutation]);

  const prefetchSuggestedFriends = useCallback(async () => {
    if (!profile?.id) {
      return {
        success: false,
        error: 'Profile ID is required'
      };
    }

    try {
      await queryClient.prefetchQuery({
        queryKey: ["suggested-friends"],
        queryFn: async () => {
          // Always fetch fresh data from API
          const contacts = await FriendService.getSuggestedFriendsFromContacts();
          const filteredContacts = contacts.filter(contact => contact.id !== profile.id);

          // Sync device storage after successful fetch (consistent with useSuggestedFriends)
          try {
            await deviceStorage.setSuggestedFriends(profile.id, filteredContacts);
          } catch (storageError) {
            logger.warn('Failed to sync suggested friends to device storage during prefetch:', storageError);
            // Don't throw - storage sync failure shouldn't break the prefetch
          }

          logger.debug('Prefetched suggested friends:', { contacts: filteredContacts });
          return filteredContacts;
        },
        staleTime: 0, // Match the hook's configuration
      });

      return {
        success: true,
        error: null
      }

    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Error getting suggested friends'
      }
    }
  }, [queryClient, profile?.id])

  const refreshFriends = useCallback(async () => {
    // Refetch both suggested friends and friendships queries and await completion
    await Promise.all([
      queryClient.refetchQueries({ queryKey: ['suggested-friends'] }),
      queryClient.refetchQueries({ queryKey: ['friendships', userId] }),
    ]);
  }, [queryClient, userId]);

  return {
    friends,
    cachedFriendships,
    pendingRequests,
    blockedFriends,
    isLoading,
    error,
    checkFriendStatus,
    sendFriendRequest,
    acceptFriendRequest,
    declineFriendRequest,
    removeFriend,
    blockFriend,
    unblockFriend,
    refetch,
    prefetchSuggestedFriends,
    refreshFriends
  };
}