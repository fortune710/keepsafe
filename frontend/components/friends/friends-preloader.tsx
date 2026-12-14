import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { deviceStorage } from '@/services/device-storage';
import { logger } from '@/lib/logger';
import { Image } from 'expo-image';
import { useAuthContext } from '@/providers/auth-provider';
import { useFriendships } from '@/hooks/use-friendships';
import { FRIENDSHIP_STATUS } from '@/constants/supabase';
import { getDefaultAvatarUrl } from '@/lib/utils';

const MAX_DOWNLOADS = 4;
let activeDownloads = 0;
const waiting: (() => void)[] = [];
const inFlight = new Map<string, Promise<boolean>>();

function releaseSlot() {
  const next = waiting.shift();
  if (next) next();
  else activeDownloads--;
}

async function prefetchAvatar(url: string, isActive: () => boolean) {
  if (inFlight.has(url)) return inFlight.get(url);
  if (activeDownloads < MAX_DOWNLOADS && waiting.length === 0) activeDownloads++;
  else await new Promise<void>(resolve => waiting.push(resolve));
  if (!isActive()) { releaseSlot(); return; }
  if (inFlight.has(url)) { releaseSlot(); return inFlight.get(url); }
  const request = Promise.resolve().then(() => Image.prefetch(url, 'memory-disk')).catch(() => false);
  inFlight.set(url, request);
  try { await request; } catch { /* Rendering handles unavailable images. */ }
  finally {
    inFlight.delete(url);
    releaseSlot();
  }
}

/** Warms avatar caches as soon as the authenticated app is available. */
export function FriendsPreloader() {
  const { user } = useAuthContext();
  const queryClient = useQueryClient();
  const previousUserId = useRef<string | undefined>(undefined);
  const { data } = useFriendships(user?.id);

  useEffect(() => {
    const previous = previousUserId.current;
    previousUserId.current = user?.id;
    if (!previous || previous === user?.id) return;
    void (async () => {
      await queryClient.cancelQueries({ queryKey: ['friendships', previous] });
      queryClient.removeQueries({ queryKey: ['friendships', previous] });
      queryClient.removeQueries({ queryKey: ['friendships-storage', previous] });
      await deviceStorage.clearFriends(previous);
    })().catch(error => logger.warn('Failed to clear cached friends:', error));
  }, [user?.id, queryClient]);

  useEffect(() => {
    let active = true;
    const urls = [...new Set((data ?? [])
      .filter(friend => friend.status === FRIENDSHIP_STATUS.ACCEPTED || (friend.status === FRIENDSHIP_STATUS.PENDING && friend.friend_id === user?.id))
      .map(friend => friend.friend_profile?.avatar_url || getDefaultAvatarUrl(friend.friend_profile?.full_name || 'U'))
      .filter(Boolean))];
    let index = 0;
    const worker = async () => {
      while (active && index < urls.length) await prefetchAvatar(urls[index++], () => active);
    };
    void Promise.all(Array.from({ length: Math.min(MAX_DOWNLOADS, urls.length) }, worker));
    return () => { active = false; };
  }, [data, user?.id]);
  return null;
}
