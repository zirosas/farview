import { Redirect, useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../src/auth/AuthProvider';
import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { useSettings } from '../src/settings';
import { useTheme, radius, spacing } from '../src/theme';

/**
 * Mode selection: watch cameras or use this phone as a camera. Both roles need
 * the Google account session, so this screen is only reachable while signed in.
 * The choice is persisted, so later launches skip this screen. This screen is
 * always reachable from Settings / Camera.
 */
export default function ModeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { settings, update } = useSettings();
  const { ready, session } = useAuth();

  if (!ready) return null;
  if (!session) {
    return (
      <Redirect
        href={
          {
            pathname: '/auth/sign-in',
            params: { next: '/mode' },
          } as never
        }
      />
    );
  }

  const openViewer = () => {
    update({ mode: 'viewer' });
    router.replace('/home');
  };

  const openCamera = () => {
    update({ mode: 'camera' });
    if (settings.cameraDeviceId.trim()) {
      router.replace('/camera');
    } else {
      router.replace('/camera-pair');
    }
  };

  const modes = [
    {
      icon: 'eye' as const,
      title: 'Viewer',
      body: 'Watch your cameras live and check in whenever you like.',
      cta: 'Open Home',
      onPress: openViewer,
    },
    {
      icon: 'camera' as const,
      title: 'Camera',
      body: 'Register this phone with the same Google account as your viewer. Capture only runs while someone is watching.',
      cta: settings.cameraDeviceId.trim() ? 'Open camera' : 'Register camera',
      onPress: openCamera,
    },
  ];

  return (
    <Screen title="Choose a mode" eyebrow="FarView" onBack={() => router.back()}>
      <Text style={[styles.lead, { color: colors.textMuted }]}>
        Choose Viewer to watch your cameras, or Camera to use this phone as a
        live camera. You can switch modes at any time from Settings.
      </Text>
      <View style={styles.modeRow}>
        {modes.map((mode) => (
          <Pressable
            key={mode.title}
            accessibilityRole="button"
            onPress={mode.onPress}
            style={({ pressed }) => [
              styles.modeCard,
              { backgroundColor: colors.panel, borderColor: colors.border },
              pressed && { opacity: 0.75 },
            ]}
          >
            <View style={[styles.modeIcon, { backgroundColor: colors.primarySoft }]}>
              <Icon name={mode.icon} size={24} color={colors.primary} />
            </View>
            <Text style={[styles.modeTitle, { color: colors.text }]}>
              {mode.title}
            </Text>
            <Text style={[styles.modeBody, { color: colors.textFaint }]}>
              {mode.body}
            </Text>
            <View style={styles.modeCta}>
              <Text style={[styles.modeCtaText, { color: colors.primary }]}>
                {mode.cta}
              </Text>
              <Icon name="arrowRight" size={14} color={colors.primary} />
            </View>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: {
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: spacing.xs,
  },
  modeRow: {
    gap: spacing.md,
  },
  modeCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modeIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: {
    fontSize: 19,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  modeBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  modeCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.xs,
  },
  modeCtaText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
