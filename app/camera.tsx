import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
} from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { RTCView } from 'react-native-webrtc';

import { Button } from '../src/components/Button';
import {
  DebugPanel,
  type DebugRow,
  type DebugSection,
} from '../src/components/DebugPanel';
import { Screen } from '../src/components/Screen';
import { StatusPill } from '../src/components/StatusPill';
import { useBattery } from '../src/hooks/useBattery';
import { useCameraController } from '../src/hooks/useCameraController';
import { useRtcStats } from '../src/hooks/useRtcStats';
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
import { phaseView, signalingView } from '../src/utils/status';

export default function CameraScreen() {
  const router = useRouter();
  const { settings } = useSettings();
  const controller = useCameraController(settings);
  const { width, height } = useWindowDimensions();
  const landscape = width >= height;
  const battery = useBattery();
  const [now, setNow] = useState(Date.now());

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

  const signaling = signalingView(controller.signaling);
  const session = phaseView(controller.phase);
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
        {
          label: 'Signaling',
          value: signaling.label,
          tone: signaling.tone === 'ok' ? 'ok' : signaling.tone === 'bad' ? 'bad' : 'warn',
        },
        { label: 'Session', value: session.label },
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
        { label: 'Stream uptime', value: formatDuration(uptime) },
        { label: 'Viewer', value: controller.viewerId ?? '—' },
      ],
    },
    {
      title: 'Media · send',
      rows: [
        {
          label: 'Target',
          value: '1280×720 · 15 fps · 500 kbps',
        },
        {
          label: 'Camera actual',
          value: formatResolution(
            localSettings?.width,
            localSettings?.height,
          ),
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
        {
          label: 'Battery',
          value:
            battery.level === null
              ? '—'
              : `${Math.round(battery.level * 100)}%${battery.charging ? ' ⚡' : ''}`,
        },
        {
          label: 'Camera permission',
          value: controller.permission,
          tone: controller.permission === 'denied' ? 'bad' : 'normal',
        },
        { label: 'ICE', value: controller.iceSummary },
      ],
    },
  ];

  return (
    <>
      <StatusBar style="light" />
      <Screen
        title="Camera"
        eyebrow="Broadcast mode"
        onBack={() => router.back()}
        right={<StatusPill label={signaling.label} tone={signaling.tone} />}
        scroll={false}
        contentStyle={styles.screenContent}
      >
        <View style={[styles.body, !landscape && styles.bodyPortrait]}>
          <View style={styles.left}>
            <View style={styles.stage}>
              {controller.localStream ? (
                <RTCView
                  streamURL={controller.localStream.toURL()}
                  style={StyleSheet.absoluteFill}
                  objectFit="cover"
                  mirror={false}
                />
              ) : (
                <View style={styles.standby}>
                  <Text style={styles.standbyLabel}>STANDBY</Text>
                  <Text style={styles.standbyTitle}>
                    {controller.phase === 'failed'
                      ? 'Camera unavailable'
                      : controller.signaling === 'error'
                        ? 'Signaling unavailable'
                        : 'Waiting for a viewer'}
                  </Text>
                  <Text style={styles.standbyBody}>
                    {controller.phase === 'failed'
                      ? controller.phaseDetail ??
                        'The camera could not be started.'
                      : controller.signaling === 'error'
                        ? controller.signalingDetail ??
                          'Check the Worker URL, Camera ID and auth token.'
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
                  <Text style={styles.standbyId}>
                    CAMERA ID · {settings.cameraId}
                  </Text>
                </View>
              )}

              <View style={styles.stageTop}>
                <StatusPill label={session.label} tone={session.tone} />
                <View style={styles.badges}>
                  <Text style={styles.badge}>720p</Text>
                  <Text style={styles.badge}>15 fps</Text>
                  <Text style={styles.badge}>500 kbps</Text>
                  <Text style={styles.badgeMuted}>AUDIO OFF</Text>
                </View>
              </View>

              {controller.localStream ? (
                <View style={styles.stageBottom}>
                  <Text style={styles.overlayText}>
                    {controller.viewerId
                      ? `VIEWER ${controller.viewerId.slice(-10)}`
                      : 'NO VIEWER'}
                  </Text>
                  <Text style={styles.overlayText}>
                    {formatDuration(uptime)}
                  </Text>
                  <Text style={styles.overlayText}>
                    {stats.iceType.toUpperCase()}
                  </Text>
                  <Text style={styles.overlayText}>
                    {formatKbps(stats.bitrateKbps)}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.controls}>
              <Button
                title="Stop stream"
                variant="danger"
                onPress={controller.stopStreaming}
                disabled={!controller.viewerId}
                style={styles.controlButton}
              />
              <Button
                title="Reconnect signaling"
                variant="ghost"
                onPress={controller.reconnectSignaling}
                style={styles.controlButton}
              />
            </View>
          </View>

          <ScrollView
            style={[styles.right, !landscape && styles.rightPortrait]}
            contentContainerStyle={styles.rightContent}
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
        </View>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  screenContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.md,
  },
  bodyPortrait: {
    flexDirection: 'column',
  },
  left: {
    flex: 1.35,
    gap: spacing.md,
  },
  stage: {
    flex: 1,
    minHeight: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.videoBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  standby: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  standbyLabel: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 3,
  },
  standbyTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  standbyBody: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 420,
  },
  standbyId: {
    color: colors.textFaint,
    fontFamily: font.mono,
    fontSize: 10,
    letterSpacing: 1,
    marginTop: spacing.sm,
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
  controls: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlButton: {
    flex: 1,
  },
  right: {
    flex: 1,
  },
  rightPortrait: {
    maxHeight: 280,
  },
  rightContent: {
    paddingBottom: spacing.md,
  },
});
