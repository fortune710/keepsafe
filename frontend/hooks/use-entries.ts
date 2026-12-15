import { useCallback, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Database } from '@/types/database';
import { EntryService, EntryServiceResult } from '@/services/entry-service';
import { supabase } from '@/lib/supabase';
import { TABLES } from '@/constants/supabase';
import { deviceStorage } from '@/services/device-storage';
import { EntryWithProfile } from '@/types/entries';
import { XpService } from '@/services/xp-service';

type Entry = Database['public']['Tables']['entries']['Row'];
type EntryInsert = Database['public']['Tables']['entries']['Insert'];
type EntryUpdate = Database['public']['Tables']['entries']['Update'];

interface UseEntriesResult {
  entries: (Entry & { status?: EntryWithProfile['status'] })[];
  isLoading: boolean;
  error: Error | null;
  createEntry: (entryData: EntryInsert) => Promise<{ success: boolean; entry?: Entry; error?: string }>;
  updateEntry: (id: string, updates: EntryUpdate) => Promise<{ success: boolean; error?: string }>;
  deleteEntry: (id: string) => Promise<{ success: boolean; error?: string }>;
  uploadMedia: (file: File, userId: string) => Promise<{ success: boolean; url?: string; error?: string }>;
  refetch: () => void;
}

export function useEntries(userId?: string): UseEntriesResult {
  const queryClient = useQueryClient();
  const cachedEntries = userId ? deviceStorage.peekEntries(userId)?.filter((entry) => entry.user_id === userId) : null;

  const {
    data: entries = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['entries', userId],
    queryFn: async () => {
      if (!userId) return [];
      return await EntryService.getEntries(userId);
    },
    enabled: !!userId,
    initialData: cachedEntries?.length ? cachedEntries : undefined,
    initialDataUpdatedAt: 0,
  });

  // Disk hydration must not replace a newer server result or a local update.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void deviceStorage.getEntries(userId).then((stored) => {
      if (!active || !stored?.length) return;
      const ownEntries = stored.filter((entry) => entry.user_id === userId);
      if (!ownEntries.length) return;
      queryClient.setQueryData(['entries', userId], (current: Entry[] | undefined) => current ?? ownEntries);
    });
    return () => { active = false; };
  }, [userId, queryClient]);

  // Listen for background processing status changes
  useEffect(() => {
    if (!userId) return;

    let active = true;
    let revision = 0;
    const unsubscribeEntries = deviceStorage.on('entriesChanged', ({ userId: changedUserId }: { userId: string }) => {
      if (changedUserId !== userId) return;
      const currentRevision = ++revision;
      void deviceStorage.getEntries(userId).then((stored) => {
        if (!active || currentRevision !== revision || !stored) return;
        const ownEntries = stored.filter((entry) => entry.user_id === userId);
        queryClient.setQueryData<EntryWithProfile[]>(['entries', userId], (current = []) => {
          const byId = new Map(current.filter((entry) => !entry.status || entry.status === 'completed').map((entry) => [entry.id, entry]));
          ownEntries.forEach((entry) => {
            if (byId.has(entry.id)) return;
            byId.set(entry.id, entry);
          });
          return [...byId.values()];
        });
      });
    });

    const unsubscribe = deviceStorage.on('entryStatusChanged', ({
      userId: storageUserId,
      entryId,
      status,
      entry
    }: {
      userId: string;
      entryId: string;
      status: string;
      entry?: EntryWithProfile;
    }) => {
      if (storageUserId !== userId) return;

      // Update React Query cache directly
      queryClient.setQueryData<EntryWithProfile[]>(
        ['entries', userId],
        (oldData) => {
          if (!oldData) return undefined;

          return oldData.map(item => {
            if (item.id === entryId) {
              if (status === 'completed' && entry) {
                return { ...entry, status: 'completed' as const };
              }
              return { ...item, status: status as any };
            }
            return item;
          });
        }
      );
    });

    return () => {
      active = false;
      unsubscribeEntries();
      unsubscribe();
    };
  }, [userId, queryClient]);

  // Realtime subscription for entries
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`entries-list-sync-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TABLES.ENTRIES,
          filter: `user_id=eq.${userId}`
        },
        async (payload) => {
          try {
            if (payload.eventType === 'DELETE') {
              const oldEntry = payload.old as any;
              queryClient.setQueryData<EntryWithProfile[]>(
                ['entries', userId],
                (oldData) => oldData ? oldData.filter(e => e.id !== oldEntry.id) : undefined
              );
              await deviceStorage.removeEntry(userId, oldEntry.id);
              return;
            }

            const entryData = payload.new as any;
            const typedEntry: EntryWithProfile = {
              ...entryData,
              status: 'completed'
            };

            queryClient.setQueryData<EntryWithProfile[]>(
              ['entries', userId],
              (oldData) => {
                if (!oldData) return undefined;
                const exists = oldData.some(e => e.id === typedEntry.id);
                if (exists) {
                  return oldData.map(e => e.id === typedEntry.id ? typedEntry : e);
                } else if (payload.eventType === 'INSERT') {
                  return [typedEntry, ...oldData];
                }
                return oldData;
              }
            );

            // Update local storage
            await deviceStorage.replaceEntry(userId, typedEntry.id, typedEntry);
          } catch (error) {
            console.error('Error handling realtime update in useEntries:', error);
          }
        }
      )
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, [userId, queryClient]);

  const createEntryMutation = useMutation({
    mutationFn: async (entryData: EntryInsert) => {
      if (!userId) throw new Error('User ID is required');
      await XpService.syncDeviceTimeZone(userId);
      const result = await EntryService.createEntry(userId, entryData);
      if (!result.success) {
        throw new Error(result.error || 'Failed to create entry');
      }
      return result.data!;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['entries', userId] });
    },
  });

  const updateEntryMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: EntryUpdate }) => {
      if (!userId) throw new Error('User ID is required');
      const result = await EntryService.updateEntry(userId, id, updates);
      if (!result.success) {
        throw new Error(result.error || 'Failed to update entry');
      }
      return result.data!;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['entries', userId] });
    },
  });

  const deleteEntryMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!userId) throw new Error('User ID is required');
      const result = await EntryService.deleteEntry(userId, id);
      if (!result.success) {
        throw new Error(result.error || 'Failed to delete entry');
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['entries', userId] });
    },
  });

  const createEntry = useCallback(async (entryData: EntryInsert) => {
    if (!userId) {
      return {
        success: false,
        error: 'User ID is required'
      };
    }

    try {
      await XpService.syncDeviceTimeZone(userId);
      const result = await EntryService.createEntry(userId, entryData);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ['entries', userId] });
      }
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create entry'
      };
    }
  }, [userId, queryClient]);

  const updateEntry = useCallback(async (id: string, updates: EntryUpdate) => {
    if (!userId) {
      return {
        success: false,
        error: 'User ID is required'
      };
    }

    try {
      const result = await EntryService.updateEntry(userId, id, updates);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ['entries', userId] });
      }
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update entry'
      };
    }
  }, [userId, queryClient]);

  const deleteEntry = useCallback(async (id: string) => {
    if (!userId) {
      return {
        success: false,
        error: 'User ID is required'
      };
    }

    try {
      const result = await EntryService.deleteEntry(userId, id);
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ['entries', userId] });
      }
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete entry'
      };
    }
  }, [userId, queryClient]);

  const uploadMedia = useCallback(async (file: File, userId: string) => {
    try {
      const result = await EntryService.uploadMedia(file, userId);
      return {
        success: result.success,
        url: result.data?.url,
        error: result.error
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to upload media'
      };
    }
  }, []);

  return {
    entries,
    isLoading,
    error,
    createEntry,
    updateEntry,
    deleteEntry,
    uploadMedia,
    refetch,
  };
}
