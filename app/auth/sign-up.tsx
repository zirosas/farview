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

/** Email/password or Google account creation. */
export default function SignUpScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ next?: string }>();
  const { signUp, signInWithGoogle } = useAuth();
  const { settings } = useSettings();
  const { colors } = useTheme();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  const next =
    typeof params.next === 'string' && params.next.trim()
      ? params.next
      : null;

  const submit = async () => {
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await signUp(email, password, name.trim() || undefined);
      if (result.needsVerification) {
        setPendingEmail(email.trim());
        return;
      }
      if (next) {
        router.replace(next as never);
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

  if (pendingEmail) {
    return (
      <Screen title="Confirm your email" eyebrow="FarView" onBack={() => router.back()}>
        <View style={[styles.infoRow, { backgroundColor: colors.primarySoft }]}>
          <Icon name="info" size={16} color={colors.primary} />
          <Text style={[styles.infoText, { color: colors.text }]}>
            We sent a confirmation link to {pendingEmail}. Open it on this
            phone to activate your account, then sign in.
          </Text>
        </View>
        <Button
          title="Go to sign in"
          onPress={() => router.replace('/auth/sign-in' as never)}
        />
        <Button
          title="Use a different email"
          variant="secondary"
          onPress={() => setPendingEmail(null)}
        />
      </Screen>
    );
  }

  return (
    <Screen title="Create account" eyebrow="FarView" onBack={() => router.back()}>
      <View style={styles.hero}>
        <Logo size={44} />
        <Text style={[styles.lead, { color: colors.textMuted }]}>
          Your account keeps your cameras, pairings and devices in sync across
          the phones you use.
        </Text>
      </View>

      <Field
        label="Name (optional)"
        value={name}
        onChangeText={setName}
        placeholder="Alex"
        autoCapitalize="words"
        autoCorrect
      />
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
        placeholder="At least 8 characters"
        secureTextEntry
      />
      <Field
        label="Confirm password"
        value={confirm}
        onChangeText={(value) => {
          setConfirm(value);
          setError(null);
        }}
        placeholder="Repeat your password"
        secureTextEntry
      />

      {error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      <Button
        title="Create account"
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

      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.replace({
            pathname: '/auth/sign-in',
            params: next ? { next } : {},
          } as never)
        }
        style={styles.linkRow}
      >
        <Text style={[styles.link, { color: colors.textMuted }]}>
          Already have an account? Sign in
        </Text>
      </Pressable>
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
    maxWidth: 340,
  },
  infoRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'flex-start',
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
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
  linkRow: {
    alignItems: 'center',
    paddingTop: spacing.sm,
  },
  link: {
    fontSize: 13,
    fontWeight: '600',
  },
});
