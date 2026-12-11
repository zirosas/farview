import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { StatusPill } from '../components/StatusPill';
import { Card, StateBlock } from '../components/ui';
import { useAuth } from '../auth/AuthProvider';
import { PairingApiError, createPairingClient } from '../pairing/api';
import { useDevices } from '../state/devices';
import { useSettings } from '../settings';
import { radius, spacing, useTheme } from '../theme';

/**
 * Shared pairing claim flow (Viewer side). Used by both the Add Camera
 * screen (6-digit code entry) and the `farview://pair?token=…` deep link
 * opened from a QR scanner.
 *
 * Stages: input/validating → pending-approval (camera must approve) →
 * naming → done. The claim is authenticated with the signed-in account.
 */

type Stage = 'input' | 'validating' | 'pending-approval' | 'naming' | 'done';

export function PairingClaimFlow({
  mode,
  token,
  onDone,
  autoFocusCode = false,
}: {
  mode: 'code' | 'token';
  token?: string;
  onDone?: () => void;
  autoFocusCode?: boolean;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { settings } = useSettings();
  const { getAccessToken } = useAuth();
  const { identity, refresh, setCameraName } = useDevices();

  const [stage, setStage] = useState<Stage>('input');
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [error, setError] = useState<string | null>(null);
  const [cameraNameDraft, setCameraNameDraft] = useState('');
  const sessionRef = useRef<string | null>(null);
  const cameraIdRef = useRef<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedTokenRef = useRef<string | null>(null);

  const getTokenRef = useRef(getAccessToken);
  getTokenRef.current = getAccessToken;

  const makeClient = useCallback(
    () =>
      createPairingClient({
        signalingUrl: settings.signalingUrl,
        getToken: () => getTokenRef.current(),
      }),
    [settings.signalingUrl],
  );

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const fail = useCallback((message: string) => {
    setStage('input');
    setError(message);
  }, []);

  const mapClaimError = useCallback((caught: unknown): string => {
    if (caught instanceof PairingApiError) {
      switch (caught.code) {
        case 'not-found':
          return 'Code not found. Double-check the 6 digits shown on the camera.';
        case 'expired':
          return 'The pairing code expired. Ask the camera for a new one.';
        case 'already-used':
          return 'This code was already used. Ask the camera for a new one.';
        case 'max-attempts':
        case 'rate-limited':
          return 'Too many attempts. Wait a moment and try again.';
        case 'already-claimed':
          return 'Another viewer is already pairing with this camera.';
        case 'account-mismatch':
          return 'Sign in with the same Google account on both phones, then try again.';
        case 'forbidden':
          return 'This camera belongs to another home.';
        case 'no-home':
          return 'Your account is still being set up. Try again in a moment.';
        case 'unauthorized':
          return 'Your session expired. Sign in again and retry.';
        case 'invalid-request':
          return mode === 'code'
            ? 'Enter the 6-digit pairing code.'
            : 'This pairing link is not valid.';
        default:
          return caught.message || 'Could not reach the signaling server.';
      }
    }
    return 'Could not reach the signaling server. Check the connection setup.';
  }, [mode]);

  const startPolling = useCallback(
    (client: ReturnType<typeof createPairingClient>) => {
      stopPolling();
      pollRef.current = setInterval(() => {
        void (async () => {
          const sessionId = sessionRef.current;
          if (!sessionId) return;
          try {
            const view = await client.getSession(sessionId);
            if (view.status === 'paired') {
              stopPolling();
              cameraIdRef.current = view.cameraId;
              setStage('naming');
            } else if (view.status === 'rejected') {
              stopPolling();
              fail('The camera rejected this request. Ask for a new code and try again.');
            } else if (view.status === 'expired') {
              stopPolling();
              fail('The pairing code expired. Ask the camera for a new one.');
            }
          } catch {
            // Transient polling errors are ignored; the next tick retries.
          }
        })();
      }, 2_000);
    },
    [fail, stopPolling],
  );

  const start = useCallback(async () => {
    const client = makeClient();
    setStage('validating');
    setError(null);
    Keyboard.dismiss();

    const viewerName = identity?.name || 'Viewer';
    const claimPayload =
      mode === 'token'
        ? { token, viewerName }
        : { code: digits.join(''), viewerName };

    try {
      const result = await client.claimSession(claimPayload);
      sessionRef.current = result.session.id;
      cameraIdRef.current = result.session.cameraId;
      setStage('pending-approval');
      startPolling(client);
    } catch (caught) {
      fail(mapClaimError(caught));
    }
  }, [digits, fail, identity?.name, makeClient, mapClaimError, mode, startPolling, token]);

  // Deep-link mode starts automatically, and re-starts when a NEW token
  // arrives (e.g. the user rescans a fresh QR while this screen is open).
  useEffect(() => {
    if (mode !== 'token') return;
    if (!token || startedTokenRef.current === token) return;
    startedTokenRef.current = token;
    sessionRef.current = null;
    stopPolling();
    setStage('validating');
    void start();
  }, [mode, start, stopPolling, token]);

  const cancel = useCallback(() => {
    stopPolling();
    const sessionId = sessionRef.current;
    sessionRef.current = null;
    if (sessionId) {
      void makeClient().cancelSession(sessionId).catch(() => {});
    }
    setStage('input');
    setDigits(Array(6).fill(''));
    setError(null);
  }, [makeClient, stopPolling]);

  const saveName = useCallback(() => {
    const cameraId = cameraIdRef.current;
    if (!cameraId) return;
    const name = cameraNameDraft.trim() || 'Camera';
    setCameraName(cameraId, name);
    void (async () => {
      try {
        const client = makeClient();
        const list = await client.listDevices(identity?.deviceId);
        const match = list.cameras.find((camera) => camera.cameraId === cameraId);
        if (match) {
          await client.renameDevice(match.pairingId, name);
        }
      } catch {
        // Rename is best-effort; the local name still applies.
      }
      refresh();
      setStage('done');
    })();
  }, [cameraNameDraft, identity?.deviceId, makeClient, refresh, setCameraName]);

  const headerPill =
    stage === 'validating' ? (
      <StatusPill label="Validating" tone="warn" icon="refresh" />
    ) : stage === 'pending-approval' ? (
      <StatusPill label="Pending approval" tone="warn" icon="alert" />
    ) : stage === 'naming' || stage === 'done' ? (
      <StatusPill label="Paired" tone="ok" icon="check" />
    ) : null;

  if (stage === 'pending-approval') {
    return (
      <StateBlock
        icon="alert"
        title="Waiting for approval"
        body="Ask the camera owner to approve this request on the camera phone. This screen updates automatically."
        action={
          <Button
            title="Cancel pairing"
            variant="secondary"
            compact
            onPress={cancel}
          />
        }
      />
    );
  }

  if (stage === 'naming') {
    return (
      <>
        <Card style={styles.introCard}>
          <Icon name="check" size={16} color={colors.ok} />
          <Text style={[styles.introText, { color: colors.textMuted }]}>
            Paired. Give the camera a name you will recognise.
          </Text>
        </Card>
        <TextInput
          value={cameraNameDraft}
          onChangeText={setCameraNameDraft}
          placeholder="e.g. Living Room"
          style={[
            styles.nameInput,
            {
              borderColor: colors.border,
              backgroundColor: colors.panelAlt,
              color: colors.text,
            },
          ]}
          autoFocus
        />
        <Button title="Save camera" onPress={saveName} />
        <Button title="Skip" variant="ghost" onPress={() => setStage('done')} />
      </>
    );
  }

  if (stage === 'done') {
    return (
      <StateBlock
        icon="check"
        title="Camera added"
        body="The camera now appears on Home. Live view starts whenever the camera is online."
        action={
          <Button
            title="Go to Home"
            onPress={() => {
              onDone?.();
              router.replace('/home');
            }}
          />
        }
      />
    );
  }

  return (
    <>
      {headerPill ? <View style={styles.pillRow}>{headerPill}</View> : null}

      {mode === 'code' ? (
        <>
          <Card style={styles.introCard}>
            <Icon name="info" size={16} color={colors.primary} />
            <Text style={[styles.introText, { color: colors.textMuted }]}>
              On the camera phone, choose Use as Camera and read its 6-digit
              pairing code — or scan its QR with this phone&apos;s camera app
              and tap the link to pair automatically.
            </Text>
          </Card>

          <View style={styles.digitRow}>
            {digits.map((digit, index) => (
              <TextInput
                key={index}
                value={digit}
                onChangeText={(value) => {
                  const clean = value.replace(/[^0-9]/g, '').slice(-1);
                  const next = [...digits];
                  next[index] = clean;
                  setDigits(next);
                  if (clean && index < 5) {
                    digitRefs.current[index + 1]?.focus();
                  }
                  setError(null);
                }}
                ref={(ref) => {
                  digitRefs.current[index] = ref as DigitInput | null;
                }}
                keyboardType="number-pad"
                maxLength={1}
                style={[
                  styles.digit,
                  {
                    borderColor: error ? colors.danger : colors.borderStrong,
                    backgroundColor: colors.panelAlt,
                    color: colors.text,
                  },
                ]}
                editable={stage === 'input'}
                autoFocus={autoFocusCode && index === 0}
                accessibilityLabel={`Pairing code digit ${index + 1}`}
              />
            ))}
          </View>
        </>
      ) : (
        <Card style={styles.introCard}>
          <Icon name="eye" size={16} color={colors.primary} />
          <Text style={[styles.introText, { color: colors.textMuted }]}>
            Pairing with the camera that showed this QR code.
          </Text>
        </Card>
      )}

      {error ? (
        <View style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}>
          <Icon name="alert" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
        </View>
      ) : null}

      {mode === 'code' ? (
        <Button
          title={stage === 'validating' ? 'Validating…' : 'Connect'}
          onPress={() => void start()}
          loading={stage === 'validating'}
          disabled={stage === 'validating'}
        />
      ) : stage === 'validating' ? (
        <Button title="Validating…" loading onPress={() => {}} disabled />
      ) : null}
    </>
  );
}

type DigitInput = React.ComponentRef<typeof TextInput>;

const digitRefs: { current: Array<DigitInput | null> } = { current: [] };

const styles = StyleSheet.create({
  pillRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  introCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  introText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  digitRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm + 2,
  },
  digit: {
    width: 46,
    height: 58,
    borderWidth: 1,
    borderRadius: radius.md,
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '700',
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
  nameInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
  },
});
