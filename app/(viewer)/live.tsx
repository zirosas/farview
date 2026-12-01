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
import { useViewer } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import { VIDEO } from '../../src/config';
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
 * Live camera view: video first, minimal controls. No stale video is ever
 * presented as live — when the camera drops, the overlay says so and shows
 * when it was last seen.
 */
export default function LiveScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ camera?: string }>();
  const { settings, update } = useSettings();
  const { session: authSession } = useAuth();
  const { controller, lastSeenAt } = useViewer();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showDetails, setShowDetails] = useState(false);

  const target = (params.camera ?? '').trim() || settings.cameraId;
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

  // Connect (or switch cameras) when opened for a specific camera. An
  // explicit disconnect from the user is never overridden automatically.
  useEffect(() => {
    if (connectedToTarget || !target) return;
    if (autoConnectRef.current === target) return;
    if (!settings.signalingUrl.trim() || !authSession) {
      setError('Sign in and set the signaling server first.');
      return;
    }
    autoConnectRef.current = target;
    setError(null);
    if (settings.cameraId !== target) {
      update({ cameraId: target });
    }
    controller.connect(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, connectedToTarget]);

  const handleConnect = () => {
    if (!settings.signalingUrl.trim() || !authSession) {
      setError('Sign in and set the signaling server first.');
      return;
    }
    setError(null);
    if (settings.cameraId !== target) {
      update({ cameraId: target });
    }
    controller.connect(target);
  };

  const signaling = signalingState(controller.signaling);
  const session = sessionState(controller.phase);
  const live = controller.phase === 'live' && controller.remoteStream !== null;

  const lastSeen = formatLastSeen(lastSeenAt, now);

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
          <StatusPill
            label={session.label}
            tone={session.tone}
            icon={session.icon}
            pulse={session.pulse}
          />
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
        <View
          style={[styles.fsBottom, { bottom: insets.bottom + spacing.md }]}
        >
          <Text style={[styles.overlayText, { color: colors.text }]}>
            {controller.activeCameraId}
          </Text>
          <Text style={[styles.overlayText, { color: colors.text }]}>
            {formatDuration(
              controller.connectedAt === null
                ? null
                : now - controller.connectedAt,
            )}{' '}
            · {formatKbps(stats.bitrateKbps)}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <View style={[styles.flex, { backgroundColor: colors.bg }]}>
        <View style={[styles.header, { paddingHorizontal: spacing.lg, paddingTop: insets.top + spacing.md }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.back,
              { backgroundColor: colors.panel, borderColor: colors.border },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Text style={[styles.backGlyph, { color: colors.text }]}>‹</Text>
          </Pressable>
          <View style={styles.headerText}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {connectedToTarget ? controller.activeCameraId : target}
            </Text>
            <Text style={[styles.headerSubtitle, { color: colors.textFaint }]}>
              {displaySignalingUrl(settings.signalingUrl) || 'Not configured'}
            </Text>
          </View>
          <StatusPill
            label={session.label}
            tone={session.tone}
            icon={session.icon}
            pulse={session.pulse}
          />
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Video area */}
          <View style={[styles.stage, { backgroundColor: colors.videoBg, borderColor: colors.border }]}>
            {controller.remoteStream && connectedToTarget ? (
              <RTCView
                streamURL={controller.remoteStream.toURL()}
                style={StyleSheet.absoluteFill}
                objectFit="contain"
                mirror={false}
              />
            ) : (
              <View style={styles.placeholder}>
                <View
                  style={[styles.placeholderIcon, { backgroundColor: colors.bgElevated }]}
                >
                  <Icon
                    name={session.icon}
                    size={26}
                    color={
                      session.tone === 'bad'
                        ? colors.danger
                        : session.tone === 'warn'
                          ? colors.warn
                          : colors.textFaint
                    }
                  />
                </View>
                <Text style={[styles.placeholderTitle, { color: colors.text }]}>
                  {connected && !connectedToTarget
                    ? 'Another camera is live'
                    : controller.signaling === 'error'
                      ? 'Signaling error'
                      : controller.cameraOnline
                        ? 'Negotiating…'
                        : 'Camera offline'}
                </Text>
                <Text style={[styles.placeholderBody, { color: colors.textFaint }]}>
                  {connected && !connectedToTarget
                    ? `You are connected to “${controller.activeCameraId}”. Connect to switch to “${target}”.`
                    : controller.signaling === 'error'
                      ? controller.signalingDetail ??
                        'Check the Worker URL and pairing settings.'
                      : controller.cameraOnline
                        ? 'The camera is online. Establishing the secure connection…'
                        : lastSeen
                          ? `${lastSeen}. Live video resumes automatically when the camera reconnects.`
                          : 'The room is open. Live video starts as soon as the camera connects.'}
                </Text>
                {controller.phase === 'failed' ||
                controller.signaling === 'error' ? (
                  <Button
                    title="Retry"
                    variant="secondary"
                    compact
                    onPress={controller.retry}
                  />
                ) : !connectedToTarget ? (
                  <Button title="Connect" compact onPress={handleConnect} />
                ) : null}
              </View>
            )}

            {/* Live indicator over video */}
            {controller.remoteStream && connectedToTarget ? (
              <View style={styles.stageTop} pointerEvents="none">
                <StatusPill
                  label={live ? 'Live' : session.label}
                  tone={live ? 'live' : session.tone}
                  icon={live ? 'eye' : session.icon}
                  pulse={live}
                />
                <View style={styles.badges}>
                  <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.overlay }]}>
                    {VIDEO.height}p
                  </Text>
                  <Text style={[styles.badge, { color: colors.text, backgroundColor: colors.overlay }]}>
                    {VIDEO.frameRate} fps
                  </Text>
                  <Text style={[styles.badge, { color: colors.textMuted, backgroundColor: colors.overlay }]}>
                    Audio off
                  </Text>
                </View>
              </View>
            ) : null}

            {controller.remoteStream && connectedToTarget ? (
              <View style={styles.stageBottom} pointerEvents="none">
                <Text style={[styles.overlayText, { color: colors.text }]}>
                  {controller.activeCameraId}
                </Text>
                <Text style={[styles.overlayText, { color: colors.text }]}>
                  {formatDuration(
                    controller.connectedAt === null
                      ? null
                      : now - controller.connectedAt,
                  )}{' '}
                  · {formatKbps(stats.bitrateKbps)}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Minimal controls */}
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
              disabled={!connected}
              style={styles.actionButton}
            />
          </View>

          {error ? (
            <View style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}>
              <Icon name="alert" size={15} color={colors.danger} />
              <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
            </View>
          ) : null}

          {/* Connection details */}
          <Card style={styles.detailsCard}>
            <View style={styles.connectionRow}>
              <IconTile name="shield" tone="neutral" size={38} />
              <View style={styles.connectionText}>
                <Text style={[styles.connectionTitle, { color: colors.text }]}>
                  Connection
                </Text>
                <Text
                  style={[styles.connectionSubtitle, { color: colors.textFaint }]}
                  numberOfLines={1}
                >
                  {signaling.label} · {session.label}
                </Text>
              </View>
              <StatusPill
                label={stats.iceType === 'unknown' ? '—' : stats.iceType}
                tone={stats.iceType === 'relay' ? 'warn' : 'ok'}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowDetails((value) => !value)}
              style={({ pressed }) => [styles.detailsToggle, pressed && { opacity: 0.7 }]}
            >
              <Icon name="info" size={15} color={colors.textMuted} />
              <Text style={[styles.detailsToggleText, { color: colors.textMuted }]}>
                {showDetails ? 'Hide diagnostics' : 'Show diagnostics'}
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
          { label: 'Signaling', value: signaling.label },
          { label: 'Session', value: session.label },
          {
            label: 'Camera',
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
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  backGlyph: {
    fontSize: 26,
    lineHeight: 28,
    marginTop: -2,
  },
  headerText: {
    flex: 1,
    gap: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 11,
  },
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  stage: {
    aspectRatio: 16 / 9,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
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
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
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
