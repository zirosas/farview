import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { Button } from '../../src/components/Button';
import { useTheme, spacing } from '../../src/theme';

/**
 * Landing screen for password-recovery links. The session is established by
 * AuthLinkHandler; this screen then sends the user to the new-password form.
 */
export default function RecoveryCallbackScreen() {
  const router = useRouter();
  const { ready, session } = useAuth();
  const { colors } = useTheme();

  useEffect(() => {
    if (!ready || !session) return;
    const timer = setTimeout(
      () => router.replace('/auth/update-password' as never),
      500,
    );
    return () => clearTimeout(timer);
  }, [ready, router, session]);

  return (
    <View style={[styles.center, { backgroundColor: colors.bg }]}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[styles.title, { color: colors.text }]}>
        Opening password reset…
      </Text>
      {ready && !session ? (
        <>
          <Text style={[styles.body, { color: colors.textMuted }]}>
            This link is invalid or has expired.
          </Text>
          <Button
            title="Request a new link"
            variant="secondary"
            onPress={() => router.replace('/auth/reset-password' as never)}
          />
        </>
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
