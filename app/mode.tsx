import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { useSettings } from '../src/settings';
import { useTheme, radius, spacing } from '../src/theme';
import { isValidSignalingUrl } from '../src/utils/signalingUrl';

/**
 * Mode selection: Viewer Mode (watch cameras) or Camera Mode (this phone
 * acts as a camera). Unconfigured setups are routed to pairing first.
 */
export default function ModeScreen() {
  const router = useRouter();
  const { colors, radius: r } = useTheme();
  const { settings } = useSettings();

  const configured =
    isValidSignalingUrl(settings.signalingUrl) &&
    settings.token.trim().length > 0 &&
    settings.cameraId.trim().length > 0;

  const open = (path: string) => {
    if (path === '/camera' && !settings.cameraDeviceId.trim() && configured) {
      // Camera devices pair first (QR / pairing code) to get a room id.
      router.push('/camera-pair' as never);
      return;
    }
    if (configured) {
      router.push(path as never);
      return;
    }
    router.push({ pathname: '/pair', params: { redirect: path } } as never);
  };

  const modes = [
    {
      icon: 'eye' as const,
      title: 'Viewer Mode',
      body: 'Watch your cameras live, review what happened and stay in control.',
      cta: 'Open viewer',
      onPress: () => open('/home'),
    },
    {
      icon: 'camera' as const,
      title: 'Camera Mode',
      body: 'Turn this phone into a camera. It only captures while someone is watching.',
      cta: 'Open camera',
      onPress: () => open('/camera'),
    },
  ];

  return (
    <Screen title="Choose a mode" eyebrow="FarView" onBack={() => router.back()}>
      <Text style={[styles.lead, { color: colors.textMuted }]}>
        You can switch modes at any time from Settings.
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
