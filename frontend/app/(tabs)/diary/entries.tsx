import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Pressable, Alert, Image } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';
import { useUserEntries } from '@/hooks/use-user-entries';
import { usePopupParams } from '@/hooks/use-popup-params';
import EntryReactionsPopup from '@/components/entry-reactions-popup';
import EntryCommentsPopup from '@/components/entry-comments-popup';
import VaultEntryCard from '@/components/entries/vault-entry-card';
import { EntryPage } from '@/components/entries/entry-page';
import { scale, verticalScale } from 'react-native-size-matters';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { DateContainer } from '@/components/date-container';
import AudioPreviewPopover from '@/components/capture/music/audio-preview-popover';
import { MusicTag } from '@/types/capture';
import { useResponsive } from '@/hooks/use-responsive';
import { ChevronLeft, ListFilter, MoreHorizontal, Pencil, Trash2 } from 'lucide-react-native';
import { GlassSurface } from '@/components/glass-surface';
import { Colors } from '@/lib/constants';
import NewEntriesIndicator from '@/components/new-entries-indicator';
import { useToast } from '@/hooks/use-toast';
import { EntryWithProfile } from '@/types/entries';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useMutation } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import FriendFilterPopover from '@/components/vault/friend-filter-popover';
import { useAuthContext } from '@/providers/auth-provider';
import { useFriends } from '@/hooks/use-friends';
import { useReportedEntries } from '@/hooks/use-reported-entries';
import { getDefaultAvatarUrl } from '@/lib/utils';
import EmptyFriendVault from '@/components/vault/empty-friend-vault';
import { deviceStorage } from '@/services/device-storage';
import { posthog } from '@/constants/posthog';
import { DiaryOpeningTransition } from '@/components/vault/diary-opening-transition';
import { EditDiarySheet } from '@/components/vault/edit-diary-sheet';
import { useDiaries } from '@/hooks/use-diaries';

const MUSIC_PLAYER_ANIMATION_DURATION = 300;
const MUSIC_PLAYER_CLEANUP_DELAY = MUSIC_PLAYER_ANIMATION_DURATION + 50;

export default function DiaryEntriesScreen() {
  const { profile, user } = useAuthContext();
  const router = useRouter();
  const params = useLocalSearchParams<{
    friendId?: string | string[];
    diaryId?: string | string[];
    title?: string | string[];
    color?: string | string[];
    style?: string | string[];
    transitionX?: string | string[];
    transitionY?: string | string[];
    transitionWidth?: string | string[];
    transitionHeight?: string | string[];
  }>();
  const selectedFriendId = Array.isArray(params.friendId) ? params.friendId[0] : params.friendId;
  const selectedDiaryId = Array.isArray(params.diaryId) ? params.diaryId[0] : params.diaryId;
  const { diaries, updateDiary, isUpdating } = useDiaries();
  const currentDiary = diaries.find((diary) => diary.id === selectedDiaryId) ?? null;
  const diaryName = currentDiary?.name || (Array.isArray(params.title) ? params.title[0] : params.title)?.trim();
  const transitionColor = Array.isArray(params.color) ? params.color[0] : params.color;
  const transitionStyle = Array.isArray(params.style) ? params.style[0] : params.style;
  const transitionSource = useMemo(() => {
    const readNumber = (value?: string | string[]) => Number(Array.isArray(value) ? value[0] : value);
    const x = readNumber(params.transitionX);
    const y = readNumber(params.transitionY);
    const width = readNumber(params.transitionWidth);
    const height = readNumber(params.transitionHeight);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
    return { x, y, width, height };
  }, [params.transitionHeight, params.transitionWidth, params.transitionX, params.transitionY]);
  const responsive = useResponsive();
  const { toast } = useToast();
  const handleStartCapturing = () => {
    try {
      if (!selectedDiaryId?.trim()) throw new Error('Diary ID is missing');
      router.push({ pathname: '/capture', params: { diary_id: selectedDiaryId } });
    } catch {
      toast('An error occurred while setting things up.', 'error');
    }
  };
  const { friends, blockFriend: blockFriendAction } = useFriends(profile?.id);
  const { reportedPostIds } = useReportedEntries();
  const {
    entries,
    entriesByDate,
    isLoading,
    isFetchingNextPage,
    error,
    refetch,
    retryEntry,
    unseenEntryIds,
    markEntriesAsSeen,
    loadMore,
  } = useUserEntries(selectedFriendId, selectedDiaryId);
  const { selectedEntryId, popupType, isPopupVisible, hidePopup } = usePopupParams();
  const reportedPostIdSet = new Set(reportedPostIds);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const filteredEntriesByDate: Record<string, EntryWithProfile[]> = Object.fromEntries(
    Object.entries(entriesByDate || {}).map(([date, dateEntries]) => {
      const visibleDateEntries = (dateEntries as EntryWithProfile[])
        .filter((entry) => !reportedPostIdSet.has(entry.id))
        .filter((entry) => !blockedUserIds.has(entry.user_id));
      return [date, visibleDateEntries];
    }).filter(([, dateEntries]) => dateEntries.length > 0)
  ) as Record<string, EntryWithProfile[]>;
  const visibleEntriesCount = Object.values(filteredEntriesByDate).reduce((count, dateEntries) => count + dateEntries.length, 0);

  const [selectedMusic, setSelectedMusic] = useState<MusicTag | null>(null);
  const [isMusicPlayerVisible, setIsMusicPlayerVisible] = useState(false);
  const [isFriendFilterVisible, setIsFriendFilterVisible] = useState(false);
  const [isDiaryMenuVisible, setIsDiaryMenuVisible] = useState(false);
  const [isEditDiaryVisible, setIsEditDiaryVisible] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(verticalScale(110));

  const musicPlayerCleanupTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingTransitionPlayedRef = useRef(false);
  const flashListRef = useRef<FlashListRef<string>>(null);

  const handleMusicPress = (music: MusicTag) => {
    if (musicPlayerCleanupTimeoutRef.current) {
      clearTimeout(musicPlayerCleanupTimeoutRef.current);
      musicPlayerCleanupTimeoutRef.current = null;
    }

    setSelectedMusic(music);
    setIsMusicPlayerVisible(true);
  };

  const closeMusicPlayer = () => {
    setIsMusicPlayerVisible(false);
    if (musicPlayerCleanupTimeoutRef.current) {
      clearTimeout(musicPlayerCleanupTimeoutRef.current);
    }

    musicPlayerCleanupTimeoutRef.current = setTimeout(() => {
      setSelectedMusic(null);
      musicPlayerCleanupTimeoutRef.current = null;
    }, MUSIC_PLAYER_CLEANUP_DELAY);
  };

  useEffect(() => {
    return () => {
      if (!musicPlayerCleanupTimeoutRef.current) return;
      clearTimeout(musicPlayerCleanupTimeoutRef.current);
      musicPlayerCleanupTimeoutRef.current = null;
    };
  }, []);

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 50,
    minimumViewTime: 500,
  }).current;

  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: any[] }) => {
    const visibleEntryIds: string[] = [];

    viewableItems.forEach(item => {
      const dateKey = item.item;
      const dateEntries = filteredEntriesByDate[dateKey] || [];
      dateEntries.forEach((entry: any) => {
        if (!unseenEntryIds.has(entry.id)) return;
        visibleEntryIds.push(entry.id);
      });
    });

    if (!visibleEntryIds.length) return;
    markEntriesAsSeen(visibleEntryIds);
  }, [filteredEntriesByDate, unseenEntryIds, markEntriesAsSeen]);

  const scrollToTop = () => {
    flashListRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const friendOptions = friends.map((friend) => ({
    id: friend.friend_profile.id,
    label: friend.friend_profile.full_name || friend.friend_profile.username || 'Unknown User',
    username: friend.friend_profile.username || '',
    avatarUrl: friend.friend_profile.avatar_url || getDefaultAvatarUrl(friend.friend_profile.full_name || 'U'),
  }));

  const selectedFriend = friendOptions.find((friend) => friend.id === selectedFriendId);
  const friendFilterAccessibilityLabel = selectedFriend
    ? `Open friend filter. Currently filtering by ${selectedFriend.label}`
    : 'Open friend filter';

  const handleFriendFilterSelect = (friendId?: string) => {
    router.setParams({ friendId: friendId || undefined });
  };

  const saveEntryMutation = useMutation({
    mutationFn: async (entry: EntryWithProfile) => {
      if (!entry.content_url) {
        throw new Error('This entry has no media to save.');
      }

      const typeToExtension: Record<string, string> = {
        video: 'mp4',
        audio: 'mp3',
        photo: 'jpg',
        image: 'jpg',
      };

      const parsedUrl = entry.content_url.split('?')[0] || '';
      const derivedExtension = parsedUrl.includes('.') ? parsedUrl.split('.').pop()?.toLowerCase() : '';
      const safeExtension = derivedExtension && /^[a-z0-9]+$/.test(derivedExtension) ? derivedExtension : '';
      const extension = typeToExtension[entry.type] || safeExtension || 'bin';
      const fileName = `${entry.id}.${extension}`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;

      try {
        const downloadResult = await FileSystem.downloadAsync(entry.content_url, fileUri);

        if (downloadResult.status !== 200) {
          throw new Error('Failed to download this entry.');
        }

        if (!await Sharing.isAvailableAsync()) {
          throw new Error('Sharing is not available on this device.');
        }

        await Sharing.shareAsync(downloadResult.uri, { dialogTitle: 'Save to Photos' });
      } finally {
        try {
          await FileSystem.deleteAsync(fileUri, { idempotent: true });
        } catch (cleanupError) {
          logger.warn('Unable to clean temporary entry media file', cleanupError);
        }
      }
    },
    onSuccess: () => {
      toast('Use Save Image/Video from the share sheet to add this entry to your library.');
    },
    onError: (mutationError: Error) => {
      toast(mutationError.message || 'Unable to save this entry.', 'error');
    },
  });


  const removeUserEntriesFromDevice = useCallback(async (blockedUserId: string) => {
    if (!user?.id) return;

    const blockedUserEntryIds = entries
      .filter((vaultEntry) => vaultEntry.user_id === blockedUserId)
      .map((vaultEntry) => vaultEntry.id);

    if (!blockedUserEntryIds.length) return;

    const removalResults = await Promise.allSettled(
      blockedUserEntryIds.map((entryId) => deviceStorage.removeEntry(user.id, entryId))
    );
    const failedRemovals = removalResults.filter((result) => result.status === 'rejected');
    if (!failedRemovals.length) return;

    logger.warn('Failed to remove one or more blocked user entries from local storage', {
      blockedUserEntryCount: blockedUserEntryIds.length,
      failedRemovalCount: failedRemovals.length,
    });

    try {
      posthog.capture('vault_block_storage_cleanup_failed', {
        blocked_user_entry_count: blockedUserEntryIds.length,
        failed_removal_count: failedRemovals.length,
      });
    } catch (error) {
      logger.warn('Analytics capture failed for vault storage cleanup error', error);
    }
  }, [entries, user?.id]);

  const handleBlockUser = useCallback((entry: EntryWithProfile) => {
    const friendship = friends.find((friend) => friend.friend_profile.id === entry.user_id);
    if (!friendship) {
      toast('Unable to block this user right now.', 'error');
      return;
    }

    const friendName = entry.profile?.full_name || entry.profile?.username || 'this user';
    Alert.alert(
      'Block User',
      `Are you sure you want to block ${friendName}? They will no longer be able to interact with you.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: async () => {
            const result = await blockFriendAction(friendship.id);
            if (!result.success) {
              toast(result.error || 'Failed to block user', 'error');
              return;
            }

            setBlockedUserIds((prev) => new Set(prev).add(entry.user_id));
            await removeUserEntriesFromDevice(entry.user_id);
            toast('User blocked successfully', 'success');
            if (selectedFriendId === entry.user_id) {
              router.setParams({ friendId: undefined });
            }
          }
        }
      ]
    );
  }, [blockFriendAction, friends, removeUserEntriesFromDevice, router, selectedFriendId, toast]);

  const handleEntryActions = (entry: EntryWithProfile) => {
    if (entry.user_id === user?.id) return;
    Alert.alert(
      'Entry Actions',
      `What do you want to do with this diary entry from ${entry.profile?.full_name || 'Unknown User'}?`,
      [
        {
          text: 'Save',
          onPress: () => saveEntryMutation.mutate(entry),
        },
        {
          text: 'Report',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Report this entry?',
              'Are you sure you want to report this diary entry?',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Report',
                  style: 'destructive',
                  onPress: () => {
                    router.push({ pathname: '/report-entry', params: { entryId: entry.id } });
                  }
                }
              ]
            );
          }
        },
        {
          text: 'Block User',
          style: 'destructive',
          onPress: () => handleBlockUser(entry),
        },
        {
          text: 'Cancel',
          style: 'cancel'
        }
      ],
      { cancelable: true }
    );
  };

  const openingTransition = (
    <DiaryOpeningTransition
      color={transitionColor || '#F59E0B'}
      diaryStyle={transitionStyle}
      source={transitionSource}
      playedRef={openingTransitionPlayedRef}
    />
  );

  const renderHeader = (showFilter: boolean) => (
    <View
      style={styles.header}
      pointerEvents="box-none"
      onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
    >
      <Pressable
        style={styles.headerBackButton}
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        accessibilityHint="Returns to the previous screen"
      >
        <ChevronLeft color="#64748B" size={24} />
      </Pressable>
      {(showFilter || currentDiary) && (
        <View style={styles.headerActionsAnchor}>
          <View style={styles.headerActions}>
            <GlassSurface intensity={90} tint="light" style={StyleSheet.absoluteFill} />
            <View style={styles.glassContrast} pointerEvents="none" />
            <View style={styles.headerActionsSheen} pointerEvents="none" />
            <View style={styles.headerActionsBorder} pointerEvents="none" />
            {showFilter && (
              <Pressable style={styles.headerAction} onPress={() => { setIsDiaryMenuVisible(false); setIsFriendFilterVisible(true); }} accessibilityRole="button" accessibilityLabel={friendFilterAccessibilityLabel} accessibilityHint="Opens the friend filter menu">
                <ListFilter color={selectedFriend ? '#8B5CF6' : '#64748B'} size={24} />
              </Pressable>
            )}
            {currentDiary && (
              <Pressable style={[styles.headerAction, !showFilter && styles.singleHeaderAction]} onPress={() => setIsDiaryMenuVisible((open) => !open)} accessibilityRole="button" accessibilityLabel="Diary options" accessibilityState={{ expanded: isDiaryMenuVisible }}>
                <MoreHorizontal color="#64748B" size={24} />
              </Pressable>
            )}
          </View>
          {isDiaryMenuVisible && currentDiary && (
            <View style={styles.diaryMenu}>
              <GlassSurface intensity={90} tint="light" style={StyleSheet.absoluteFill} />
              <View style={styles.glassContrast} pointerEvents="none" />
              <View style={styles.menuSheen} pointerEvents="none" />
              <Pressable style={styles.menuItem} accessibilityRole="button" onPress={() => { setIsDiaryMenuVisible(false); setIsEditDiaryVisible(true); }}>
                <Pencil color="#475569" size={19} /><Text style={styles.menuText}>Edit Diary</Text>
              </Pressable>
              <Pressable style={styles.menuItem} accessibilityRole="button" onPress={() => { setIsDiaryMenuVisible(false); Alert.alert('Delete diary', 'Deleting diaries is not available yet.'); }}>
                <Trash2 color="#DC2626" size={19} /><Text style={[styles.menuText, styles.deleteText]}>Delete Diary</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </View>
  );

  const diaryMenuOverlays = (
    <>
      {isDiaryMenuVisible && <Pressable style={styles.menuDismiss} onPress={() => setIsDiaryMenuVisible(false)} accessibilityRole="button" accessibilityLabel="Close diary options" />}
      <EditDiarySheet visible={isEditDiaryVisible} diary={currentDiary} isSaving={isUpdating} onClose={() => setIsEditDiaryVisible(false)} onSave={updateDiary} />
    </>
  );

  if (error) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorTitle}>Unable to Load Entries</Text>
        <Text style={styles.errorMessage}>{error.message || 'Something went wrong'}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={refetch}>
          <Text style={styles.retryButtonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#8B5CF6" />
        <Text style={styles.loadingText}>Loading your entries...</Text>
      </View>
    );
  }

  if ((!entries || visibleEntriesCount === 0) && !params.friendId) {
    return (
      <View style={styles.container}>
        {renderHeader(false)}
        {diaryMenuOverlays}
        <View style={styles.emptyContainer}>
          <Image
            source={require('@/assets/illustrations/empty-diary.png')}
            style={styles.emptyIllustration}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
            accessible={false}
          />
          <Text style={styles.emptyText}>No entries in {diaryName || 'this diary'}</Text>
          <Text style={styles.emptySubtext}>Capture memories to see them here.</Text>
          <TouchableOpacity
            style={styles.captureButton}
            onPress={handleStartCapturing}
          >
            <Text style={styles.captureButtonText}>Start Capturing</Text>
          </TouchableOpacity>
        </View>
        {openingTransition}
      </View>
    );
  }

  return (
    <EntryPage>
      <Animated.View style={styles.container}>
        {renderHeader(true)}
        {diaryMenuOverlays}

        <View style={styles.content}>
          <FlashList
            ref={flashListRef}
            data={Object.keys(filteredEntriesByDate)}
            contentContainerStyle={{
              ...styles.contentContainer,
              paddingTop: Math.max(0, headerHeight - verticalScale(16)),
              ...(responsive.isTablet && {
                paddingHorizontal: responsive.contentPadding,
                maxWidth: responsive.maxContentWidth,
                alignSelf: 'center' as const,
                width: '100%',
              }),
            }}
            keyExtractor={(item) => item}
            scrollEnabled={!isMusicPlayerVisible}
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={() => (
              isFetchingNextPage ? (
                <View style={styles.footerLoading}>
                  <ActivityIndicator size="small" color="#8B5CF6" />
                </View>
              ) : null
            )}
            ListEmptyComponent={() => (
              selectedFriend ? (
                <EmptyFriendVault friendName={selectedFriend.label} />
              ) : (
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>No entries found</Text>
                </View>
              )
            )}
            renderItem={({ item }) => {
              const dateEntries = filteredEntriesByDate[item];
              if (!dateEntries || dateEntries.length === 0) {
                return null;
              }

              const [year, month, day] = item.split('-').map(Number);
              const entriesDate = new Date(year, month - 1, day);
              if (isNaN(entriesDate.getTime())) return null;

              return (
                <View>
                  <View style={styles.listHeader}>
                    <DateContainer date={entriesDate} />
                  </View>
                  {dateEntries.map((entry) => {
                    if (!entry?.id) return null;

                    return (
                      <VaultEntryCard
                        entry={entry as EntryWithProfile}
                        key={entry.id}
                        onRetry={retryEntry}
                        onMusicPress={handleMusicPress}
                        onLongPress={handleEntryActions}
                      />
                    );
                  })}
                </View>
              );
            }}
          />
        </View>

        {unseenEntryIds.size > 0 && (
          <NewEntriesIndicator
            count={unseenEntryIds.size}
            onPress={scrollToTop}
            visible={unseenEntryIds.size > 0}
          />
        )}

        {isPopupVisible && selectedEntryId && (
          <>
            {popupType === 'reactions' && (
              <EntryReactionsPopup
                isVisible={true}
                entryId={selectedEntryId}
                onClose={hidePopup}
              />
            )}
            {popupType === 'comments' && (
              <EntryCommentsPopup
                isVisible={true}
                entryId={selectedEntryId}
                onClose={hidePopup}
              />
            )}
          </>
        )}

        {selectedMusic && (
          <AudioPreviewPopover
            music={selectedMusic}
            isVisible={isMusicPlayerVisible}
            onClose={closeMusicPlayer}
          />
        )}

        <FriendFilterPopover
          isVisible={isFriendFilterVisible}
          onClose={() => setIsFriendFilterVisible(false)}
          options={friendOptions}
          selectedFriendId={selectedFriendId}
          onSelect={handleFriendFilterSelect}
        />
      </Animated.View>
      {openingTransition}
    </EntryPage>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingVertical: verticalScale(30),
  },
  listHeader: {
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    marginVertical: verticalScale(8)
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: scale(16),
    paddingTop: verticalScale(50),
    paddingBottom: verticalScale(12),
  },
  headerBackButton: {
    padding: scale(10),
    backgroundColor: Colors.white,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: 100,
  },
  headerActionsAnchor: { position: 'relative' },
  headerActions: { flexDirection: 'row', borderRadius: 999, overflow: 'hidden' },
  glassContrast: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(248, 250, 252, 0.9)' },
  headerActionsSheen: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(71, 85, 105, 0.025)' },
  headerActionsBorder: { ...StyleSheet.absoluteFill, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.35)' },
  headerAction: { paddingHorizontal: scale(16), paddingVertical: verticalScale(10), alignItems: 'center', justifyContent: 'center' },
  singleHeaderAction: { width: scale(44), height: scale(44), paddingHorizontal: 0, paddingVertical: 0 },
  menuDismiss: { ...StyleSheet.absoluteFill, zIndex: 2 },
  diaryMenu: { position: 'absolute', right: 0, top: '100%', marginTop: verticalScale(8), minWidth: scale(180), borderRadius: scale(18), overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.35)' },
  menuSheen: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(71, 85, 105, 0.025)' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: scale(12), paddingHorizontal: scale(16), paddingVertical: verticalScale(10) },
  menuText: { color: '#334155', fontFamily: 'Figtree-SemiBold', fontSize: scale(14) },
  deleteText: { color: '#DC2626' },
  content: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#64748B',
    marginTop: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 16,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#8B5CF6',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emptyIllustration: {
    width: scale(150),
    height: scale(150),
    marginBottom: verticalScale(12),
  },
  emptyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 16,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  captureButton: {
    backgroundColor: '#8B5CF6',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 36,
  },
  captureButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  footerLoading: {
    paddingVertical: verticalScale(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
});
