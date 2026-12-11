import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
} from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import {
  Alert,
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
import { StatusPill, type StatusTone } from '../src/components/StatusPill';
import { useAuth } from '../src/auth/AuthProvider';
import { useBattery } from '../src/hooks/useBattery';
import { useCameraController } from '../src/hooks/useCameraController';
import { loadCameraCredentials } from '../src/pairing/device';
import { useRtcStats } from '../src/hooks/useRtcStats';
import { useSettings } from '../src/settings';
import { forcedDarkTheme, spacing, radius } from '../src/theme';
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
 * Use as Camera — a standalone, always-dark screen built for long-running
 * operation. It shows the camera preview, whether this phone is available,
 * how many viewers are connected, and where to find the pairing code.
 */
export default function CameraScreen() {
  const router = useRouter();
  const { ready: authReady, session: authSession } = useAuth();
  const signedIn = Boolean(authSession);
  const { settings, update } = useSettings();
  const [credentials, setCredentials] = useState<
    Awaited<ReturnType<typeof loadCameraCredentials>> | null
  >(null);

  // A camera is only usable while signed in. Without a session the screen
  // neither loads device credentials nor starts capture; it returns to sign-in.
  useEffect(() => {
    if (!authReady) return;
    if (!signedIn) {
      setCredentials(null);
      router.replace(
        {
          pathname: '/auth/sign-in',
          params: { next: '/camera' },
        } as never,
      );
      return;
    }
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
  }, [authReady, router, signedIn]);

  const cameraAuth = React.useMemo(
    () =>
      signedIn && credentials?.token
        ? {
            cameraId: credentials.cameraId,
            deviceId: credentials.deviceId,
            getToken: async () => credentials.token,
          }
        : null,
    [credentials, signedIn],
  );

  // Signing out clears this phone's camera registration. Stop an already
  // running camera when that transition happens; checking only the current
  // value would break older installs whose settings predate the saved id.
  const registeredDeviceId = settings.cameraDeviceId.trim();
  const previousRegisteredDeviceId = React.useRef(registeredDeviceId);
  useEffect(() => {
    const wasRegistered = previousRegisteredDeviceId.current.trim();
    previousRegisteredDeviceId.current = registeredDeviceId;
    if (wasRegistered && !registeredDeviceId) setCredentials(null);
  }, [registeredDeviceId]);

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

  // Keep the screen on while this phone is acting as a camera, not only while
  // a viewer is actively streaming. If the screen is allowed to sleep, Android
  // backgrounds the app, the signaling socket drops, and the camera disappears
  // as offline. The lock is released as soon as the camera service is stopped
  // or this screen unmounts.
  useEffect(() => {
    if (!controller.running) return;
    const tag = 'farview-camera';
    let cancelled = false;
    activateKeepAwakeAsync(tag)
      .then(() => {
        // The screen may have closed before activation resolved; release it.
        if (cancelled) {
          deactivateKeepAwake(tag).catch(() => {});
        }
      })
      .catch(() => {
        // Screen sleep prevention is best-effort.
      });
    return () => {
      cancelled = true;
      deactivateKeepAwake(tag).catch(() => {
        // Ignore cleanup failures.
      });
    };
  }, [controller.running]);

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
  const viewerConnected = controller.viewerId !== null;
  const cameraName = settings.deviceName.trim() || 'This phone';
  const uptime =
    controller.streamStartedAt === null
      ? null
      : now - controller.streamStartedAt;

  const localTrack = controller.localStream?.getVideoTracks()[0];
  const localSettings = localTrack?.getSettings();

  const cameraState: { label: string; tone: StatusTone; icon: 'camera' | 'refresh' | 'wifiOff'; pulse?: boolean } =
    !controller.running
      ? { label: 'Offline', tone: 'neutral', icon: 'wifiOff' }
      : controller.signaling === 'online'
        ? { label: 'Online', tone: 'primary', icon: 'camera' }
        : controller.signaling === 'error'
          ? { label: 'Offline', tone: 'bad', icon: 'wifiOff' }
          : { label: 'Connecting', tone: 'warn', icon: 'refresh', pulse: true };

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

  const explainAccountChange = () => {
    Alert.alert(
      'Change camera account',
      'First remove this camera from Devices on your viewing phone. Then open Pairing QR / code here and sign in with the new Google account on both phones.',
      [{ text: 'OK' }],
    );
  };

  const sections: DebugSection[] = [
    {
      title: 'Connection',
      rows: [
        { label: 'Camera name', value: cameraName },
        { label: 'Camera', value: controller.running ? 'on' : 'off' },
        { label: 'Signaling', value: signaling.label },
        { label: 'Live view', value: session.label },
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

  if (!authReady || !authSession) return null;

  return (
    <>
      <StatusBar style="light" hidden={screenSaver} />
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.bg }]}
        edges={['top', 'bottom', 'left', 'right']}
      >
        <View style={styles.flex}>
          {/* Camera identity and availability */}
          <View style={[styles.statusRow, { paddingHorizontal: spacing.lg }]}>
            <View style={styles.statusRowLeft}>
              <Text
                style={[styles.cameraName, { color: colors.text }]}
                numberOfLines={1}
              >
                {cameraName}
              </Text>
              <View style={styles.pillRow}>
                <StatusPill
                  label={cameraState.label}
                  tone={cameraState.tone}
                  icon={cameraState.icon}
                  pulse={cameraState.pulse}
                />
                <StatusPill
                  label={viewerConnected ? '1 viewer' : 'No viewers'}
                  tone={viewerConnected ? 'live' : 'neutral'}
                  icon={viewerConnected ? 'eye' : 'eyeOff'}
                  pulse={viewerConnected}
                />
              </View>
            </View>
            <View style={styles.statusRowRight}>
              <StatusPill
                label={battery.label}
                tone={battery.tone}
                icon={battery.icon}
              />
              <Button
                title="Mode"
                variant="ghost"
                compact
                onPress={() => router.push('/mode' as never)}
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
                        Camera on · {formatDuration(uptime)}
                      </Text>
                    </View>
                  </Pressable>
                  {!screenSaver ? (
                    <View style={styles.stageTop} pointerEvents="none">
                      <Text
                        style={[
                          styles.previewBadge,
                          { color: colors.text, backgroundColor: colors.overlay },
                        ]}
                      >
                        Preview
                      </Text>
                      <StatusPill
                        label={viewerConnected ? '1 viewer' : 'No viewers'}
                        tone={viewerConnected ? 'live' : 'neutral'}
                        icon={viewerConnected ? 'eye' : 'eyeOff'}
                        pulse={viewerConnected}
                      />
                    </View>
                  ) : null}
                </>
              ) : (
                <View style={styles.standby}>
                  <View style={[styles.standbyIcon, { backgroundColor: colors.panel }]}>
                    <Icon
                      name={
                        !controller.running
                          ? 'camera'
                          : controller.phase === 'failed' ||
                              controller.signaling === 'error'
                            ? 'alert'
                            : 'camera'
                      }
                      size={28}
                      color={
                        controller.phase === 'failed' ||
                        controller.signaling === 'error'
                          ? colors.danger
                          : colors.textMuted
                      }
                    />
                  </View>
                  <Text style={[styles.standbyTitle, { color: colors.text }]}>
                    {!controller.running
                      ? 'Camera off'
                      : controller.phase === 'failed'
                        ? 'Camera unavailable'
                        : controller.signaling === 'error'
                          ? 'Connection error'
                          : 'Ready to pair'}
                  </Text>
                  <Text style={[styles.standbyBody, { color: colors.textMuted }]}>
                    {!controller.running
                      ? 'Start the camera when you are ready to share a live view.'
                      : controller.phase === 'failed'
                        ? controller.phaseDetail ??
                          'The camera could not be started. Retry below.'
                        : controller.signaling === 'error'
                          ? controller.signalingDetail ??
                            'Check the signaling URL in Settings.'
                          : 'Open FarView on another phone and pair with this camera. Your preview appears when someone starts watching.'}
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
                  {controller.signaling === 'error' ? (
                    <Button
                      title="Reconnect"
                      onPress={controller.reconnectSignaling}
                      variant="secondary"
                      compact
                    />
                  ) : null}
                </View>
              )}
            </View>

            {/* Controls */}
            <View style={[styles.controls, { paddingHorizontal: spacing.lg }]}>
              <View style={styles.controlRow}>
                <Button
                  title={controller.running ? 'Stop camera' : 'Start camera'}
                  variant={controller.running ? 'secondary' : 'primary'}
                  onPress={
                    controller.running
                      ? controller.stopCamera
                      : controller.startCamera
                  }
                  style={styles.controlButton}
                />
                <Button
                  title="Pairing QR / code"
                  variant="secondary"
                  onPress={() => router.push('/camera-pair')}
                  style={styles.controlButton}
                  accessibilityLabel="Pairing QR code / Pairing code"
                />
              </View>
              <Text style={[styles.controlHint, { color: colors.textFaint }]}>
                Pairing QR code / Pairing code: opens a QR code and a 6-digit
                code for a viewing phone signed in to the same Google account.
              </Text>
              <Button
                title="Change camera account"
                variant="secondary"
                onPress={explainAccountChange}
              />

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
                contentContainerStyle={[
                  styles.detailsContent,
                  { paddingHorizontal: spacing.lg },
                ]}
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
    flex: 1,
    gap: 5,
  },
  statusRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cameraName: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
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
  previewBadge: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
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
  controlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlButton: {
    flex: 1,
  },
  controlHint: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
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
