import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill, type StatusTone } from '../../src/components/StatusPill';
import {
  Card,
  ListRow,
  SectionHeader,
  StateBlock,
} from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer, type SecurityEvent } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import { formatLastSeen } from '../../src/utils/uiState';

/**
 * Home is camera-first: the paired cameras are the main content. There is no
 * global monitoring state — opening a camera goes straight to its live view.
 */
export default function HomeScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const { controller, events, lastSeenAt } = useViewer();
  const { cameras: pairedCameras, devices = [] } = useDevices();
  const { colors } = useTheme();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const recent = events.slice(0, 3);

  const cameraName = (cameraId: string): string => {
    const camera = pairedCameras.find((entry) => entry.cameraId === cameraId);
    return camera?.name || cameraId;
  };

  const switchToCamera = () => {
    controller.disconnect();
    update({ mode: 'camera' });
    router.replace(settings.cameraDeviceId.trim() ? '/camera' : '/camera-pair');
  };

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>FarView</Text>
          <Text style={[styles.title, { color: colors.text }]}>Home</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add Camera"
          onPress={() => router.push('/add-camera')}
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: colors.primarySoft },
            pressed && { opacity: 0.65 },
          ]}
        >
          <Icon name="plus" size={18} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scroll, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        <SectionHeader title="My Cameras" />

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
                  <View
                    style={[
                      styles.preview,
                      { backgroundColor: colors.videoBg },
                    ]}
                  >
                    {active && controller.remoteStream ? (
                      <RTCView
                        streamURL={controller.remoteStream.toURL()}
                        style={StyleSheet.absoluteFill}
                        objectFit="cover"
                        mirror={false}
                        pointerEvents="none"
                      />
                    ) : (
                      <View style={styles.previewPlaceholder}>
                        <Icon name="camera" size={28} color={colors.textMuted} />
                        <Text
                          style={[
                            styles.previewHint,
                            { color: colors.textMuted },
                          ]}
                        >
                          Preview unavailable
                        </Text>
                      </View>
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
                      <View style={styles.cameraMetaRow}>
                        <StatusPill
                          label={status.label}
                          tone={status.tone}
                          icon={status.icon}
                          pulse={status.pulse}
                        />
                        {lastSeen ? (
                          <Text
                            style={[styles.lastSeen, { color: colors.textFaint }]}
                            numberOfLines={1}
                          >
                            {lastSeen}
                          </Text>
                        ) : null}
                      </View>
                    </View>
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

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Use this phone as a camera"
          onPress={switchToCamera}
          style={({ pressed }) => [
            styles.useAsCamera,
            { backgroundColor: colors.panel, borderColor: colors.border },
            pressed && { opacity: 0.78 },
          ]}
        >
          <View style={[styles.useCameraIcon, { backgroundColor: colors.primarySoft }]}>
            <Icon name="camera" size={22} color={colors.primary} />
          </View>
          <View style={styles.useCameraText}>
            <Text style={[styles.useCameraTitle, { color: colors.text }]}>
              Use this phone as a camera
            </Text>
            <Text style={[styles.useCameraBody, { color: colors.textFaint }]}>
              Turn this device into a live camera.
            </Text>
          </View>
          <Icon name="arrowRight" size={16} color={colors.textFaint} />
        </Pressable>

        <SectionHeader
          title="Recent Activity"
          action={
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/events')}
              style={({ pressed }) => [pressed && { opacity: 0.6 }]}
            >
              <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
            </Pressable>
          }
        />

        {recent.length === 0 ? (
          <Card style={styles.emptyActivity}>
            <Icon name="activity" size={16} color={colors.textFaint} />
            <Text style={[styles.emptyActivityText, { color: colors.textFaint }]}>
              No activity yet.
            </Text>
          </Card>
        ) : (
          <View style={styles.activityList}>
            {recent.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                cameraName={cameraName(event.cameraId)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const EVENT_META: Record<
  SecurityEvent['kind'],
  {
    icon: 'check' | 'power' | 'eye' | 'close' | 'alert' | 'wifiOff';
    tone: StatusTone;
    label: string;
  }
> = {
  'camera-online': { icon: 'check', tone: 'ok', label: 'Camera online' },
  'camera-offline': { icon: 'power', tone: 'neutral', label: 'Camera offline' },
  'stream-live': { icon: 'eye', tone: 'live', label: 'Live view started' },
  'stream-stopped': { icon: 'close', tone: 'neutral', label: 'Live view ended' },
  'session-failed': { icon: 'alert', tone: 'bad', label: 'Live view failed' },
  'signaling-error': { icon: 'wifiOff', tone: 'bad', label: 'Connection error' },
};

function EventRow({
  event,
  cameraName,
}: {
  event: SecurityEvent;
  cameraName: string;
}) {
  const meta = EVENT_META[event.kind];
  const time = new Date(event.at);
  const clock = `${String(time.getHours()).padStart(2, '0')}:${String(
    time.getMinutes(),
  ).padStart(2, '0')}`;
  return (
    <ListRow
      icon={meta.icon}
      title={meta.label}
      subtitle={`${clock} · ${cameraName}`}
    />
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
    gap: 1,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  cameraList: {
    gap: spacing.md,
  },
  cameraCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  preview: {
    width: '100%',
    aspectRatio: 16 / 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewPlaceholder: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  previewHint: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  previewBadge: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
  },
  cameraInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  cameraText: {
    flex: 1,
    gap: 6,
  },
  cameraName: {
    fontSize: 16,
    fontWeight: '700',
  },
  cameraMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  lastSeen: {
    fontSize: 11,
  },
  useAsCamera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  useCameraIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  useCameraText: {
    flex: 1,
    gap: 2,
  },
  useCameraTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  useCameraBody: {
    fontSize: 12,
    lineHeight: 17,
  },
  seeAll: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyActivity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  emptyActivityText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  activityList: {
    gap: spacing.sm,
  },
});
