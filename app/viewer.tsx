import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import { Button } from '../src/components/Button';
import {
  DebugPanel,
  type DebugSection,
} from '../src/components/DebugPanel';
import { Field } from '../src/components/Field';
import { Screen } from '../src/components/Screen';
import { StatusPill } from '../src/components/StatusPill';
import { useBattery } from '../src/hooks/useBattery';
import { useCameraList } from '../src/hooks/useCameraList';
import { useRtcStats } from '../src/hooks/useRtcStats';
import { useViewerController } from '../src/hooks/useViewerController';
import { useSettings } from '../src/settings';
import { colors, font, radius, spacing } from '../src/theme';
import {
  formatBytes,
  formatClock,
  formatDuration,
  formatKbps,
  formatMs,
  formatPercent,
  formatResolution,
} from '../src/utils/format';
import { displaySignalingUrl, isValidSignalingUrl } from '../src/utils/signalingUrl';
import { phaseView, signalingView } from '../src/utils/status';

export default function ViewerScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const controller = useViewerController(settings);
  const cameraList = useCameraList(settings.signalingUrl, settings.token);
  const insets = useSafeAreaInsets();
  const battery = useBattery();

  const [cameraIdDraft, setCameraIdDraft] = useState(settings.cameraId);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [now, setNow] = useState(Date.now());

  const connected = controller.activeCameraId !== null;
  const signaling = signalingView(controller.signaling);
  const session = phaseView(controller.phase);

  useEffect(() => {
    if (!connected) setCameraIdDraft(settings.cameraId);
  }, [settings.cameraId, connected]);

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

  const stats = useRtcStats(
    controller.pc,
    'viewer',
    controller.phase !== 'idle',
  );

  const uptime =
    controller.connectedAt === null ? null : now - controller.connectedAt;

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

  const handleConnect = () => {
    const target = cameraIdDraft.trim();
    if (!target) {
      setError('Camera ID is required.');
      return;
    }
    if (!isValidSignalingUrl(settings.signalingUrl)) {
      setError('Set a valid Worker URL on the home screen first.');
      return;
    }
    if (!settings.token) {
      setError('Set the auth token on the home screen first.');
      return;
    }
    setError(null);
    update({ cameraId: target });
    controller.connect(target);
  };

  const handleDisconnect = () => {
    setFullscreen(false);
    controller.disconnect();
  };

  if (fullscreen && controller.remoteStream) {
    return (
      <View style={styles.fullscreen}>
        <StatusBar hidden />
        <RTCView
          streamURL={controller.remoteStream.toURL()}
          style={StyleSheet.absoluteFill}
          objectFit="contain"
          mirror={false}
        />
        <View style={[styles.fsTop, { top: insets.top + spacing.md }]}>
          <StatusPill label={session.label} tone={session.tone} />
          <Pressable
            onPress={() => setFullscreen(false)}
            style={styles.fsClose}
            accessibilityRole="button"
            accessibilityLabel="Exit fullscreen"
          >
            <Text style={styles.fsCloseText}>Close</Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.fsBottom,
            { bottom: insets.bottom + spacing.md },
          ]}
        >
          <Text style={styles.overlayText}>
            {controller.activeCameraId}
          </Text>
          <Text style={styles.overlayText}>
            {formatKbps(stats.bitrateKbps)} ·{' '}
            {stats.fps === null ? '—' : `${stats.fps.toFixed(0)} fps`}
          </Text>
          <Text style={styles.overlayText}>
            {formatDuration(uptime)} · {stats.iceType.toUpperCase()}
          </Text>
        </View>
      </View>
    );
  }

  const sections: DebugSection[] = [
    {
      title: 'Connection',
      rows: [
        {
          label: 'Signaling',
          value: signaling.label,
          tone: signaling.tone === 'ok' ? 'ok' : signaling.tone === 'bad' ? 'bad' : 'warn',
        },
        { label: 'Session', value: session.label },
        {
          label: 'Camera',
          value: controller.cameraOnline ? 'online' : 'offline',
          tone: controller.cameraOnline ? 'ok' : 'warn',
        },
        {
          label: 'PeerConnection',
          value: controller.pc?.connectionState ?? '—',
        },
        {
          label: 'ICE state',
          value: controller.pc?.iceConnectionState ?? '—',
        },
        {
          label: 'Path',
          value:
            stats.iceType === 'unknown'
              ? '—'
              : `${stats.iceType} (${stats.localCandidateType ?? '?'} → ${stats.remoteCandidateType ?? '?'})`,
          tone: stats.iceType === 'relay' ? 'warn' : 'normal',
        },
        { label: 'Connect time', value: formatMs(controller.connectionTimeMs) },
        { label: 'Session uptime', value: formatDuration(uptime) },
        { label: 'Camera ID', value: controller.activeCameraId ?? '—' },
      ],
    },
    {
      title: 'Media · receive',
      rows: [
        {
          label: 'Resolution',
          value: formatResolution(stats.width, stats.height),
        },
        { label: 'FPS', value: stats.fps === null ? '—' : stats.fps.toFixed(1) },
        { label: 'Bitrate', value: formatKbps(stats.bitrateKbps) },
        { label: 'Bytes received', value: formatBytes(stats.bytes) },
        { label: 'Packet loss', value: formatPercent(stats.packetLossPct) },
        { label: 'RTT', value: formatMs(stats.rttMs) },
        { label: 'Jitter', value: formatMs(stats.jitterMs) },
        { label: 'Audio', value: 'Off' },
      ],
    },
    {
      title: 'Device',
      rows: [
        {
          label: 'Battery',
          value:
            battery.level === null
              ? '—'
              : `${Math.round(battery.level * 100)}%${battery.charging ? ' ⚡' : ''}`,
        },
        { label: 'ICE', value: controller.iceSummary },
      ],
    },
  ];

  return (
    <>
      <StatusBar style="light" />
      <Screen
        title="Viewer"
        eyebrow="Watch mode"
        onBack={() => router.back()}
        right={<StatusPill label={signaling.label} tone={signaling.tone} />}
      >
        {!connected ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Connect to a camera</Text>

              {cameraList.status === 'loading' ? (
                <Text style={styles.cameraListHint}>Loading cameras…</Text>
              ) : null}
              {cameraList.status === 'ready' &&
              cameraList.cameraIds.length > 0 ? (
                <View style={styles.cameraList}>
                  {cameraList.cameraIds.map((id) => {
                    const selected = cameraIdDraft === id;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => {
                          setCameraIdDraft(id);
                          setError(null);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.cameraChip,
                          selected && styles.cameraChipActive,
                          pressed && styles.cameraChipPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.cameraChipText,
                            selected && styles.cameraChipTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {id}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {cameraList.status === 'ready' &&
              cameraList.cameraIds.length === 0 ? (
                <Text style={styles.cameraListHint}>
                  No cameras are configured on the Worker yet.
                </Text>
              ) : null}
              {cameraList.status === 'error' ? (
                <Text style={styles.cameraListHint} numberOfLines={2}>
                  Camera list unavailable: {cameraList.error}
                </Text>
              ) : null}

              <Field
                label="Camera ID"
                value={cameraIdDraft}
                onChangeText={(value) => {
                  setCameraIdDraft(value);
                  setError(null);
                }}
                placeholder="camera-01"
                hint="Select a camera above, or enter a custom ID."
              />
              <View style={styles.serverRow}>
                <Text style={styles.serverLabel}>Signaling</Text>
                <Text style={styles.serverValue} numberOfLines={1}>
                  {displaySignalingUrl(settings.signalingUrl) || 'Not configured'}
                </Text>
              </View>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Button title="Connect" onPress={handleConnect} />
              <Text style={styles.note}>
                You can connect before the camera is online. The live feed
                starts automatically when the camera appears and accepts the
                request.
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>How it works</Text>
              <Text style={styles.step}>1. Viewer joins the camera's room.</Text>
              <Text style={styles.step}>
                2. Camera wakes up and captures 720p / 15 fps video.
              </Text>
              <Text style={styles.step}>
                3. WebRTC connects directly, or through TURN if needed.
              </Text>
              <Text style={styles.step}>
                4. On disconnect the camera stops capture immediately.
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.stage}>
              {controller.remoteStream ? (
                <RTCView
                  streamURL={controller.remoteStream.toURL()}
                  style={StyleSheet.absoluteFill}
                  objectFit="contain"
                  mirror={false}
                />
              ) : (
                <View style={styles.placeholder}>
                  <Text style={styles.placeholderLabel}>
                    {controller.signaling === 'error'
                      ? 'SIGNALING ERROR'
                      : controller.cameraOnline
                        ? 'NEGOTIATING'
                        : 'CAMERA OFFLINE'}
                  </Text>
                  <Text style={styles.placeholderTitle}>
                    {controller.phase === 'failed'
                      ? 'Stream failed'
                      : controller.signaling === 'error'
                        ? 'Signaling failed'
                        : controller.cameraOnline
                          ? 'Waiting for video'
                          : 'Waiting for the camera'}
                  </Text>
                  <Text style={styles.placeholderBody}>
                    {controller.phase === 'failed'
                      ? controller.phaseDetail ??
                        'The peer connection could not be established.'
                      : controller.signaling === 'error'
                        ? controller.signalingDetail ??
                          'Check the Worker URL, Camera ID and auth token.'
                        : controller.cameraOnline
                          ? 'The camera is online. Establishing the WebRTC session…'
                          : 'The room is open. Video starts as soon as the camera phone connects.'}
                  </Text>
                  {controller.phase === 'failed' ||
                  controller.signaling === 'error' ? (
                    <Button
                      title="Retry signaling"
                      variant="secondary"
                      compact
                      onPress={controller.retry}
                    />
                  ) : null}
                </View>
              )}

              <View style={styles.stageTop}>
                <StatusPill label={session.label} tone={session.tone} />
                <View style={styles.badges}>
                  <Text style={styles.badge}>720p</Text>
                  <Text style={styles.badge}>15 fps</Text>
                  <Text style={styles.badgeMuted}>AUDIO OFF</Text>
                </View>
              </View>

              {controller.remoteStream ? (
                <View style={styles.stageBottom}>
                  <Text style={styles.overlayText}>
                    {controller.activeCameraId}
                  </Text>
                  <Text style={styles.overlayText}>
                    {formatKbps(stats.bitrateKbps)}
                  </Text>
                  <Text style={styles.overlayText}>
                    {stats.iceType.toUpperCase()}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.actionRow}>
              <Button
                title="Fullscreen"
                variant="secondary"
                onPress={() => setFullscreen(true)}
                disabled={!controller.remoteStream}
                style={styles.actionButton}
              />
              <Button
                title="Disconnect"
                variant="danger"
                onPress={handleDisconnect}
                style={styles.actionButton}
              />
            </View>

            <DebugPanel
              sections={sections}
              logs={controller.entries}
              onShare={shareLogs}
              onClear={controller.clearLogs}
              maxLogs={8}
            />
          </>
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  cameraList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  cameraChip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panelAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  cameraChipPressed: {
    opacity: 0.75,
  },
  cameraChipText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  cameraChipTextActive: {
    color: colors.accent,
  },
  cameraListHint: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 15,
  },
  serverRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  serverLabel: {
    color: colors.textMuted,
    fontSize: 12,
  },
  serverValue: {
    color: colors.text,
    fontFamily: font.mono,
    fontSize: 11,
    flexShrink: 1,
    textAlign: 'right',
  },
  error: {
    color: colors.danger,
    fontSize: 12,
  },
  note: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 16,
  },
  step: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
  },
  stage: {
    aspectRatio: 16 / 9,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.videoBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  placeholderLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2.4,
  },
  placeholderTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  placeholderBody: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 420,
  },
  stageTop: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    color: colors.text,
    backgroundColor: 'rgba(10, 14, 19, 0.72)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    overflow: 'hidden',
  },
  badgeMuted: {
    color: colors.textMuted,
    backgroundColor: 'rgba(10, 14, 19, 0.72)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    overflow: 'hidden',
  },
  stageBottom: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: 'rgba(10, 14, 19, 0.72)',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  overlayText: {
    color: colors.text,
    fontFamily: font.mono,
    fontSize: 10,
    letterSpacing: 0.4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
  fullscreen: {
    flex: 1,
    backgroundColor: colors.videoBg,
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
    backgroundColor: 'rgba(10, 14, 19, 0.8)',
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  fsCloseText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  fsBottom: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: 'rgba(10, 14, 19, 0.72)',
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
