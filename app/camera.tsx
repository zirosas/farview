import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
} from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { RTCView } from 'react-native-webrtc';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../src/components/Button';
import { DebugPanel, type DebugSection } from '../src/components/DebugPanel';
import { Icon } from '../src/components/Icon';
import { StatusPill } from '../src/components/StatusPill';
import { useBattery } from '../src/hooks/useBattery';
import { useCameraController } from '../src/hooks/useCameraController';
import { loadCameraCredentials } from '../src/pairing/device';
import { useRtcStats } from '../src/hooks/useRtcStats';
import { useSettings } from '../src/settings';
import {
  forcedDarkTheme,
  spacing,
  radius,
} from '../src/theme';
import {
  formatBytes,
  formatClock,
  formatDuration,
  formatKbps,
  formatMs,
  formatPercent,
  formatResolution,
} from '../src/utils/format';
import { batteryState } from '../src/utils/uiState';
import { displaySignalingUrl } from '../src/utils/signalingUrl';
import { sessionState, signalingState } from '../src/utils/uiState';

/**
 * Camera Mode — a standalone, always-dark screen built for long-running
 * operation. No tab bar, minimal controls: preview, status, screen saver and
 * stop monitoring.
 */
export default function CameraScreen() {
  const router = useRouter();
  const { settings } = useSettings();
  const [credentials, setCredentials] = useState<
    Awaited<ReturnType<typeof loadCameraCredentials>> | null
  >(null);

  useEffect(() => {
    let mounted = true;
    loadCameraCredentials()
      .then((loaded) => {
        if (!mounted) return;
        setCredentials(loaded);
        if (!loaded.token) {
          router.replace('/camera-pair');
        }
      })
      .catch(() => {
        if (mounted) router.replace('/camera-pair');
      });
    return () => {
      mounted = false;
    };
  }, [router]);

  const cameraAuth = React.useMemo(
    () =>
      credentials?.token
        ? {
            cameraId: credentials.cameraId,
            deviceId: credentials.deviceId,
            getToken: async () => credentials.token,
          }
        : null,
    [credentials],
  );

  const controller = useCameraController(settings, cameraAuth);
  const { width, height } = useWindowDimensions();
  const landscape = width >= height;
  const t = forcedDarkTheme;
  const colors = t.colors;

  const { level, charging } = useBattery();
  const battery = batteryState(level, charging);
  const [now, setNow] = useState(Date.now());
  const [screenSaver, setScreenSaver] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (!controller.localStream) return;
    const tag = 'farview-camera-stream';
    activateKeepAwakeAsync(tag).catch(() => {
      // Screen sleep prevention is best-effort.
    });
    return () => {
      deactivateKeepAwake(tag).catch(() => {
        // Ignore cleanup failures.
      });
    };
  }, [controller.localStream]);

  useEffect(() => {
    ScreenOrientation.lockAsync(
      ScreenOrientation.OrientationLock.LANDSCAPE,
    ).catch(() => {
      // Orientation lock can fail on some devices; the layout is responsive.
    });
    return () => {
      ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP,
      ).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const stats = useRtcStats(
    controller.pc,
    'camera',
    controller.phase !== 'idle',
  );

  const signaling = signalingState(controller.signaling);
  const session = sessionState(controller.phase);
  const streaming = controller.localStream !== null;
  const uptime =
    controller.streamStartedAt === null
      ? null
      : now - controller.streamStartedAt;

  const localTrack = controller.localStream?.getVideoTracks()[0];
  const localSettings = localTrack?.getSettings();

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
      message: `FarView camera diagnostics\n\n${text}`,
    });
  };

  const sections: DebugSection[] = [
    {
      title: 'Connection',
      rows: [
        { label: 'Signaling', value: signaling.label },
        { label: 'Session', value: session.label },
        {
          label: 'PeerConnection',
          value: controller.pc?.connectionState ?? '—',
        },
        { label: 'ICE state', value: controller.pc?.iceConnectionState ?? '—' },
        { label: 'Connect time', value: formatMs(controller.connectionTimeMs) },
        { label: 'Stream uptime', value: formatDuration(uptime) },
        { label: 'Viewer', value: controller.viewerId ?? '—' },
        {
          label: 'Server',
          value: displaySignalingUrl(settings.signalingUrl) || '—',
        },
      ],
    },
    {
      title: 'Media · send',
      rows: [
        {
          label: 'Camera actual',
          value: formatResolution(localSettings?.width, localSettings?.height),
        },
        { label: 'FPS', value: stats.fps === null ? '—' : stats.fps.toFixed(1) },
        { label: 'Bitrate', value: formatKbps(stats.bitrateKbps) },
        { label: 'Bytes sent', value: formatBytes(stats.bytes) },
        { label: 'Packet loss', value: formatPercent(stats.packetLossPct) },
        { label: 'RTT', value: formatMs(stats.rttMs) },
        {
          label: 'Quality limit',
          value: stats.qualityLimitationReason ?? '—',
        },
        { label: 'Audio', value: 'Off' },
      ],
    },
    {
      title: 'Device',
      rows: [
        { label: 'Battery', value: battery.label },
        {
          label: 'Camera permission',
          value: controller.permission,
        },
      ],
    },
  ];

  return (
    <>
      <StatusBar style="light" hidden={screenSaver} />
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.bg }]}
        edges={['top', 'bottom', 'left', 'right']}
      >
        <View style={styles.flex}>
          {/* Top status bar */}
          <View style={[styles.statusRow, { paddingHorizontal: spacing.lg }]}>
            <View style={styles.statusRowLeft}>
              <StatusPill
                label={streaming ? 'Monitoring' : 'Standby'}
                tone={streaming ? 'live' : 'neutral'}
                icon={streaming ? 'eye' : 'power'}
                pulse={streaming}
              />
              <StatusPill
                label={battery.label}
                tone={battery.tone}
                icon={battery.icon}
              />
            </View>
            <View style={styles.statusRowRight}>
              <Text style={[styles.uptime, { color: colors.textMuted }]}>
                {formatDuration(uptime)}
              </Text>
              <Button
                title="Pair QR"
                variant="ghost"
                compact
                onPress={() => router.push('/camera-pair')}
              />
            </View>
          </View>

          {/* Preview */}
          <View style={[styles.flex, landscape ? undefined : styles.bodyPortrait]}>
            <View style={[styles.stage, { marginHorizontal: spacing.lg }]}>
              {controller.localStream ? (
                <>
                  <RTCView
                    streamURL={controller.localStream.toURL()}
                    style={StyleSheet.absoluteFill}
                    objectFit="cover"
                    mirror={false}
                  />
                  {/* Screen saver: dims the preview to save attention/power. */}
                  <Pressable
                    style={[
                      styles.screenSaverOverlay,
                      { opacity: screenSaver ? 0.94 : 0 },
                    ]}
                    onPress={() => setScreenSaver(false)}
                    accessibilityLabel="Wake from screen saver"
                  >
                    <View style={styles.screenSaverContent} pointerEvents="none">
                      <Text style={[styles.screenSaverClock, { color: colors.text }]}>
                        {formatClock(now)}
                      </Text>
                      <Text
                        style={[styles.screenSaverMeta, { color: colors.textMuted }]}
                      >
                        Monitoring · {formatDuration(uptime)}
                      </Text>
                    </View>
                  </Pressable>
                </>
              ) : (
                <View style={styles.standby}>
                  <View style={[styles.standbyIcon, { backgroundColor: colors.panel }]}>
                    <Icon
                      name={session.icon}
                      size={28}
                      color={
                        session.tone === 'bad'
                          ? colors.danger
                          : session.tone === 'warn'
                            ? colors.warn
                            : colors.textFaint
                      }
                    />
                  </View>
                  <Text style={[styles.standbyTitle, { color: colors.text }]}>
                    {controller.phase === 'failed'
                      ? 'Camera unavailable'
                      : controller.signaling === 'error'
                        ? 'Signaling unavailable'
                        : 'Waiting for a viewer'}
                  </Text>
                  <Text style={[styles.standbyBody, { color: colors.textMuted }]}>
                    {controller.phase === 'failed'
                      ? controller.phaseDetail ??
                        'The camera could not be started. Retry below.'
                      : controller.signaling === 'error'
                        ? controller.signalingDetail ??
                          'Check the signaling URL in Settings.'
                        : 'Capture is off. No video is encoded or transmitted until a viewer connects.'}
                  </Text>
                  {controller.permission === 'denied' ? (
                    <Button
                      title="Grant camera permission"
                      onPress={() => void controller.requestPermission()}
                      variant="secondary"
                      compact
                    />
                  ) : null}
                  {controller.phase === 'failed' ? (
                    <Button
                      title="Retry camera"
                      onPress={controller.retrySession}
                      variant="secondary"
                      compact
                    />
                  ) : null}
                  <Text style={[styles.standbyId, { color: colors.textFaint }]}>
                    Camera · {credentials?.cameraId ?? '—'}
                  </Text>
                </View>
              )}

              {!screenSaver && streaming ? (
                <View style={styles.stageTop} pointerEvents="none">
                  <StatusPill
                    label={controller.viewerId ? 'Viewer connected' : 'No viewer'}
                    tone={controller.viewerId ? 'live' : 'neutral'}
                    icon={controller.viewerId ? 'eye' : 'power'}
                    pulse={Boolean(controller.viewerId)}
                  />
                  <Text style={[styles.stageMeta, { color: colors.text }]}>
                    {formatResolution(localSettings?.width, localSettings?.height)} ·{' '}
                    {formatKbps(stats.bitrateKbps)}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Controls */}
            <View style={[styles.controls, { paddingHorizontal: spacing.lg }]}>
              <View style={styles.screenSaverRow}>
                <View style={styles.screenSaverText}>
                  <Text style={[styles.screenSaverTitle, { color: colors.text }]}>
                    Screen saver
                  </Text>
                  <Text style={[styles.screenSaverHint, { color: colors.textFaint }]}>
                    Dims the preview; tap to wake. Keeps the screen on.
                  </Text>
                </View>
                <Switch
                  value={screenSaver}
                  onValueChange={setScreenSaver}
                  trackColor={{ false: colors.border, true: colors.primarySoft }}
                  thumbColor={screenSaver ? colors.primary : colors.textFaint}
                />
              </View>
              <View style={styles.controlRow}>
                <Button
                  title={streaming ? 'Stop' : 'Stopped'}
                  variant={streaming ? 'danger' : 'ghost'}
                  onPress={controller.stopStreaming}
                  disabled={!controller.viewerId}
                  style={styles.controlButton}
                />
                <Button
                  title="Reconnect"
                  variant="ghost"
                  onPress={controller.reconnectSignaling}
                  style={styles.controlButton}
                />
                <Button
                  title="Pair viewer"
                  variant="secondary"
                  onPress={() => router.push('/camera-pair')}
                  style={styles.controlButton}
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
                <Icon name="info" size={14} color={colors.textMuted} />
                <Text style={[styles.detailsToggleText, { color: colors.textMuted }]}>
                  {showDetails ? 'Hide diagnostics' : 'Diagnostics'}
                </Text>
                <Icon
                  name="back"
                  size={12}
                  color={colors.textFaint}
                  style={showDetails ? undefined : styles.chevronCollapsed}
                />
              </Pressable>
            </View>

            {showDetails ? (
              <ScrollView
                style={styles.detailsScroll}
                contentContainerStyle={[styles.detailsContent, { paddingHorizontal: spacing.lg }]}
                showsVerticalScrollIndicator={false}
              >
                <DebugPanel
                  sections={sections}
                  logs={controller.entries}
                  onShare={shareLogs}
                  onClear={controller.clearLogs}
                  maxLogs={8}
                />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  statusRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  uptime: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statusRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bodyPortrait: {
    flexDirection: 'column',
  },
  stage: {
    flex: 1,
    minHeight: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  standby: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  standbyIcon: {
    width: 60,
    height: 60,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  standbyTitle: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  standbyBody: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 420,
  },
  standbyId: {
    fontSize: 10,
    letterSpacing: 1,
    marginTop: spacing.sm,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  screenSaverOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenSaverContent: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  screenSaverClock: {
    fontSize: 52,
    fontWeight: '200',
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  screenSaverMeta: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.4,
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
  stageMeta: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
    backgroundColor: 'rgba(10, 14, 19, 0.72)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  controls: {
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  screenSaverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  screenSaverText: {
    flex: 1,
    gap: 2,
  },
  screenSaverTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  screenSaverHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  controlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlButton: {
    flex: 1,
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
  chevronCollapsed: {
    transform: [{ rotate: '180deg' }],
  },
  detailsScroll: {
    flex: 1,
  },
  detailsContent: {
    paddingBottom: spacing.xl,
  },
});
