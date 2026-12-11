import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { postSignInDestination } from '../../src/auth/landing';
import { useGoogleSignIn } from '../../src/auth/useGoogleSignIn';
import { GoogleSignInButton } from '../../src/components/GoogleSignInButton';
import { Icon } from '../../src/components/Icon';
import { Logo } from '../../src/components/Logo';
import { Screen } from '../../src/components/Screen';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';

/** Google sign-in only — the single supported sign-in method. */
export default function SignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ next?: string }>();
  const { colors } = useTheme();
  const { session } = useAuth();
  const { settings } = useSettings();

  const next =
    typeof params.next === 'string' && params.next.trim()
      ? params.next
      : null;

  const { signIn, busy, error } = useGoogleSignIn(next);

  // Safety net for an already signed-in user who lands here (for example a
  // redirect raced the sign-in state update). Only the session present at
  // mount is considered: when sign-in runs on this screen, `useGoogleSignIn`
  // owns navigation and avoids a second, possibly conflicting replace.
  const signedInAtMount = React.useRef(Boolean(session));
  const signedIn = Boolean(session);
  useEffect(() => {
    if (!signedInAtMount.current || !signedIn) return;
    router.replace(postSignInDestination(settings.mode, next) as never);
  }, [next, router, settings.mode, signedIn]);

  return (
    <Screen
      title="Sign in"
      eyebrow="FarView"
      onBack={() => router.back()}
    >
      <View style={styles.hero}>
        <Logo size={44} />
        <Text style={[styles.lead, { color: colors.textMuted }]}>
          {next === '/camera-pair'
            ? 'Sign in with the same Google account as your viewing phone to register this camera.'
            : 'Welcome back. Sign in with your Google account to see and manage your cameras.'}
        </Text>
      </View>

      {error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>
            {error}
          </Text>
        </View>
      ) : null}

      <GoogleSignInButton
        onPress={() => void signIn()}
        loading={busy}
        style={styles.button}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  lead: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 320,
  },
  errorRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'flex-start',
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  button: {
    alignSelf: 'center',
  },
});
