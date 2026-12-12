import { ReplayScreenShield } from '@/components/replay-screen-shield';
import { isReplaySafeNavigatorScreen } from '@/lib/analytics/replay';
import { Tabs, useSegments } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { GlassSurface } from '@/components/glass-surface';
import { getFocusedRouteNameFromRoute } from 'expo-router/react-navigation';
import { PlatformPressable } from 'expo-router/react-navigation';
import { Colors } from '@/lib/constants';
import { scale } from 'react-native-size-matters';
import { CalendarIcon } from '@/components/icons/calendar-icon';
import { DiaryIcon } from '@/components/icons/diary-icon';
import { CaptureIcon } from '@/components/icons/capture-icon';
import { FriendsIcon } from '@/components/icons/friends-icon';
import { SettingsIcon } from '@/components/icons/settings-icon';
import { TAB_BAR_BOTTOM, TAB_BAR_HEIGHT } from '@/constants/tab-bar';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

const TAB_BAR_RADIUS = scale(42);
const TAB_ICON_SIZE = scale(22);
const TAB_NAMES = ['calendar', 'diary', 'capture', 'friends', 'settings'];

function TabIcon({ children }: { focused: boolean; children: ReactNode }) {
  return (
    <View style={styles.tabIconWrapper}>
      {children}
    </View>
  );
}

const TAB_BAR_STYLE = {
  position: 'absolute' as const,
  marginHorizontal: scale(10),
  paddingHorizontal: scale(10),
  paddingBottom: 0,
  left: scale(100),
  right: scale(100),
  bottom: TAB_BAR_BOTTOM,
  height: TAB_BAR_HEIGHT,
  borderRadius: TAB_BAR_RADIUS,
  backgroundColor: 'transparent',
  overflow: 'hidden' as const,
  elevation: 8,
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 6 },
  shadowOpacity: 0.12,
  shadowRadius: 16,
  display: 'flex' as const,
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
};

export default function TabsLayout() {
  const segments: readonly string[] = useSegments();
  const activeIndex = Math.max(0, TAB_NAMES.indexOf(segments[1] ?? 'capture'));
  const [barWidth, setBarWidth] = useState(0);
  const indicatorX = useSharedValue(0);
  const indicatorStretch = useSharedValue(1);
  const initialized = useRef(false);
  useEffect(() => {
    if (!barWidth) return;
    const itemWidth = (barWidth - scale(20)) / TAB_NAMES.length;
    const nextX = scale(10) + itemWidth * (activeIndex + 0.5) - scale(30);
    if (!initialized.current) {
      indicatorX.value = nextX;
      initialized.current = true;
      return;
    }
    indicatorX.value = withSpring(nextX, { damping: 22, stiffness: 280, mass: 0.8, reduceMotion: ReduceMotion.System });
    indicatorStretch.value = withSequence(
      withTiming(1.14, { duration: 90, reduceMotion: ReduceMotion.System }),
      withSpring(1, { damping: 16, stiffness: 350, reduceMotion: ReduceMotion.System })
    );
  }, [activeIndex, barWidth, indicatorStretch, indicatorX]);
  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }, { scaleX: indicatorStretch.value }],
  }));
  return (
    <Tabs
      screenLayout={({ route, children }) => (
        <ReplayScreenShield allow={isReplaySafeNavigatorScreen('tabs', route.name)}>{children}</ReplayScreenShield>
      )}
      initialRouteName="capture"
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        tabBarShowLabel: false,
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: '#475569',
        tabBarStyle: TAB_BAR_STYLE,
        tabBarBackground: () => (
          <View style={StyleSheet.absoluteFill} onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}>
            <GlassSurface
              intensity={95}
              tint="light"
              experimentalBlurMethod="dimezisBlurView"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.glassSheen} />
            <View style={styles.glassBorder} pointerEvents="none" />
            {barWidth > 0 && <Animated.View pointerEvents="none" style={[styles.tabIndicator, indicatorStyle]}>
              <GlassSurface intensity={70} tint="light" experimentalBlurMethod="dimezisBlurView" style={styles.tabIconGlass} />
              <View style={styles.tabIconSheen} />
            </Animated.View>}
          </View>
        ),
        tabBarButton: (props) => (
          <PlatformPressable {...props} pressColor={typeof props.pressColor === 'string' ? props.pressColor : undefined} style={[props.style, styles.tabButton]} />
        ),
      }}
    >
      <Tabs.Screen
        name="calendar"
        options={{
          tabBarIcon: ({ color, focused }) => (
            <TabIcon focused={focused}>
              <CalendarIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
            </TabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="diary"
        options={({ route }) => {
          const focusedRouteName = getFocusedRouteNameFromRoute(route) ?? 'index';
          return {
            tabBarIcon: ({ color, focused }) => (
              <TabIcon focused={focused}>
                <DiaryIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </TabIcon>
            ),
            tabBarStyle: focusedRouteName === 'index' ? TAB_BAR_STYLE : { display: 'none' },
          };
        }}
      />
      <Tabs.Screen
        name="capture"
        listeners={({ navigation }) => ({
          tabPress: (event) => {
            event.preventDefault();
            navigation.navigate('capture', { screen: 'index' });
          },
        })}
        options={({ route }) => {
          const focusedRouteName = getFocusedRouteNameFromRoute(route) ?? 'index';
          return {
            popToTopOnBlur: true,
            tabBarAccessibilityLabel: 'Capture',
            tabBarIcon: ({ color, focused }) => (
              <TabIcon focused={focused}>
                <CaptureIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </TabIcon>
            ),
            tabBarStyle: focusedRouteName === 'details' ? { display: 'none' } : TAB_BAR_STYLE,
          };
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          tabBarIcon: ({ color, focused }) => (
            <TabIcon focused={focused}>
              <FriendsIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE + 7} />
            </TabIcon>
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={({ route }) => {
          const focusedRouteName = getFocusedRouteNameFromRoute(route) ?? 'index';
          return {
            tabBarIcon: ({ color, focused }) => (
              <TabIcon focused={focused}>
                <SettingsIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </TabIcon>
            ),
            tabBarStyle: focusedRouteName === 'index' ? TAB_BAR_STYLE : { display: 'none' },
          };
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  glassSheen: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(71, 85, 105, 0.025)',
  },
  glassBorder: {
    ...StyleSheet.absoluteFill,
    borderRadius: TAB_BAR_RADIUS,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
  },
  tabIconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: scale(60),
    height: scale(52),
    borderRadius: scale(24),
  },
  tabIconGlass: {
    ...StyleSheet.absoluteFill,
    borderRadius: scale(24),
    overflow: 'hidden',
  },
  tabIndicator: {
    position: 'absolute',
    left: 0,
    top: '50%',
    marginTop: -scale(26),
    width: scale(60),
    height: scale(52),
  },
  tabIconSheen: {
    ...StyleSheet.absoluteFill,
    borderRadius: scale(24),
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(148, 163, 184, 0.28)',
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
