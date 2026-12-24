import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { verticalScale } from 'react-native-size-matters';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import AudioPreview from './audio-preview-player';
import { ScrollingMusicText } from './scrolling-music-text';

export interface MusicTag {
  id: number;
  title: string;
  duration: number;
  preview: string;
  artist: string;
  cover: string;
}

interface MusicPopoverProps {
  isVisible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  music: MusicTag;
}

/** Displays an accessible preview of the selected song. */
export default function AudioPreviewPopover({ isVisible, onClose, onDismiss, music }: MusicPopoverProps) {
  return (
    <BottomSheet visible={isVisible} onClose={onClose} onDismiss={onDismiss} title="Now Playing">
      <View style={styles.content}>
        <View style={styles.previewContainer}>
          {isVisible ? <AudioPreview canvasRadius={35} audioSource={music.preview} /> : null}
        </View>
        <View style={styles.musicContainer}>
          <Image source={{ uri: music.cover }} style={styles.coverImage} accessibilityLabel={`${music.title} album artwork`} />
          <View style={styles.textContainer}>
            <View style={styles.titleWindow}>
              <ScrollingMusicText text={music.title} style={styles.musicTitle} centered active={isVisible} />
            </View>
            <Text style={styles.musicArtist}>{music.artist}</Text>
          </View>
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingBottom: verticalScale(24) },
  musicContainer: { alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 280, marginVertical: verticalScale(18), gap: 10 },
  previewContainer: { width: '100%', justifyContent: 'center', alignItems: 'center', marginVertical: verticalScale(10) },
  coverImage: { width: 50, height: 50, borderRadius: 12 },
  textContainer: { alignItems: 'center', width: '100%' },
  titleWindow: { width: '100%', overflow: 'hidden' },
  musicTitle: { fontSize: 18, fontWeight: '600', color: '#1E293B', textAlign: 'center' },
  musicArtist: { fontSize: 14, color: '#64748B', textAlign: 'center' },
});
