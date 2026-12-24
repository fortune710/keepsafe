import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import * as VideoThumbnails from 'expo-video-thumbnails';
import type { MediaType } from '@/types/media';

/** Displays a blurred version of the media while its full preview prepares. */
export function MediaLoadingPlaceholder({ uri, type, facing }: { uri?: string; type: MediaType; facing?: 'front' | 'back' }) {
  const [thumbnail, setThumbnail] = useState<string>();

  useEffect(() => {
    setThumbnail(undefined);
    if (!uri || type !== 'video') return;
    let active = true;
    void VideoThumbnails.getThumbnailAsync(uri, { time: 0 }).then(
      (result) => { if (active) setThumbnail(result.uri); },
      () => {},
    );
    return () => { active = false; };
  }, [uri, type]);

  const previewUri = type === 'photo' ? uri : type === 'video' ? thumbnail : undefined;
  return (
    <View accessibilityLabel="Preparing capture" pointerEvents="none" style={styles.placeholder}>
      {previewUri ? <Image testID="blurred-media-placeholder" source={{ uri: previewUri }} blurRadius={20} contentFit="cover" style={[StyleSheet.absoluteFill, type === 'photo' && facing === 'front' && { transform: [{ scaleX: -1 }] }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#EDE9F6', overflow: 'hidden' },
});
