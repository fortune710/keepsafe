import { MusicTag } from "@/types/capture";
import { useEffect, useRef, useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Text, StyleSheet, View, FlatList } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { MusicListItem } from "../music/music-list-item";
import { Input } from "@/components/ui/input";
import { scale, verticalScale } from "react-native-size-matters";
import Skeleton, { SkeletonText } from "@/components/ui/skeleton";

interface MusicTabProps {
    isLoading: boolean
    musicQuery: string;
    searchPending?: boolean;
    onMusicQueryChange: (query: string) => void;
    musicTags: MusicTag[];
    onSelectMusic: (music: MusicTag) => void;
}

export default function MusicTab({ isLoading, musicQuery, searchPending = false, onMusicQueryChange, musicTags, onSelectMusic }: MusicTabProps) {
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
                <KeyboardAvoidingView behavior="padding">
                    <Input
                        value={musicQuery}
                        onChangeText={onMusicQueryChange}
                        placeholder="Enter music tags..."
                        style={[styles.input]}
                        autoFocus
                        keyboardType="web-search"
                    />
                </KeyboardAvoidingView>
            }
            ListEmptyComponent={<View style={styles.emptyList}><EmptyComponent hasQuery={Boolean(musicQuery.trim())} /></View>}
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

/**
 * Shows a prompt before searching or guidance when a search has no matches.
 */
function EmptyComponent({ hasQuery }: { hasQuery: boolean }) {
    return (
        <View style={styles.emptyContainer}>
            <Image
                source={require("@/assets/illustrations/empty-music.png")}
                style={styles.emptyIllustration}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
                accessible={false}
            />
            <Text style={styles.emptyText}>{hasQuery ? "No songs found" : "Find your music"}</Text>
            <Text style={styles.emptySubtext}>
                {hasQuery ? "Try a different song or artist." : "Search for a song or artist to add to your memory."}
            </Text>
        </View>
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
        borderWidth: 1,
        borderColor: "#E2E8F0",
        borderRadius: 12,
        padding: 12,
        fontSize: 16,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 32,
        paddingVertical: verticalScale(24),
    },
    emptyList: { flex: 1 },
    emptyIllustration: {
        width: scale(150),
        height: scale(150),
        marginBottom: verticalScale(12),
    },
    emptyText: {
        fontSize: 20,
        fontWeight: "600",
        color: "#1E293B",
        marginBottom: 8,
        textAlign: "center",
    },
    emptySubtext: {
        fontSize: 16,
        color: "#64748B",
        textAlign: "center",
        lineHeight: 22,
    },
    listHeader: { marginBottom: 10 },
    flashListStyle: { paddingVertical: 10, height: verticalScale(570) },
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
