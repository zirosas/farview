import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import favicon from '../../assets/favicon.png';
import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { IconTile, SectionHeader, StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import { formatLastSeen } from '../../src/utils/uiState';

/**
 * Camera-first dashboard. The paired cameras are the main content; the
 * monitoring card, mode switch and camera list are all on one screen.
 */
export default function HomeScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const { controller, lastSeenAt } = useViewer();
  const {
    cameras: pairedCameras,
    devices = [],
    refresh: refreshDevices,
  } = useDevices();
  const { colors } = useTheme();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const mode = settings.mode || 'viewer';
  const onlineCount = pairedCameras.reduce((count, camera) => {
    const active = controller.activeCameraId === camera.cameraId;
    const record = devices.find(
      (device) =>
        device.cameraId === camera.cameraId && device.mode === 'camera',
    );
    const online = active
      ? controller.cameraOnline
      : camera.online ?? record?.online ?? false;
    return count + (online ? 1 : 0);
  }, 0);
  const allConnected =
    pairedCameras.length > 0 && onlineCount === pairedCameras.length;
  const updated = new Date(now).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const switchToCamera = () => {
    controller.disconnect();
    update({ mode: 'camera' });
    router.replace(settings.cameraDeviceId.trim() ? '/camera' : '/camera-pair');
  };

  const switchToViewer = () => {
    if (mode === 'viewer') return;
    update({ mode: 'viewer' });
    router.replace('/home');
  };

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Image source={favicon} style={styles.logo} resizeMode="contain" />
          <Text style={[styles.title, { color: colors.text }]}>Home</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account"
          onPress={() => router.push('/account' as never)}
          style={({ pressed }) => [
            styles.headerAction,
            { backgroundColor: colors.panelAlt },
            pressed && { opacity: 0.65 },
          ]}
        >
          <Icon name="person" size={20} color={colors.textMuted} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scroll, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.summaryCard,
            { backgroundColor: colors.panel, borderColor: colors.border },
          ]}
        >
          <View style={styles.summaryRow}>
            <IconTile name="eye" tone="primary" size={44} />
            <View style={styles.summaryText}>
              <View style={styles.summaryTop}>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: allConnected ? colors.ok : colors.warn,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.summaryEyebrow,
                    { color: allConnected ? colors.ok : colors.warn },
                  ]}
                >
                  Monitoring active
                </Text>
              </View>
              <Text style={[styles.summaryTitle, { color: colors.text }]}>
                {onlineCount} Cameras Online
              </Text>
              <Text style={[styles.summaryBody, { color: colors.textMuted }]} numberOfLines={1}>
                {allConnected
                  ? `All feeds connected · Updated ${updated}`
                  : `${onlineCount} of ${pairedCameras.length} online · Updated ${updated}`}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh cameras"
              onPress={refreshDevices}
              style={({ pressed }) => [
                styles.summaryAction,
                { backgroundColor: colors.panelAlt, borderColor: colors.border },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Icon name="refresh" size={18} color={colors.primary} />
            </Pressable>
          </View>
        </View>

        <View
          style={[
            styles.segmented,
            { backgroundColor: colors.panelAlt, borderColor: colors.border },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: mode === 'viewer' }}
            onPress={switchToViewer}
            style={({ pressed }) => [
              styles.segment,
              mode === 'viewer' && {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
              },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: mode === 'viewer' ? colors.onPrimary : colors.textMuted },
              ]}
            >
              Viewer
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Use this phone as a camera"
            accessibilityState={{ selected: mode === 'camera' }}
            onPress={switchToCamera}
            style={({ pressed }) => [
              styles.segment,
              mode === 'camera' && {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
              },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: mode === 'camera' ? colors.onPrimary : colors.textMuted },
              ]}
            >
              Camera
            </Text>
          </Pressable>
        </View>

        <SectionHeader
          title="Live Cameras"
          action={
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/cameras')}
              style={({ pressed }) => [styles.sectionAction, pressed && { opacity: 0.6 }]}
            >
              <Text style={[styles.sectionActionText, { color: colors.primary }]}>
                All Cameras
              </Text>
              <Icon name="arrowRight" size={14} color={colors.primary} />
            </Pressable>
          }
        />

        {pairedCameras.length > 0 ? (
          <View style={styles.cameraList}>
            {pairedCameras.map((camera) => {
              const active = controller.activeCameraId === camera.cameraId;
              const record = devices.find(
                (device) =>
                  device.cameraId === camera.cameraId && device.mode === 'camera',
              );
              const online = active
                ? controller.cameraOnline
                : camera.online ?? record?.online ?? false;
              const connecting =
                active &&
                !online &&
                (controller.signaling === 'connecting' ||
                  controller.signaling === 'authenticating' ||
                  controller.signaling === 'reconnecting');
              const status = online
                ? {
                    label: 'Online',
                    tone: 'ok' as const,
                    icon: 'wifi' as const,
                    pulse: false,
                  }
                : connecting
                  ? {
                      label: 'Connecting',
                      tone: 'warn' as const,
                      icon: 'refresh' as const,
                      pulse: true,
                    }
                  : {
                      label: 'Offline',
                      tone: 'neutral' as const,
                      icon: 'wifiOff' as const,
                      pulse: false,
                    };
              const live = active && controller.remoteStream !== null;
              const cameraLastSeen = active
                ? lastSeenAt
                : record?.lastSeenAt ?? null;
              const lastSeen = !online
                ? formatLastSeen(cameraLastSeen, now)
                : null;

              return (
                <Pressable
                  key={camera.pairingId}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${camera.name || camera.cameraId}`}
                  onPress={() =>
                    router.push({
                      pathname: '/live',
                      params: { camera: camera.cameraId },
                    } as never)
                  }
                  style={({ pressed }) => [
                    styles.cameraCard,
                    { backgroundColor: colors.panel, borderColor: colors.border },
                    pressed && { opacity: 0.82 },
                  ]}
                >
                  <View style={[styles.preview, { backgroundColor: colors.videoBg }]}>
                    {active && controller.remoteStream ? (
                      <RTCView
                        streamURL={controller.remoteStream.toURL()}
                        style={StyleSheet.absoluteFill}
                        objectFit="cover"
                        mirror={false}
                        pointerEvents="none"
                      />
                    ) : (
                      <Image source={favicon} style={styles.previewPlaceholder} resizeMode="cover" />
                    )}
                    {live ? (
                      <View style={styles.previewBadge}>
                        <StatusPill label="Live" tone="live" icon="eye" pulse />
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.cameraInfo}>
                    <View style={styles.cameraText}>
                      <Text
                        style={[styles.cameraName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {camera.name || camera.cameraId}
                      </Text>
                      <Text
                        style={[styles.cameraSubtitle, { color: colors.textFaint }]}
                        numberOfLines={1}
                      >
                        {camera.cameraId}
                        {lastSeen ? ` · ${lastSeen}` : ''}
                      </Text>
                    </View>
                    <StatusPill
                      label={status.label}
                      tone={status.tone}
                      icon={status.icon}
                      pulse={status.pulse}
                    />
                    <Icon name="arrowRight" size={16} color={colors.textFaint} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <StateBlock
            icon="camera"
            title="No cameras yet"
            body="Connect another phone to start watching."
            action={
              <Button
                title="Add Camera"
                onPress={() => router.push('/add-camera')}
              />
            }
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.lg + spacing.xs,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  headerText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logo: {
    width: 28,
    height: 28,
    borderRadius: 9,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  headerAction: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  summaryCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  summaryText: {
    flex: 1,
    gap: 3,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  summaryEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  summaryTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  summaryBody: {
    fontSize: 12,
    lineHeight: 17,
  },
  summaryAction: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sectionActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  cameraList: {
    gap: spacing.md,
  },
  cameraCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  preview: {
    width: 76,
    height: 56,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  previewPlaceholder: {
    width: '100%',
    height: '100%',
  },
  previewBadge: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.xs,
  },
  cameraInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  cameraText: {
    flex: 1,
    gap: 2,
  },
  cameraName: {
    fontSize: 16,
    fontWeight: '700',
  },
  cameraSubtitle: {
    fontSize: 11,
    lineHeight: 15,
  },
});
