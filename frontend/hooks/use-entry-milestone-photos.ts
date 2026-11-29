import { useQuery } from '@tanstack/react-query';
import { ENTRY_TYPES, TABLES } from '@/constants/supabase';
import { supabase } from '@/lib/supabase';
import { entryMilestonePhotoSchema, xpUserIdSchema } from '@/lib/validations/xp';
import type { EntryMilestone } from '@/lib/entry-milestones/celebration';
import { useAuthContext } from '@/providers/auth-provider';

const NO_PHOTOS: readonly string[] = [];

/** Loads a few of the owner's visible diary photos while the celebration plays. */
export function useEntryMilestonePhotos(count?: EntryMilestone): readonly string[] {
  const { user } = useAuthContext();
  const account = xpUserIdSchema.safeParse(user?.id).data;
  const { data } = useQuery({
    queryKey: ['entry-milestone-photos', account, count],
    enabled: !!account && count !== undefined,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!account || count === undefined) return NO_PHOTOS;
      const first = count === 1;
      const { data: rows, error } = await supabase
        .from(TABLES.VISIBLE_ENTRIES)
        .select('user_id, content_url')
        .eq('user_id', account)
        .eq('type', ENTRY_TYPES.PHOTO)
        .not('content_url', 'is', null)
        .order('created_at', { ascending: first })
        .order('id', { ascending: first })
        .limit(first ? 1 : 9)
        .abortSignal(signal);
      if (error) throw error;
      return (rows ?? []).flatMap(row => {
        const result = entryMilestonePhotoSchema.safeParse(row);
        return result.success && result.data.user_id === account ? [result.data.content_url] : [];
      });
    },
  });
  return data ?? NO_PHOTOS;
}
