import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { authErrorMessage } from '../../src/auth/messages';
import { Button } from '../../src/components/Button';
import { Field } from '../../src/components/Field';
import { Icon } from '../../src/components/Icon';
import { Logo } from '../../src/components/Logo';
import { Screen } from '../../src/components/Screen';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';

/** Email/password or Google sign-in. */
export default function SignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ next?: string; oauthError?: string }>();
  const { signIn, signInWithGoogle } = useAuth();
  const { settings } = useSettings();
  const { colors } = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    typeof params.oauthError === 'string' ? params.oauthError : null,
  );
  const [busy, setBusy] = useState(false);

  const next =
    typeof params.next === 'string' && params.next.trim()
      ? params.next
      : null;

  const submit = async () => {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      if (next) {
        router.replace(next as never);
      } else if (settings.mode === 'camera') {
        router.replace('/camera');
      } else if (settings.mode === 'viewer') {
        router.replace('/home');
      } else {
        router.replace('/mode');
      }
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const submitGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (caught) {
      setError(authErrorMessage(caught));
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
          Welcome back. Sign in to see and manage your cameras.
        </Text>
      </View>

      <Field
        label="Email"
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setError(null);
        }}
        placeholder="you@example.com"
        keyboardType="email-address"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setError(null);
        }}
        placeholder="Your password"
        secureTextEntry
      />

      {error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      <Button
        title="Sign in"
        onPress={() => void submit()}
        loading={busy}
        disabled={busy}
      />
      <Button
        title="Continue with Google"
        variant="secondary"
        onPress={() => void submitGoogle()}
        disabled={busy}
      />

      <View style={styles.links}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/auth/reset-password' as never)}
        >
          <Text style={[styles.link, { color: colors.primary }]}>
            Forgot password?
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.replace({
              pathname: '/auth/sign-up',
              params: next ? { next } : {},
            } as never)
          }
        >
          <Text style={[styles.link, { color: colors.textMuted }]}>
            New to FarView? Create an account
          </Text>
        </Pressable>
      </View>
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
  links: {
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  link: {
    fontSize: 13,
    fontWeight: '600',
  },
});
