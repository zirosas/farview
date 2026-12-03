import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { Button } from '../../src/components/Button';
import { useSettings } from '../../src/settings';
import { useTheme, spacing } from '../../src/theme';

/** Landing screen after an email link or OAuth callback has been exchanged. */
export default function AuthCallbackScreen() {
  const router = useRouter();
  const { ready, session } = useAuth();
  const { settings } = useSettings();
  const { colors } = useTheme();

  useEffect(() => {
    if (!ready || !session) return;
    const destination =
      settings.mode === 'viewer'
        ? '/home'
        : settings.mode === 'camera'
          ? '/camera'
          : '/mode';
    const timer = setTimeout(() => router.replace(destination as never), 700);
    return () => clearTimeout(timer);
  }, [ready, router, session, settings.mode]);

  return (
    <View style={[styles.center, { backgroundColor: colors.bg }]}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[styles.title, { color: colors.text }]}>
        {session ? 'Signed in' : 'Finishing sign-in…'}
      </Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        {session
          ? 'Taking you to FarView.'
          : 'This can take a few seconds.'}
      </Text>
      {ready && !session ? (
        <Button
          title="Back to sign in"
          variant="secondary"
          onPress={() => router.replace('/auth/sign-in' as never)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    marginTop: spacing.sm,
  },
  body: {
    fontSize: 13,
    textAlign: 'center',
  },
});
