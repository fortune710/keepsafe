import { useQuery } from '@tanstack/react-query';
import { deviceStorage } from '@/services/device-storage';
import { FriendService } from '@/services/friend-service';
import { useAuthContext } from '@/providers/auth-provider';
import { friendshipAccountIdSchema } from '@/lib/validations/friendships';

/** Loads the signed-in user's saved friendships while refreshing them from the server. */
export function useFriendships() {
  const { user } = useAuthContext();
  const userId = user?.id;
  const stored = useQuery({
    queryKey: ['friendships-storage', userId],
    queryFn: () => deviceStorage.getFriends(userId!),
    enabled: !!userId,
    staleTime: Infinity,
  });

  const query = useQuery({
    queryKey: ['friendships', userId],
    queryFn: async ({ signal }) => {
      const validUserId = friendshipAccountIdSchema.parse(userId);
      const friends = await FriendService.getFriends(validUserId);
      if (!signal.aborted) {
        try { await deviceStorage.setFriends(userId!, friends, signal); } catch { /* The network result is still usable. */ }
      }
      return friends;
    },
    enabled: !!userId && !stored.isPending,
    placeholderData: stored.data ?? undefined,
  });

  const data = query.data ?? stored.data ?? undefined;
  return {
    ...query,
    data,
    cachedData: stored.data ?? undefined,
    isLoading: !data && (query.isLoading || stored.isLoading),
    error: data ? null : query.error,
  };
}
