import { MusicTag } from "@/types/capture"
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { Image } from "expo-image";
import { scale, verticalScale } from "react-native-size-matters";
import { ScrollingMusicText } from "../music/scrolling-music-text";

interface MusicCanvasItemProps {
    music: MusicTag;
    onPress?: () => void;
}

export function MusicCanvasItem({ music, onPress }: MusicCanvasItemProps) {
    return (
        <TouchableOpacity style={styles.musicContainer} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Preview ${music.title} by ${music.artist}`} disabled={!onPress}>
            <Image source={{ uri: music.cover }} style={styles.musicImage} />
            <View style={styles.textWindow}>
                <ScrollingMusicText style={styles.textStyle} text={`${music.title} - ${music.artist}`} />
            </View>
        </TouchableOpacity>
    )
}


const styles = StyleSheet.create({
    musicContainer: {
        paddingVertical: verticalScale(6),
        paddingHorizontal: scale(14),
        backgroundColor: "black",
        borderRadius: 45,
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        width: scale(190),
        maxWidth: scale(190),
    },
    musicImage: {
        width: scale(22),
        height: verticalScale(20),
        borderRadius: 4
    },
    textWindow: { flex: 1, minWidth: 0, marginLeft: scale(7), justifyContent: 'center', overflow: 'hidden' },
    textStyle: {
        fontSize: scale(12),
        color: "white",
        fontWeight: "500",
        lineHeight: scale(16),
        includeFontPadding: false,
    },
})
