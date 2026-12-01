import { useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../src/components/Button';
import { Icon } from '../src/components/Icon';
import { Logo } from '../src/components/Logo';
import { APP_VERSION } from '../src/config';
import { useSettings } from '../src/settings';
import { useTheme, spacing } from '../src/theme';

/**
 * Welcome / onboarding: FarView logo, tagline and a short product
 * introduction. FarView works without an account, so there is a single
 * "Get started" action (no fake sign-in).
 */
export default function WelcomeScreen() {
  const router = useRouter();
  const { colors, spacing: sp, radius: r } = useTheme();
  const insets = useSafeAreaInsets();
  const { settings } = useSettings();

  const hasSetup = Boolean(
    settings.signalingUrl.trim() && settings.token.trim(),
  );

  const bullets: Array<{ icon: 'eye' | 'camera' | 'shield'; title: string; body: string }> = [
    {
      icon: 'eye',
      title: 'See your home live',
      body: 'Watch any paired phone camera in real time, from anywhere.',
    },
    {
      icon: 'camera',
      title: 'Spare phone becomes a camera',
      body: 'Capture stays off until you actually open the live view.',
    },
    {
      icon: 'shield',
      title: 'Private by design',
      body: 'Direct, encrypted video. Credentials stay on your devices.',
    },
  ];

  return (
    <View style={[styles.safe, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={[styles.hero, { paddingHorizontal: sp.xl }]}>
        <Logo size={56} />
        <Text style={[styles.tagline, { color: colors.primary }]}>
          See what matters.
        </Text>
        <Text style={[styles.intro, { color: colors.textMuted }]}>
          FarView is a smart security camera app for the phones you already
          own. Pair two devices and keep an eye on what matters — no cloud
          account, no complicated setup.
        </Text>
      </View>

      <View style={[styles.bullets, { paddingHorizontal: sp.xl }]}>
        {bullets.map((bullet) => (
          <View key={bullet.title} style={styles.bullet}>
            <View style={[styles.bulletIcon, { backgroundColor: colors.primarySoft }]}>
              <Icon name={bullet.icon} size={18} color={colors.primary} />
            </View>
            <View style={styles.bulletText}>
              <Text style={[styles.bulletTitle, { color: colors.text }]}>
                {bullet.title}
              </Text>
              <Text style={[styles.bulletBody, { color: colors.textFaint }]}>
                {bullet.body}
              </Text>
            </View>
          </View>
        ))}
      </View>

      <View
        style={[
          styles.footer,
          { paddingHorizontal: sp.xl, paddingBottom: Math.max(insets.bottom, sp.xl) },
        ]}
      >
        <Button
          title={hasSetup ? 'Continue' : 'Get started'}
          onPress={() => router.push('/mode')}
        />
        <Text style={[styles.version, { color: colors.textFaint }]}>
          FarView {APP_VERSION} · Smart Security Camera
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  hero: {
    paddingTop: spacing.xxl + spacing.lg,
    gap: spacing.sm,
  },
  tagline: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  intro: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.xs,
  },
  bullets: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.xl,
  },
  bullet: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  bulletIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletText: {
    flex: 1,
    gap: 2,
  },
  bulletTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  bulletBody: {
    fontSize: 13,
    lineHeight: 18,
  },
  footer: {
    gap: spacing.md,
  },
  version: {
    fontSize: 11,
    textAlign: 'center',
  },
});
