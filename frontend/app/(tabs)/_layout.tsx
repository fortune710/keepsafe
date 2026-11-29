import { ReplayScreenShield } from '@/components/replay-screen-shield';
import { isReplaySafeNavigatorScreen } from '@/lib/analytics/replay';
import { Tabs } from 'expo-router';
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

const TAB_BAR_RADIUS = scale(42);
const TAB_ICON_SIZE = scale(22);
const TAB_ITEM_ACTIVE_BACKGROUND = 'rgba(15, 23, 42, 0.08)';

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
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: TAB_BAR_STYLE,
        tabBarBackground: () => (
          <View style={StyleSheet.absoluteFill}>
            <GlassSurface
              intensity={95}
              tint="light"
              experimentalBlurMethod="dimezisBlurView"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.glassSheen} />
            <View style={styles.glassBorder} pointerEvents="none" />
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
            <View style={[styles.tabIconWrapper, focused && styles.tabIconWrapperActive]}>
              <CalendarIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="diary"
        options={({ route }) => {
          const focusedRouteName = getFocusedRouteNameFromRoute(route) ?? 'index';
          return {
            tabBarIcon: ({ color, focused }) => (
              <View style={[styles.tabIconWrapper, focused && styles.tabIconWrapperActive]}>
                <DiaryIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </View>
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
              <View style={[styles.tabIconWrapper, focused && styles.tabIconWrapperActive]}>
                <CaptureIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </View>
            ),
            tabBarStyle: focusedRouteName === 'details' ? { display: 'none' } : TAB_BAR_STYLE,
          };
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.tabIconWrapper, focused && styles.tabIconWrapperActive]}>
              <FriendsIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE + 7} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={({ route }) => {
          const focusedRouteName = getFocusedRouteNameFromRoute(route) ?? 'index';
          return {
            tabBarIcon: ({ color, focused }) => (
              <View style={[styles.tabIconWrapper, focused && styles.tabIconWrapperActive]}>
                <SettingsIcon color={typeof color === 'string' ? color : Colors.textMuted} size={TAB_ICON_SIZE} />
              </View>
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
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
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
  tabIconWrapperActive: {
    backgroundColor: TAB_ITEM_ACTIVE_BACKGROUND,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
