import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { authErrorMessage } from '../../src/auth/messages';
import { Button } from '../../src/components/Button';
import { Field } from '../../src/components/Field';
import { Icon } from '../../src/components/Icon';
import { Screen } from '../../src/components/Screen';
import { useTheme, radius, spacing } from '../../src/theme';

/** Choose a new password after following a recovery link. */
export default function UpdatePasswordScreen() {
  const router = useRouter();
  const { updatePassword, session } = useAuth();
  const { colors } = useTheme();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!session) {
      setError('Open the reset link from your email again.');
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
      await updatePassword(password);
      setDone(true);
    } catch (caught) {
      setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen title="Password updated" eyebrow="FarView">
        <View style={[styles.infoRow, { backgroundColor: colors.okSoft }]}>
          <Icon name="check" size={16} color={colors.ok} />
          <Text style={[styles.infoText, { color: colors.text }]}>
            Your new password is active. You can keep using FarView.
          </Text>
        </View>
        <Button title="Continue" onPress={() => router.replace('/' as never)} />
      </Screen>
    );
  }

  return (
    <Screen title="New password" eyebrow="FarView">
      <Field
        label="New password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setError(null);
        }}
        placeholder="At least 8 characters"
        secureTextEntry
      />
      <Field
        label="Confirm new password"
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
        title="Update password"
        onPress={() => void submit()}
        loading={busy}
        disabled={busy}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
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
});
