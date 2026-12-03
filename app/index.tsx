import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../src/auth/AuthProvider';
import { Button } from '../src/components/Button';
import { Icon } from '../src/components/Icon';
import { Logo } from '../src/components/Logo';
import { APP_VERSION } from '../src/config';
import { useSettings } from '../src/settings';
import { useTheme, spacing } from '../src/theme';

/**
 * Welcome / launch screen.
 *
 * A saved mode skips this screen entirely. Viewer Mode needs the account
 * session; Use as Camera works without an account, so it is always reachable
 * from here.
 */
export default function WelcomeScreen() {
  const router = useRouter();
  const { colors, spacing: sp } = useTheme();
  const insets = useSafeAreaInsets();
  const { settings } = useSettings();
  const { ready, session, configured } = useAuth();

  useEffect(() => {
    if (!ready) return;
    if (settings.mode === 'camera') {
      router.replace('/camera');
      return;
    }
    if (session) {
      router.replace('/home');
    }
  }, [ready, router, session, settings.mode]);

  const bullets: Array<{
    icon: 'eye' | 'camera' | 'eyeOff';
    title: string;
    body: string;
  }> = [
    {
      icon: 'eye',
      title: 'Watch what matters',
      body: 'See your pets, family, garden, the sea — whatever you choose.',
    },
    {
      icon: 'camera',
      title: 'A spare phone becomes a camera',
      body: 'Turn any phone into a live camera in a few taps.',
    },
    {
      icon: 'eyeOff',
      title: 'Private by design',
      body: 'Direct, encrypted video. Recordings never leave your devices.',
    },
  ];

  return (
    <View
      style={[
        styles.safe,
        { backgroundColor: colors.bg, paddingTop: insets.top },
      ]}
    >
      <View style={[styles.hero, { paddingHorizontal: sp.xl }]}>
        <Logo size={56} />
        <Text style={[styles.tagline, { color: colors.primary }]}>
          See what matters, wherever you are.
        </Text>
        <Text style={[styles.intro, { color: colors.textMuted }]}>
          Turn your spare phone into a personal live camera. Watch your home,
          check on your pets, enjoy the view, or keep an eye on anything that
          matters to you.
        </Text>
      </View>

      <View style={[styles.bullets, { paddingHorizontal: sp.xl }]}>
        {bullets.map((bullet) => (
          <View key={bullet.title} style={styles.bullet}>
            <View
              style={[styles.bulletIcon, { backgroundColor: colors.primarySoft }]}
            >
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
          title="Create an account"
          onPress={() => router.push('/auth/sign-up' as never)}
        />
        <Button
          title="Sign in"
          variant="secondary"
          onPress={() => router.push('/auth/sign-in' as never)}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push(
              (settings.cameraDeviceId ? '/camera' : '/camera-pair') as never,
            )
          }
          style={({ pressed }) => [styles.cameraLink, pressed && { opacity: 0.6 }]}
        >
          <Icon name="camera" size={15} color={colors.textMuted} />
          <Text style={[styles.cameraLinkText, { color: colors.textMuted }]}>
            Use this phone as a camera
          </Text>
        </Pressable>
        {!configured ? (
          <Text style={[styles.configHint, { color: colors.warn }]}>
            Supabase is not configured in this build.
          </Text>
        ) : null}
        <Text style={[styles.version, { color: colors.textFaint }]}>
          FarView {APP_VERSION} · Personal Live Camera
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
  cameraLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.xs,
  },
  cameraLinkText: {
    fontSize: 13,
    fontWeight: '600',
  },
  configHint: {
    fontSize: 11,
    textAlign: 'center',
  },
  version: {
    fontSize: 11,
    textAlign: 'center',
  },
});
