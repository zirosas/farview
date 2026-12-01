import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { authErrorMessage } from '../../src/auth/messages';
import { Button } from '../../src/components/Button';
import { Field } from '../../src/components/Field';
import { Icon } from '../../src/components/Icon';
import { Screen } from '../../src/components/Screen';
import { useTheme, radius, spacing } from '../../src/theme';

/** Request a password-reset email. */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const { resetPassword } = useAuth();
  const { colors } = useTheme();

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await resetPassword(email);
      setSent(true);
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen title="Check your email" eyebrow="FarView" onBack={() => router.back()}>
        <View style={[styles.infoRow, { backgroundColor: colors.primarySoft }]}>
          <Icon name="info" size={16} color={colors.primary} />
          <Text style={[styles.infoText, { color: colors.text }]}>
            If an account exists for {email.trim()}, a reset link is on its way.
            Open it on this phone to choose a new password.
          </Text>
        </View>
        <Button
          title="Back to sign in"
          onPress={() => router.replace('/auth/sign-in' as never)}
        />
      </Screen>
    );
  }

  return (
    <Screen title="Reset password" eyebrow="FarView" onBack={() => router.back()}>
      <Text style={[styles.lead, { color: colors.textMuted }]}>
        Enter your account email and we will send a link to choose a new
        password.
      </Text>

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

      {error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      <Button
        title="Send reset link"
        onPress={() => void submit()}
        loading={busy}
        disabled={busy}
      />

      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace('/auth/sign-in' as never)}
        style={styles.linkRow}
      >
        <Text style={[styles.link, { color: colors.textMuted }]}>
          Back to sign in
        </Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lead: {
    fontSize: 14,
    lineHeight: 20,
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
