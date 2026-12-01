import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../src/components/Button';
import { Field, TextButton } from '../src/components/Field';
import { Icon } from '../src/components/Icon';
import { Screen } from '../src/components/Screen';
import { StatusPill } from '../src/components/StatusPill';
import { useSettings } from '../src/settings';
import { useTheme, radius, spacing } from '../src/theme';
import { buildHttpUrl, isValidSignalingUrl } from '../src/utils/signalingUrl';

/**
 * Connection setup. Phone-to-phone camera pairing happens through the
 * pairing flow (QR / 6-digit code); this screen configures the signaling
 * deployment itself (Worker URL + shared auth token) and verifies the
 * connection against the server.
 */

type VerifyStatus = 'idle' | 'verifying' | 'success' | 'error';

export default function PairScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string; redirect?: string }>();
  const { settings, update } = useSettings();
  const { colors } = useTheme();

  const deepLinkToken =
    typeof params.token === 'string' && params.token.trim()
      ? params.token.trim()
      : undefined;

  const connectionConfigured =
    isValidSignalingUrl(settings.signalingUrl) && settings.token.trim().length > 0;

  if (deepLinkToken && connectionConfigured) {
    return (
      <Screen
        title="Pair camera"
        eyebrow="FarView · Viewer"
        onBack={() => router.back()}
      >
        <PairingNotice />
      </Screen>
    );
  }

  return (
    <ConnectionSetupScreen
      params={params}
      settings={settings}
      update={update}
      colors={colors}
    />
  );
}

/**
 * Deep link landed but the connection is not configured yet. Pairing itself
 * lives in the Add Camera flow — show guidance instead of a dead end.
 */
function PairingNotice() {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <>
      <View style={[styles.warnCard, { backgroundColor: colors.warnSoft }]}>
        <Icon name="alert" size={15} color={colors.warn} />
        <Text style={[styles.infoText, { color: colors.warn }]}>
          The connection setup (Worker URL and auth token) must be completed
          before this pairing link can be used. Once configured, rescan the
          QR code.
        </Text>
      </View>
      <Button title="Go to setup" onPress={() => router.back()} />
    </>
  );
}

function ConnectionSetupScreen({
  params,
  settings,
  update,
  colors,
}: {
  params: { redirect?: string };
  settings: ReturnType<typeof useSettings>['settings'];
  update: ReturnType<typeof useSettings>['update'];
  colors: ReturnType<typeof useTheme>['colors'];
}) {
  const router = useRouter();

  const [workerUrl, setWorkerUrl] = useState(settings.signalingUrl);
  const [token, setToken] = useState(settings.token);
  const [showToken, setShowToken] = useState(false);
  const [status, setStatus] = useState<VerifyStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const finish = () => {
    update({
      signalingUrl: workerUrl.trim(),
      token: token.trim(),
    });
    if (params.redirect && typeof params.redirect === 'string') {
      router.replace(params.redirect as never);
    } else {
      router.back();
    }
  };

  const verify = async () => {
    const url = workerUrl.trim();
    const shared = token.trim();

    if (!isValidSignalingUrl(url)) {
      setStatus('error');
      setError('Enter a valid Worker URL (https://… or http://… for LAN dev).');
      return;
    }
    if (!shared) {
      setStatus('error');
      setError('Enter the shared auth token.');
      return;
    }

    setStatus('verifying');
    setError(null);
    try {
      const response = await fetch(buildHttpUrl(url, '/cameras'), {
        headers: { Authorization: `Bearer ${shared}` },
      });
      if (response.status === 401 || response.status === 403) {
        throw new Error('The auth token was rejected. Check and try again.');
      }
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
          Phone-to-phone cameras are added through pairing (QR / 6-digit code)
          from the Cameras tab. This screen sets the signaling server both
          devices use.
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
      <Field
        label="Auth token"
        value={token}
        onChangeText={(value) => {
          setToken(value);
          setStatus('idle');
        }}
        placeholder="shared auth token"
        secureTextEntry={!showToken}
        error={status === 'error'}
        accessory={
          <TextButton
            title={showToken ? 'Hide' : 'Show'}
            onPress={() => setShowToken((value) => !value)}
          />
        }
        hint="Stored on-device. Never uploaded."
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
            Connection verified. Ready to pair cameras.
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
        {status === 'error' ? (
          <Button
            title="Retry"
            variant="secondary"
            onPress={() => {
              setStatus('idle');
              setError(null);
            }}
          />
        ) : null}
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
