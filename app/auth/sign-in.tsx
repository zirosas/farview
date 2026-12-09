import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { isAuthCancellation } from '../../src/auth/auth.types';
import { authErrorMessage } from '../../src/auth/messages';
import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { Logo } from '../../src/components/Logo';
import { Screen } from '../../src/components/Screen';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';

/** Google sign-in only — the single supported sign-in method. */
export default function SignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ next?: string }>();
  const { signInWithGoogle } = useAuth();
  const { settings } = useSettings();
  const { colors } = useTheme();

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next =
    typeof params.next === 'string' && params.next.trim()
      ? params.next
      : null;

  const submitGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      if (next) {
        router.replace(next as never);
      } else if (settings.mode === 'camera') {
        router.replace('/camera');
      } else {
        router.replace('/home');
      }
    } catch (caught) {
      // Closing the account picker is a normal outcome, not an error.
      if (!isAuthCancellation(caught)) setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="Sign in"
      eyebrow="FarView"
      onBack={() => router.back()}
    >
      <View style={styles.hero}>
        <Logo size={44} />
        <Text style={[styles.lead, { color: colors.textMuted }]}>
          Welcome back. Sign in with your Google account to see and manage your
          cameras.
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

      <Button
        title="Continue with Google"
        onPress={() => void submitGoogle()}
        loading={busy}
        disabled={busy}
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
});
