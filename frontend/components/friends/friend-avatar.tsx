import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { getDefaultAvatarUrl } from '@/lib/utils';

/** Keeps the last loaded portrait visible while its replacement loads. */
export function FriendAvatar({ uri, previousUri, name, style }: { uri: string; previousUri?: string; name: string; style?: StyleProp<ViewStyle> }) {
  const [shown, setShown] = useState<string | null>(null);
  const [candidate, setCandidate] = useState(uri);
  const [failed, setFailed] = useState(false);
  const [checkingCache, setCheckingCache] = useState(!!previousUri && previousUri !== uri);
  useEffect(() => {
    let active = true;
    setCandidate(uri);
    setFailed(false);
    if (Platform.OS === 'web' || !previousUri || previousUri === uri) { setCheckingCache(false); return () => { active = false; }; }
    setCheckingCache(true);
    void Image.getCachePathAsync(previousUri).then(path => {
      if (active && path) setShown(current => current ?? (path.startsWith('file:') ? path : `file://${path}`));
    }).catch(() => undefined).finally(() => { if (active) setCheckingCache(false); });
    return () => { active = false; };
  }, [uri, previousUri]);
  const fallback = getDefaultAvatarUrl(name || 'U');
  return (
    <View style={[styles.avatar, style]}>
      {shown && shown !== candidate ? <Image source={{ uri: shown }} cachePolicy="memory-disk" style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} onError={() => {
        setShown(null);
        if (failed && candidate !== fallback) { setFailed(false); setCandidate(fallback); }
      }} /> : null}
      {!shown && !failed ? <View testID="friend-avatar-skeleton" style={[StyleSheet.absoluteFill, styles.skeleton]} /> : null}
      {!checkingCache && !failed && candidate ? <Image key={candidate} source={{ uri: candidate }} cachePolicy="memory-disk"
        style={[StyleSheet.absoluteFill, candidate !== shown && styles.hidden]} contentFit="cover" accessible={false}
        onLoad={() => setShown(candidate)}
        onError={() => {
          if (shown && shown !== candidate) { setFailed(true); return; }
          setShown(null);
          if (candidate !== fallback) setCandidate(fallback);
          else setFailed(true);
        }}
      /> : null}
      {!shown && failed ? <View testID="friend-avatar-fallback" style={[StyleSheet.absoluteFill, styles.skeleton]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', backgroundColor: '#F1F5F9' },
  skeleton: { backgroundColor: '#E1E9EE' },
  hidden: { opacity: 0 },
});
