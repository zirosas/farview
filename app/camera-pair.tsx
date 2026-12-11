import { Redirect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../src/auth/AuthProvider';
import { Button } from '../src/components/Button';
import { Icon } from '../src/components/Icon';
import { QrCode } from '../src/components/QrCode';
import { StatusPill } from '../src/components/StatusPill';
import { StateBlock } from '../src/components/ui';
import { PairingApiError, createPairingClient } from '../src/pairing/api';
import {
  clearCameraRegistration,
  loadCameraCredentials,
  loadDeviceIdentity,
  saveCameraRegistration,
  saveCameraRoom,
} from '../src/pairing/device';
import { useSettings } from '../src/settings';
import { forcedDarkTheme, spacing } from '../src/theme';
import { PAIRING_SESSION_TTL_MS } from '../shared/pairing';

/**
 * Camera pairing screen: opens a single-use session and shows the QR code +
 * 6-digit code with a countdown. When a signed-in viewer claims it, this
 * camera owner approves or rejects. Approval registers the camera in the
 * viewer's home and issues a device token that is stored in SecureStore.
 */

type Stage = 'idle' | 'waiting' | 'pending-approval' | 'paired' | 'error';

/**
 * Turn pairing API failures into something actionable. A bare `unauthorized`
 * from these endpoints almost always means the deployed signaling Worker is
 * older than the app: it does not understand the account + camera credential
 * model yet, so it rejects the request even though the user is signed in.
 */
function pairingErrorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof PairingApiError) {
    if (caught.code === 'unauthorized') {
      return 'The signaling server rejected this request. Update the server (apply the pairing migration and deploy the Worker), then try again.';
    }
    if (caught.code === 'device-revoked') {
      return 'This camera’s registration was removed. Pair it again to register it with your account.';
    }
    return caught.message;
  }
  return fallback;
}

export default function CameraPairScreen() {
  const { ready, session } = useAuth();
  if (!ready) return null;
  // Signing in is the only way into the app, so pairing never asks again:
  // an unauthenticated visit is just bounced to the sign-in screen.
  if (!session) {
    return (
      <Redirect
        href={
          {
            pathname: '/auth/sign-in',
            params: { next: '/camera-pair' },
          } as never
        }
      />
    );
  }
  return <SignedInCameraPairScreen key={session.user.id} />;
}

function SignedInCameraPairScreen() {
  const router = useRouter();
  const { getAccessToken, user } = useAuth();
  const t = forcedDarkTheme;
  const colors = t.colors;
  const { settings, update } = useSettings();

  const [stage, setStage] = useState<Stage>('idle');
  const [token, setToken] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [ownerEmail, setOwnerEmail] = useState<string | null>(null);
  const activeRef = useRef(true);
  const [viewerName, setViewerName] = useState<string | null>(null);

  const identityRef = useRef<{ deviceId: string; name: string } | null>(null);
  const credentialsRef = useRef<
    Awaited<ReturnType<typeof loadCameraCredentials>> | null
  >(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    activeRef.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      activeRef.current = false;
      clearInterval(timer);
      stopPolling();
    };
  }, [stopPolling]);

  const makeClient = useCallback(() => {
    const credentials = credentialsRef.current;
    return createPairingClient({
      signalingUrl: settings.signalingUrl,
      getToken: getAccessToken,
      cameraToken: credentials?.token ?? null,
      cameraSecret: credentials?.token ? null : credentials?.secret ?? null,
    });
  }, [getAccessToken, settings.signalingUrl]);

  const beginPairing = useCallback(async () => {
    stopPolling();
    setStage('idle');
    setError(null);
    setToken(null);
    setCode(null);
    setViewerName(null);
    setSessionId(null);
    setExpiresAt(null);

    if (!settings.signalingUrl.trim()) {
      setError('Set the signaling server URL in Settings first.');
      setStage('error');
      return;
    }

    try {
      const [identity, credentials] = await Promise.all([
        identityRef.current ?? loadDeviceIdentity(),
        credentialsRef.current ?? loadCameraCredentials(),
      ]);
      identityRef.current = identity;
      credentialsRef.current = credentials;

      const client = makeClient();

      const openAsNew = () =>
        createPairingClient({
          signalingUrl: settings.signalingUrl,
          getToken: getAccessToken,
          cameraSecret: credentials.secret ?? '',
        }).openSession({
          cameraId: credentials.cameraId,
          clientId: identity.deviceId,
          name: identity.name,
          cameraSecret: credentials.secret ?? '',
        });

      // Both paths authenticate the account and prove possession of this phone.
      let result;
      if (credentials.token) {
        try {
          result = await client.createSession();
        } catch (caught) {
          // The camera may have been removed from its home. Fall back to
          // first-time pairing, which re-registers it with a fresh token.
          if (caught instanceof PairingApiError && caught.code === 'device-revoked') {
            await clearCameraRegistration();
            credentialsRef.current = {
              ...credentials,
              token: null,
              deviceId: null,
            };
            result = await openAsNew();
          } else {
            throw caught;
          }
        }
      } else {
        result = await openAsNew();
      }

      if (!activeRef.current) return;
      setOwnerEmail(result.session.ownerEmail);
      setToken(result.token);
      setCode(result.code);
      setSessionId(result.session.id);
      setExpiresAt(result.session.expiresAt);
      setStage('waiting');

      stopPolling();
      pollRef.current = setInterval(() => {
        void (async () => {
          try {
            const view = await makeClient().getSession(result.session.id);
            if (!activeRef.current) return;
            if (view.status === 'pending-approval') {
              setStage('pending-approval');
              setViewerName(view.requestedViewerName);
              stopPolling();
            } else if (view.status === 'expired') {
              setStage('waiting');
              setError('Code expired. Tap refresh to generate a new one.');
              setExpiresAt(0);
              stopPolling();
            }
          } catch {
            // Transient errors: keep polling.
          }
        })();
      }, 2_000);
    } catch (caught) {
      setStage('error');
      setError(pairingErrorMessage(caught, 'Could not reach the signaling server.'));
    }
  }, [getAccessToken, makeClient, settings.signalingUrl, stopPolling]);

  useEffect(() => {
    void beginPairing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const approve = useCallback(async () => {
    const sessionIdValue = sessionId;
    if (!sessionIdValue) return;
    try {
      const result = await makeClient().approveSession(sessionIdValue, Platform.OS);
      const cameraId = result.device.cameraId;
      if (result.deviceToken) {
        await saveCameraRegistration({
          deviceId: result.device.id,
          cameraId: cameraId ?? credentialsRef.current?.cameraId ?? '',
          token: result.deviceToken,
        });
      } else if (cameraId) {
        await saveCameraRoom(cameraId);
      }
      if (cameraId) {
        update({
          cameraId,
          cameraDeviceId: result.device.id,
          mode: 'camera',
        });
      }
      setStage('paired');
      stopPolling();
      setTimeout(() => router.replace('/camera'), 900);
    } catch (caught) {
      setStage('error');
      setError(pairingErrorMessage(caught, 'Approval failed. Try again.'));
    }
  }, [makeClient, router, sessionId, stopPolling, update]);

  const reject = useCallback(async () => {
    if (!sessionId) return;
    try {
      await makeClient().rejectSession(sessionId);
    } catch {
      // Rejection failure is non-fatal; go back to waiting with a new code.
    }
    stopPolling();
    void beginPairing();
  }, [beginPairing, makeClient, sessionId, stopPolling]);

  /** Leave the pairing screen and release the open session. */
  const leave = useCallback(() => {
    if (sessionId) {
      void makeClient().cancelSession(sessionId).catch(() => {});
    }
    stopPolling();
    // An unpaired camera screen immediately redirects back here, so sending
    // the user to mode selection avoids that bounce.
    if (!settings.cameraDeviceId.trim()) {
      router.replace('/mode');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/camera');
    }
  }, [makeClient, router, sessionId, settings.cameraDeviceId, stopPolling]);

  const secondsLeft =
    expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = secondsLeft !== null && secondsLeft <= 0;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.bg }]}
      edges={['top', 'bottom', 'left', 'right']}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={leave}
          style={({ pressed }) => [
            styles.back,
            { backgroundColor: colors.panel, borderColor: colors.border },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Icon name="back" size={18} color={colors.text} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.text }]}>Register camera</Text>
        </View>
        {stage === 'waiting' && !expired ? (
          <StatusPill label="Waiting" tone="primary" icon="refresh" />
        ) : stage === 'pending-approval' ? (
          <StatusPill label="Approve request" tone="warn" icon="alert" />
        ) : stage === 'paired' ? (
          <StatusPill label="Paired" tone="ok" icon="check" />
        ) : expired ? (
          <StatusPill label="Expired" tone="bad" icon="alert" />
        ) : null}
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
      <Text style={[styles.waitingText, { color: colors.textMuted }]}>
        Registering to {ownerEmail ?? user?.email ?? 'your signed-in account'}. Use this same Google account on your viewing phone.
      </Text>
      {stage === 'error' ? (
        <StateBlock
          icon="alert"
          title="Pairing unavailable"
          body={error ?? undefined}
          action={
            <View style={styles.errorActions}>
              <Button title="Retry" onPress={() => void beginPairing()} />
              <Button
                title="Back"
                variant="secondary"
                onPress={leave}
              />
            </View>
          }
        />
      ) : stage === 'pending-approval' ? (
        <StateBlock
          icon="alert"
          title="Viewer wants to connect"
          body={`${viewerName ?? 'Your viewing phone'} is requesting access. Register this camera to ${ownerEmail ?? user?.email ?? 'your signed-in account'}? This account will be able to watch live video from this camera.`}
          action={
            <View style={styles.errorActions}>
              <Button title="Approve" onPress={() => void approve()} />
              <Button title="Reject" variant="secondary" onPress={() => void reject()} />
            </View>
          }
        />
      ) : stage === 'paired' ? (
        <StateBlock
          icon="check"
          title="Paired"
          body="The viewer can now watch this camera. Opening Use as Camera…"
        />
      ) : (
        <>
          {token ? (
            <QrCode
              value={`farview://pair?token=${token}`}
              size={Math.min(240, 240)}
            />
          ) : null}

          {code ? (
            <View style={styles.codeBlock}>
              <Text style={[styles.codeLabel, { color: colors.textFaint }]}>
                Pairing code
              </Text>
              <Text style={[styles.code, { color: colors.primary }]}>{code}</Text>
              <Text style={[styles.codeHint, { color: colors.textFaint }]}>
                Valid for {Math.max(0, Math.ceil(PAIRING_SESSION_TTL_MS / 60_000))} min · single use
              </Text>
            </View>
          ) : null}

          <View style={styles.statusRow}>
            {expired ? (
              <Text style={[styles.countdown, { color: colors.danger }]}>
                Expired — refresh to generate a new code
              </Text>
            ) : secondsLeft !== null ? (
              <Text style={[styles.countdown, { color: colors.textMuted }]}>
                Expires in {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:
                {String(secondsLeft % 60).padStart(2, '0')}
              </Text>
            ) : null}
            <Button
              title="Refresh code"
              disabled={stage === 'idle'}
              variant="secondary"
              compact
              onPress={() => void beginPairing()}
            />
          </View>

          <Text style={[styles.waitingText, { color: colors.textFaint }]}>
            Keep this screen open. You will be asked to approve when a viewer
            enters the code.
          </Text>

          {error ? (
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          ) : null}

          <View style={styles.footerRow}>
            <Button
              title="Cancel"
              variant="ghost"
              onPress={leave}
            />
          </View>
        </>
      )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    paddingHorizontal: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  codeBlock: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  codeLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  code: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: 6,
    fontVariant: ['tabular-nums'],
  },
  codeHint: {
    fontSize: 11,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  countdown: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  waitingText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  footerRow: {
    marginTop: spacing.md,
    paddingBottom: spacing.md,
  },
});
