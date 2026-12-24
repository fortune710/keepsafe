import { MusicTag } from "@/types/capture";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, StyleSheet, View, FlatList } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { MusicListItem } from "../music/music-list-item";
import { Input } from "@/components/ui/input";
import { scale, verticalScale } from "react-native-size-matters";
import Skeleton, { SkeletonText } from "@/components/ui/skeleton";
import { GlassSurface } from "@/components/glass-surface";
import { Search } from "lucide-react-native";

interface MusicTabProps {
    isLoading: boolean
    musicQuery: string;
    searchPending?: boolean;
    error?: boolean;
    onRetry?: () => void;
    onMusicQueryChange: (query: string) => void;
    musicTags: MusicTag[];
    onSelectMusic: (music: MusicTag) => void;
}

export default function MusicTab({ isLoading, musicQuery, searchPending = false, error = false, onRetry, onMusicQueryChange, musicTags, onSelectMusic }: MusicTabProps) {
    const player = useAudioPlayer(null, { updateInterval: 100 });
    const status = useAudioPlayerStatus(player);
    const [activeId, setActiveId] = useState<number | null>(null);
    const [playRequested, setPlayRequested] = useState(false);
    const playRequestedRef = useRef(false);
    const activePreview = useRef<{ id: number; uri: string } | null>(null);
    const requestId = useRef(0);

    useEffect(() => {
        const subscription = player.addListener('playbackStatusUpdate', (update) => {
            if (update.error || update.didJustFinish) {
                if (update.error) activePreview.current = null;
                playRequestedRef.current = false;
                setPlayRequested(false);
            }
        });
        return () => subscription.remove();
    }, [player]);

    useEffect(() => () => {
        requestId.current += 1;
    }, []);

    const togglePreview = async (music: MusicTag) => {
        if (!music.preview) return;
        const request = ++requestId.current;
        try {
            // A failed source must be replaced before it can be retried.
            if (status.error) activePreview.current = null;
            const current = activePreview.current;
            if (current?.id === music.id && current.uri === music.preview) {
                if (playRequestedRef.current || status.playing) {
                    player.pause();
                    playRequestedRef.current = false;
                    setPlayRequested(false);
                    return;
                }
                if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration)) {
                    await player.seekTo(0);
                    if (request !== requestId.current) return;
                }
            } else {
                player.pause();
                player.replace({ uri: music.preview });
                activePreview.current = { id: music.id, uri: music.preview };
                setActiveId(music.id);
            }
            player.play();
            playRequestedRef.current = true;
            setPlayRequested(true);
        } catch {
            activePreview.current = null;
            playRequestedRef.current = false;
            setPlayRequested(false);
            Alert.alert('Audio Error', 'Unable to play this preview. Please try again.');
        }
    };

    return (
        <FlatList
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
                    <View style={styles.searchBox}>
                    <GlassSurface intensity={90} tint="light" style={StyleSheet.absoluteFill} pointerEvents="none" />
                    <Search color="#94A3B8" strokeWidth={3} size={20} style={styles.searchIcon} />
                    <Input
                        value={musicQuery}
                        onChangeText={onMusicQueryChange}
                        placeholder="Enter music tags..."
                        style={styles.input}
                        keyboardType="web-search"
                        accessibilityLabel="Search songs"
                    />
                    </View>
            }
            ListEmptyComponent={
                <View style={styles.emptyContainer}>
                    <Text style={styles.emptySubtext}>
                        {error ? 'Could not load songs.' : musicQuery.trim() ? 'No songs found' : 'No songs available right now.'}
                    </Text>
                    {!error && musicQuery.trim() ? <Text style={styles.emptySubtext}>Try a different song or artist.</Text> : null}
                    {error && onRetry ? <Pressable accessibilityRole="button" onPress={onRetry}><Text style={styles.retryText}>Try again</Text></Pressable> : null}
                </View>
            }
            data={isLoading || searchPending ? new Array(10) : musicTags}
            renderItem={({ item }) => {
                if (isLoading || searchPending) return <LoadingComponent />

                return (
                    <MusicListItem
                        onPress={(music) => {
                            requestId.current += 1;
                            player.pause();
                            playRequestedRef.current = false;
                            setPlayRequested(false);
                            onSelectMusic(music);
                        }}
                        music={item}
                        isPreviewPlaying={activeId === item.id && (playRequested || status.playing)}
                        previewProgress={activeId === item.id && status.duration > 0
                            ? Math.max(0, Math.min(1, status.currentTime / status.duration)) : 0}
                        onTogglePreview={togglePreview}
                    />
                )
            }}
            ListFooterComponent={isLoading || musicTags.length > 0 ? <View style={styles.listFooter} /> : null}
            ListHeaderComponentStyle={styles.listHeader}
            contentContainerStyle={styles.listContentContainer}
            style={styles.flashListStyle}
        />
    )
}

function LoadingComponent() {
    return (
        <View style={styles.loadingMusicItem}>
            <Skeleton
                width={scale(40)}
                height={verticalScale(35)}
            />

            <SkeletonText lines={2} />
        </View>
    )
}

const styles = StyleSheet.create({
    input: {
        borderWidth: 0,
        paddingVertical: 12,
        paddingLeft: 48,
        fontSize: scale(14),
        fontFamily: 'Figtree-SemiBold',
    },
    searchBox: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0', justifyContent: 'center' },
    searchIcon: { position: 'absolute', left: 16, zIndex: 1 },
    emptyContainer: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 32,
        paddingVertical: verticalScale(24),
    },
    emptySubtext: {
        fontSize: 16,
        color: "#64748B",
        textAlign: "center",
        lineHeight: 22,
    },
    retryText: { color: '#7C3AED', fontSize: 16, fontWeight: '600', marginTop: 12 },
    listHeader: { marginBottom: 10 },
    flashListStyle: { paddingVertical: 10, height: verticalScale(570), flexShrink: 1 },
    listContentContainer: { flexGrow: 1, paddingVertical: 10, paddingHorizontal: scale(16) },
    loadingMusicItem: {
        display: "flex",
        flexDirection: "row",
        gap: 10,
        marginVertical: 7
    },
    listFooter: {
        height: 30,
        paddingVertical: verticalScale(120)
    }
})
