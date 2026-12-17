import { useQuery } from '@tanstack/react-query';
import { MusicService } from '@/services/music-service';

/** Loads chart tracks for an empty input and search results after debouncing. */
export function useMusicTag(input: string, debouncedInput: string, enabled: boolean) {
  const query = input.trim();
  const debouncedQuery = debouncedInput.trim();
  const searchPending = Boolean(query) && query !== debouncedQuery;
  const popular = useQuery({
    queryKey: ['musicTags', 'popular'],
    queryFn: MusicService.getPopularTracks,
    enabled: enabled && !query,
    staleTime: 1000 * 60 * 15,
  });
  const search = useQuery({
    queryKey: ['musicTags', 'search', debouncedQuery],
    queryFn: () => MusicService.getMusic(debouncedQuery),
    enabled: enabled && Boolean(query) && !searchPending,
  });
  const active = query ? search : popular;

  return {
    musicTags: searchPending ? [] : active.data,
    isLoading: searchPending || active.isLoading,
    error: active.error,
    retry: active.refetch,
  };
}
