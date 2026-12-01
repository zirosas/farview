import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../src/auth/AuthProvider';
import { Button } from '../src/components/Button';
import { Field } from '../src/components/Field';
import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { StatusPill } from '../src/components/StatusPill';
import { PairingClaimFlow } from '../src/pairing/claimFlow';
import { useSettings } from '../src/settings';
import { useTheme, radius, spacing } from '../src/theme';
import { buildHttpUrl, isValidSignalingUrl } from '../src/utils/signalingUrl';

/**
 * Deep-link entry point for QR pairing (`farview://pair?token=…`) and the
 * connection setup screen (signaling Worker URL). Accounts handle
 * authentication; there is no shared token to configure any more.
 */

type VerifyStatus = 'idle' | 'verifying' | 'success' | 'error';

export default function PairScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string; redirect?: string }>();
  const { session } = useAuth();
  const { colors } = useTheme();

  const deepLinkToken =
    typeof params.token === 'string' && params.token.trim()
      ? params.token.trim()
      : undefined;

  if (deepLinkToken) {
    if (!session) {
      return (
        <Screen
          title="Pair camera"
          eyebrow="FarView · Viewer"
          onBack={() => router.back()}
        >
          <View style={[styles.warnCard, { backgroundColor: colors.warnSoft }]}>
            <Icon name="shield" size={15} color={colors.warn} />
            <Text style={[styles.infoText, { color: colors.warn }]}>
              Sign in to your FarView account before pairing a camera. The
              camera will be added to your account.
            </Text>
          </View>
          <Button
            title="Sign in"
            onPress={() =>
              router.push({
                pathname: '/auth/sign-in',
                params: { next: `/pair?token=${deepLinkToken}` },
              } as never)
            }
          />
          <Button
            title="Create an account"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/auth/sign-up',
                params: { next: `/pair?token=${deepLinkToken}` },
              } as never)
            }
          />
        </Screen>
      );
    }
    return (
      <Screen
        title="Pair camera"
        eyebrow="FarView · Viewer"
        onBack={() => router.back()}
      >
        <PairingClaimFlow mode="token" token={deepLinkToken} />
      </Screen>
    );
  }

  return <ConnectionSetupScreen />;
}

function ConnectionSetupScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const { colors } = useTheme();

  const [workerUrl, setWorkerUrl] = useState(settings.signalingUrl);
  const [status, setStatus] = useState<VerifyStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const finish = () => {
    update({ signalingUrl: workerUrl.trim() });
    router.back();
  };

  const verify = async () => {
    const url = workerUrl.trim();
    if (!isValidSignalingUrl(url)) {
      setStatus('error');
      setError('Enter a valid Worker URL (https://… or http://… for LAN dev).');
      return;
    }
    setStatus('verifying');
    setError(null);
    try {
      const response = await fetch(buildHttpUrl(url, '/health'));
      if (!response.ok) {
        throw new Error(`Signaling server responded with HTTP ${response.status}.`);
      }
      await response.json();
      setStatus('success');
    } catch (caught) {
      setStatus('error');
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not reach the signaling server.',
      );
    }
  };

  return (
    <Screen
      title="Connection setup"
      eyebrow="FarView"
      onBack={() => router.back()}
      right={
        status === 'verifying' ? (
          <StatusPill label="Checking" tone="warn" icon="refresh" />
        ) : status === 'success' ? (
          <StatusPill label="Connected" tone="ok" icon="check" />
        ) : null
      }
    >
      <View style={[styles.infoCard, { backgroundColor: colors.panel }]}>
        <Icon name="info" size={16} color={colors.primary} />
        <Text style={[styles.infoText, { color: colors.textMuted }]}>
          FarView uses a Cloudflare Worker for WebRTC signaling and Supabase for
          accounts. Accounts authenticate with email and password — no shared
          token is stored on the device.
        </Text>
      </View>

      <Field
        label="Worker URL"
        value={workerUrl}
        onChangeText={(value) => {
          setWorkerUrl(value);
          setStatus('idle');
        }}
        placeholder="https://farview-signaling.example.workers.dev"
        keyboardType="url"
        hint="Use http://<LAN-IP>:8787 when running `wrangler dev`."
        error={status === 'error'}
      />

      {status === 'error' && error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      {status === 'success' ? (
        <View style={[styles.successRow, { backgroundColor: colors.okSoft }]}>
          <Icon name="check" size={15} color={colors.ok} />
          <Text style={[styles.successText, { color: colors.ok }]}>
            Connection verified.
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {status === 'success' ? (
          <Button title="Done" onPress={finish} />
        ) : (
          <Button
            title="Verify connection"
            onPress={() => void verify()}
            loading={status === 'verifying'}
            disabled={status === 'verifying'}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  infoCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'flex-start',
  },
  warnCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'flex-start',
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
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
  successRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'flex-start',
  },
  successText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
  },
  actions: {
    gap: spacing.sm,
  },
});
