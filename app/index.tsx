import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../src/auth/AuthProvider';
import { postSignInDestination } from '../src/auth/landing';
import { useGoogleSignIn } from '../src/auth/useGoogleSignIn';
import { GoogleSignInButton } from '../src/components/GoogleSignInButton';
import { Icon } from '../src/components/Icon';
import { Logo } from '../src/components/Logo';
import { APP_VERSION } from '../src/config';
import { useSettings } from '../src/settings';
import { useTheme, spacing } from '../src/theme';

/**
 * Welcome / launch screen.
 *
 * Google is the only sign-in method, and no role works without a session:
 * Viewer, Camera and camera registration all require it. A saved mode only
 * decides where a signed-in user lands, it never bypasses sign-in.
 */
export default function WelcomeScreen() {
  const router = useRouter();
  const { colors, spacing: sp } = useTheme();
  const insets = useSafeAreaInsets();
  const { settings } = useSettings();
  const { ready, session, configured } = useAuth();
  const signedIn = Boolean(session);
  const { signIn, busy, error } = useGoogleSignIn();

  useEffect(() => {
    if (!ready || !signedIn) return;
    router.replace(postSignInDestination(settings.mode) as never);
  }, [ready, router, settings.mode, signedIn]);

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
      body: 'Direct, encrypted video. FarView does not record your feed.',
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
        {error ? (
          <Text style={[styles.authError, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <GoogleSignInButton
          onPress={() => void signIn()}
          loading={busy}
          style={styles.googleButton}
        />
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
  googleButton: {
    alignSelf: 'center',
  },
  authError: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    textAlign: 'center',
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
