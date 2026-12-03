import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { Card, IconTile } from '../../src/components/ui';
import { useAuth } from '../../src/auth/AuthProvider';
import { useRtcStats } from '../../src/hooks/useRtcStats';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import {
  formatBytes,
  formatClock,
  formatDuration,
  formatKbps,
  formatMs,
  formatPercent,
  formatResolution,
} from '../../src/utils/format';
import { displaySignalingUrl } from '../../src/utils/signalingUrl';
import {
  formatLastSeen,
  sessionState,
  signalingState,
} from '../../src/utils/uiState';
import type { DebugSection } from '../../src/components/DebugPanel';
import { DebugPanel } from '../../src/components/DebugPanel';

/**
 * Live camera view: the video comes first and carries no technical clutter.
 * The camera name, connection state and settings action live in the header;
 * signaling details and media statistics only appear inside Diagnostics.
 */
export default function LiveScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ camera?: string; name?: string }>();
  const { settings, update } = useSettings();
  const { session: authSession } = useAuth();
  const { controller, lastSeenAt } = useViewer();
  const devices = useDevices?.();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [manualDisconnect, setManualDisconnect] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showDetails, setShowDetails] = useState(false);

  const target = (params.camera ?? '').trim() || settings.cameraId;
  const pairedCamera = devices?.cameras?.find(
    (camera) => camera.cameraId === target,
  );
  const paramName =
    typeof params.name === 'string' ? params.name.trim() : '';
  const displayName = pairedCamera?.name || paramName || 'Camera';

  const connected = controller.activeCameraId !== null;
  const connectedToTarget = connected && controller.activeCameraId === target;
  const stats = useRtcStats(
    controller.pc,
    'viewer',
    controller.phase !== 'idle',
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.LANDSCAPE,
    ).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP,
      ).catch(() => {});
    };
  }, [fullscreen]);

  useEffect(() => {
    return () => {
      ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP,
      ).catch(() => {});
    };
  }, []);

  const autoConnectRef = useRef<string | null>(null);
  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  // Start (or switch) the live view as soon as this screen opens. A deliberate
  // disconnect from the user is never overridden automatically.
  useEffect(() => {
    if (manualDisconnect) return;
    if (connectedToTarget || !target) return;
    if (autoConnectRef.current === target) return;
    if (!settings.signalingUrl.trim() || !authSession) {
      setError('Sign in and set up the connection first.');
      return;
    }
    autoConnectRef.current = target;
    setError(null);
    if (settings.cameraId !== target) {
      update({ cameraId: target });
    }
    controller.connect(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, connectedToTarget, manualDisconnect]);

  useEffect(() => {
    setManualDisconnect(false);
    autoConnectRef.current = null;
  }, [target]);

  // Leaving the live view always releases the viewer slot, not only when the
  // Disconnect button is used. This lets the camera stop capture and return
  // to its no-viewer/standby state.
  useEffect(() => {
    return () => {
      controllerRef.current.disconnect();
    };
  }, []);

  const handleConnect = () => {
    if (!settings.signalingUrl.trim() || !authSession) {
      setError('Sign in and set up the connection first.');
      return;
    }
    setError(null);
    setManualDisconnect(false);
    autoConnectRef.current = target;
    if (settings.cameraId !== target) {
      update({ cameraId: target });
    }
    controller.connect(target);
  };

  const signaling = signalingState(controller.signaling);
  const session = sessionState(controller.phase);
  const live = controller.phase === 'live' && controller.remoteStream !== null;
  const lastSeen = formatLastSeen(lastSeenAt, now);

  const headerStatus = manualDisconnect
    ? {
        label: 'Disconnected',
        tone: 'neutral' as const,
        icon: 'wifiOff' as const,
        pulse: false,
      }
    : live
      ? { label: 'Live', tone: 'live' as const, icon: 'eye' as const, pulse: true }
      : session;

  const shareLogs = () => {
    const text =
      controller.entries.length === 0
        ? 'No logs'
        : controller.entries
            .slice()
            .reverse()
            .map(
              (entry) =>
                `[${formatClock(entry.at)}] ${entry.level.toUpperCase()} ${entry.message}`,
            )
            .join('\n');
    void Share.share({
      message: `FarView viewer diagnostics\n\n${text}`,
    });
  };

  const handleDisconnect = () => {
    setFullscreen(false);
    setManualDisconnect(true);
    controller.disconnect();
  };

  if (fullscreen && controller.remoteStream) {
    return (
      <View style={[styles.fullscreen, { backgroundColor: colors.videoBg }]}>
        <StatusBar hidden />
        <RTCView
          streamURL={controller.remoteStream.toURL()}
          style={StyleSheet.absoluteFill}
          objectFit="contain"
          mirror={false}
        />
        <View style={[styles.fsTop, { top: insets.top + spacing.md }]}>
          <StatusPill label="Live" tone="live" icon="eye" pulse />
          <Pressable
            onPress={() => setFullscreen(false)}
            style={[
              styles.fsClose,
              { backgroundColor: colors.overlay, borderColor: colors.borderStrong },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen"
          >
            <Text style={[styles.fsCloseText, { color: colors.text }]}>Exit</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const showVideo = controller.remoteStream !== null && connectedToTarget;
  const joining =
    controller.signaling === 'idle' ||
    controller.signaling === 'connecting' ||
    controller.signaling === 'authenticating';
  const otherCamera = connected && !connectedToTarget;
  const signalingError = controller.signaling === 'error';

  const placeholder = otherCamera
    ? {
        title: 'Another camera is live',
        body: `You are connected to another camera. Connect to switch to “${displayName}”.`,
      }
    : manualDisconnect
      ? {
          title: 'Disconnected',
          body: 'Tap Connect to start the live view again.',
        }
      : signalingError
        ? {
            title: 'Connection error',
            body:
              controller.signalingDetail ??
              'Check the connection setup in Camera settings.',
          }
        : !controller.cameraOnline && joining
          ? {
              title: 'Connecting',
              body: 'Joining this camera’s secure live view…',
            }
          : !controller.cameraOnline
            ? {
                title: 'Camera is offline',
                body: 'Live video will appear when the camera reconnects.',
              }
            : controller.phase === 'reconnecting'
              ? {
                  title: 'Reconnecting',
                  body: 'Trying to restore the live view…',
                }
              : controller.phase === 'failed'
                ? {
                    title: 'Couldn’t start the live view',
                    body:
                      controller.phaseDetail ??
                      'The camera is online but the live view could not start.',
                  }
                : {
                    title: 'Connecting',
                    body: 'Establishing a secure connection with the camera…',
                  };

  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <View style={[styles.flex, { backgroundColor: colors.bg }]}>
        <View
          style={[
            styles.header,
            { paddingHorizontal: spacing.lg, paddingTop: insets.top + spacing.md },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => {
              controller.disconnect();
              router.back();
            }}
            style={({ pressed }) => [
              styles.back,
              { backgroundColor: colors.panel, borderColor: colors.border },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Icon name="back" size={18} color={colors.text} />
          </Pressable>
          <View style={styles.headerText}>
            <Text
              style={[styles.headerTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {displayName}
            </Text>
            <View style={styles.headerStatus}>
              <StatusPill
                label={headerStatus.label}
                tone={headerStatus.tone}
                icon={headerStatus.icon}
                pulse={headerStatus.pulse}
              />
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Camera settings"
            onPress={() =>
              router.push({
                pathname: '/camera-settings',
                params: { camera: target, name: displayName },
              } as never)
            }
            style={({ pressed }) => [
              styles.settingsButton,
              { backgroundColor: colors.panel, borderColor: colors.border },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Icon name="gear" size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* Video area — full width, no technical overlays. */}
          <View style={[styles.stage, { backgroundColor: colors.videoBg }]}>
            {showVideo ? (
              <RTCView
                streamURL={controller.remoteStream!.toURL()}
                style={StyleSheet.absoluteFill}
                objectFit="contain"
                mirror={false}
              />
            ) : (
              <View style={styles.placeholder}>
                <View
                  style={[
                    styles.placeholderIcon,
                    { backgroundColor: colors.bgElevated },
                  ]}
                >
                  <Icon
                    name={
                      signalingError || controller.phase === 'failed'
                        ? 'alert'
                        : manualDisconnect
                          ? 'wifiOff'
                          : 'camera'
                    }
                    size={26}
                    color={
                      signalingError || controller.phase === 'failed'
                        ? colors.danger
                        : colors.textMuted
                    }
                  />
                </View>
                <Text style={[styles.placeholderTitle, { color: colors.text }]}>
                  {placeholder.title}
                </Text>
                <Text style={[styles.placeholderBody, { color: colors.textMuted }]}>
                  {placeholder.body}
                </Text>
                {!controller.cameraOnline &&
                !joining &&
                !manualDisconnect &&
                lastSeen ? (
                  <Text style={[styles.placeholderHint, { color: colors.textMuted }]}>
                    {lastSeen}
                  </Text>
                ) : null}
                {controller.phase === 'failed' || signalingError ? (
                  <Button
                    title="Retry"
                    variant="secondary"
                    compact
                    onPress={controller.retry}
                  />
                ) : manualDisconnect || !connectedToTarget ? (
                  <Button
                    title="Connect"
                    compact
                    onPress={handleConnect}
                  />
                ) : null}
              </View>
            )}
          </View>

          <View style={[styles.body, { paddingHorizontal: spacing.lg }]}>
            {/* Existing live controls only. */}
            <View style={styles.actionRow}>
              <Button
                title="Fullscreen"
                variant="secondary"
                onPress={() => setFullscreen(true)}
                disabled={!controller.remoteStream || !connectedToTarget}
                style={styles.actionButton}
              />
              <Button
                title="Disconnect"
                variant="secondary"
                onPress={handleDisconnect}
                disabled={!connected}
                style={styles.actionButton}
              />
            </View>

            {error ? (
              <View style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}>
                <Icon name="alert" size={15} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>
                  {error}
                </Text>
              </View>
            ) : null}

            {/* Simple connection summary; technical detail is collapsed. */}
            <Card style={styles.detailsCard}>
              <View style={styles.connectionRow}>
                <IconTile
                  name={live ? 'eye' : 'wifi'}
                  tone={live ? 'ok' : signalingError ? 'bad' : 'neutral'}
                  size={38}
                />
                <View style={styles.connectionText}>
                  <Text style={[styles.connectionTitle, { color: colors.text }]}>
                    Connection
                  </Text>
                  <Text
                    style={[styles.connectionSubtitle, { color: colors.textMuted }]}
                    numberOfLines={1}
                  >
                    {live
                      ? 'Live video is playing'
                      : manualDisconnect
                        ? 'Live view disconnected'
                        : placeholder.title}
                  </Text>
                </View>
                <StatusPill
                  label={headerStatus.label}
                  tone={headerStatus.tone}
                  icon={headerStatus.icon}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowDetails((value) => !value)}
                style={({ pressed }) => [
                  styles.detailsToggle,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Icon name="info" size={15} color={colors.textMuted} />
                <Text
                  style={[styles.detailsToggleText, { color: colors.textMuted }]}
                >
                  {showDetails ? 'Hide diagnostics' : 'Diagnostics'}
                </Text>
                <View style={styles.detailsToggleSpacer} />
                <Icon
                  name="back"
                  size={13}
                  color={colors.textFaint}
                  style={showDetails ? undefined : styles.chevronCollapsed}
                />
              </Pressable>
              {showDetails ? (
                <DebugPanel
                  sections={buildSections()}
                  logs={controller.entries}
                  onShare={shareLogs}
                  onClear={controller.clearLogs}
                  maxLogs={6}
                />
              ) : null}
            </Card>
          </View>
        </ScrollView>
      </View>
    </>
  );

  function buildSections(): DebugSection[] {
    const uptime =
      controller.connectedAt === null ? null : now - controller.connectedAt;
    return [
      {
        title: 'Connection',
        rows: [
          { label: 'Camera name', value: displayName },
          { label: 'Camera ID', value: target || '—' },
          {
            label: 'Signaling server',
            value: displaySignalingUrl(settings.signalingUrl) || 'not configured',
          },
          { label: 'Signaling', value: signaling.label },
          { label: 'Live view', value: headerStatus.label },
          {
            label: 'Camera status',
            value: controller.cameraOnline ? 'online' : 'offline',
          },
          {
            label: 'PeerConnection',
            value: controller.pc?.connectionState ?? '—',
          },
          { label: 'ICE state', value: controller.pc?.iceConnectionState ?? '—' },
          { label: 'Connect time', value: formatMs(controller.connectionTimeMs) },
          { label: 'Session uptime', value: formatDuration(uptime) },
          { label: 'Last seen', value: lastSeen ?? '—' },
        ],
      },
      {
        title: 'Media · receive',
        rows: [
          { label: 'Resolution', value: formatResolution(stats.width, stats.height) },
          { label: 'FPS', value: stats.fps === null ? '—' : stats.fps.toFixed(1) },
          { label: 'Bitrate', value: formatKbps(stats.bitrateKbps) },
          { label: 'Bytes received', value: formatBytes(stats.bytes) },
          { label: 'Packet loss', value: formatPercent(stats.packetLossPct) },
          { label: 'RTT', value: formatMs(stats.rttMs) },
          { label: 'Jitter', value: formatMs(stats.jitterMs) },
          { label: 'Audio', value: 'Off' },
        ],
      },
    ];
  }
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: spacing.md,
    gap: spacing.sm,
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
    gap: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerStatus: {
    flexDirection: 'row',
  },
  settingsButton: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  content: {
    paddingBottom: spacing.xxl,
  },
  stage: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  placeholderIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  placeholderTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  placeholderBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 420,
  },
  placeholderHint: {
    fontSize: 11,
  },
  body: {
    gap: spacing.md,
    paddingTop: spacing.lg,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
  errorCard: {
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
  detailsCard: {
    gap: spacing.md,
  },
  connectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  connectionText: {
    flex: 1,
    gap: 2,
  },
  connectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  connectionSubtitle: {
    fontSize: 12,
  },
  detailsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  detailsToggleText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  detailsToggleSpacer: {
    width: 12,
  },
  chevronCollapsed: {
    transform: [{ rotate: '180deg' }],
  },
  fullscreen: {
    flex: 1,
  },
  fsTop: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fsClose: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  fsCloseText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});
