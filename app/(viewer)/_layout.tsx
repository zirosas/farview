import { Redirect, Slot, usePathname, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { Icon, type IconName } from '../../src/components/Icon';
import { useTheme, spacing } from '../../src/theme';

/**
 * Viewer shell: four tabs (Home, Cameras, Activity, Settings) rendered by a
 * dependency-free custom tab bar. The connection controller and the device
 * registry live in the root layout (`app/_layout.tsx`) so live sessions and
 * pairing state survive tab switches and pushes.
 */

const TABS: Array<{
  route: string;
  label: string;
  icon: IconName;
}> = [
  { route: '/home', label: 'Home', icon: 'home' },
  { route: '/cameras', label: 'Cameras', icon: 'camera' },
  { route: '/events', label: 'Activity', icon: 'activity' },
  { route: '/settings', label: 'Settings', icon: 'gear' },
];

export default function ViewerLayout() {
  const pathname = usePathname();
  const { ready, session } = useAuth();
  const { colors } = useTheme();
  // The live view is a focused screen: no tab bar.
  const showTabs =
    !pathname.startsWith('/live') &&
    !pathname.startsWith('/camera-settings') &&
    !pathname.startsWith('/devices') &&
    !pathname.startsWith('/account');

  if (!ready) {
    return (
      <View style={[styles.flex, styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (!session) {
    return (
      <Redirect
        href={
          {
            pathname: '/auth/sign-in',
            params: { next: pathname },
          } as never
        }
      />
    );
  }

  return (
    <View style={styles.flex}>
      <Slot />
      {showTabs ? <TabBar /> : null}
    </View>
  );
}

function TabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.tabBar,
        {
          backgroundColor: colors.bgElevated,
          borderColor: colors.border,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.route);
        return (
          <Pressable
            key={tab.route}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) router.replace(tab.route as never);
            }}
            style={({ pressed }) => [styles.tab, pressed && { opacity: 0.6 }]}
          >
            <Icon
              name={tab.icon}
              size={22}
              color={active ? colors.primary : colors.textFaint}
            />
            <Text
              style={[
                styles.tabLabel,
                { color: active ? colors.primary : colors.textFaint },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: spacing.sm,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: spacing.xs,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
