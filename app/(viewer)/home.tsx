import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import { useAuth } from '../../src/auth/AuthProvider';
import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill, type StatusTone } from '../../src/components/StatusPill';
import { Card, ListRow, SectionHeader, StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer, type SecurityEvent } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import { formatLastSeen, sessionState, signalingState } from '../../src/utils/uiState';

/**
 * Viewer dashboard: monitoring status, paired cameras and recent activity.
 */
export default function HomeScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const { session: authSession } = useAuth();
  const { controller, events, lastSeenAt } = useViewer();
  const { cameras: pairedCameras } = useDevices();
  const { colors } = useTheme();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const armed = controller.activeCameraId !== null;
  const signaling = signalingState(controller.signaling);
  const session = sessionState(controller.phase);

  const monitoringActive = controller.phase === 'live' && controller.cameraOnline;
  const monitorTone: StatusTone = monitoringActive
    ? 'ok'
    : armed
      ? 'warn'
      : 'neutral';
  const monitorLabel = monitoringActive
    ? 'Monitoring active'
    : armed
      ? 'Waiting for camera'
      : 'Disarmed';
  const monitorIcon = monitoringActive ? 'shield' : armed ? 'refresh' : 'power';

  const lastSeen = formatLastSeen(lastSeenAt, now);
  const recent = events.slice(0, 3);

  const pairedTarget = pairedCameras[0]?.cameraId ?? null;
  const canArm = Boolean(
    settings.signalingUrl.trim() &&
      authSession &&
      pairedTarget?.trim(),
  );

  const arm = () => {
    if (!canArm || !pairedTarget) {
      router.push('/add-camera');
      return;
    }
    controller.connect(pairedTarget);
  };

  const disarm = () => {
    controller.disconnect();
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
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView · Viewer
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>Home</Text>
        </View>
        <StatusPill
          label={signaling.label}
          tone={signaling.tone}
          icon={signaling.icon}
        />
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scroll, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Monitoring status */}
        <Card style={styles.monitorCard}>
          <View style={styles.monitorTop}>
            <View
              style={[
                styles.monitorIconWrap,
                {
                  backgroundColor:
                    monitorTone === 'ok'
                      ? colors.okSoft
                      : monitorTone === 'warn'
                        ? colors.warnSoft
                        : colors.panelAlt,
                },
              ]}
            >
              <Icon
                name={monitorIcon}
                size={26}
                color={
                  monitorTone === 'ok'
                    ? colors.ok
                    : monitorTone === 'warn'
                      ? colors.warn
                      : colors.primary
                }
              />
            </View>
            <View style={styles.monitorText}>
              <Text style={[styles.monitorLabel, { color: colors.textMuted }]}>
                Monitoring
              </Text>
              <Text
                style={[
                  styles.monitorValue,
                  { color: monitoringActive ? colors.ok : colors.text },
                ]}
              >
                {monitorLabel}
              </Text>
              {armed && !monitoringActive ? (
                <Text style={[styles.monitorHint, { color: colors.textFaint }]}>
                  {session.label} · {signaling.label}
                </Text>
              ) : null}
              {!armed && lastSeen ? (
                <Text style={[styles.monitorHint, { color: colors.textFaint }]}>
                  {lastSeen}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.monitorActions}>
            {armed ? (
              <Button
                title="Disarm"
                variant="secondary"
                onPress={disarm}
                style={styles.monitorButton}
              />
            ) : (
              <Button
                title="Arm"
                onPress={arm}
                disabled={!canArm}
                style={styles.monitorButton}
              />
            )}
            <Button
              title="Camera Mode"
              variant="secondary"
              onPress={switchToCamera}
              style={styles.monitorButton}
            />
          </View>
        </Card>

        {/* Paired cameras */}
        <SectionHeader
          title="Cameras"
          action={
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/add-camera')}
              style={({ pressed }) => [styles.addCamera, pressed && { opacity: 0.6 }]}
            >
              <Icon name="plus" size={14} color={colors.primary} />
              <Text style={[styles.addCameraText, { color: colors.primary }]}>
                Add
              </Text>
            </Pressable>
          }
        />
        {pairedCameras.length > 0 ? pairedCameras.map((camera) => {
          const active = controller.activeCameraId === camera.cameraId;
          const online = active ? controller.cameraOnline : camera.online;
          const live = active && monitoringActive && controller.remoteStream !== null;
          return (
            <Pressable
              key={camera.pairingId}
              accessibilityRole="button"
              accessibilityLabel={`View ${camera.name || camera.cameraId}`}
              onPress={() => router.push({
                pathname: '/live',
                params: { camera: camera.cameraId },
              } as never)}
              style={({ pressed }) => [
                styles.cameraCard,
                { backgroundColor: colors.panel, borderColor: colors.border },
                pressed && { opacity: 0.78 },
              ]}
            >
              <View style={[styles.cameraPreview, { backgroundColor: colors.videoBg }]}>
                {live && controller.remoteStream ? (
                  <RTCView
                    streamURL={controller.remoteStream.toURL()}
                    style={StyleSheet.absoluteFill}
                    objectFit="cover"
                    mirror={false}
                    pointerEvents="none"
                  />
                ) : (
                  <Icon name="camera" size={30} color={colors.textFaint} />
                )}
              </View>
              <View style={styles.cameraInfo}>
                <Text style={[styles.cameraName, { color: colors.text }]} numberOfLines={1}>
                  {camera.name || camera.cameraId}
                </Text>
                <View style={styles.cameraMetaRow}>
                  <StatusPill
                    label={online ? 'Online' : 'Offline'}
                    tone={online ? 'ok' : 'neutral'}
                    icon={online ? 'wifi' : 'wifiOff'}
                  />
                  {live ? (
                    <StatusPill label="Live" tone="live" icon="eye" pulse />
                  ) : active ? (
                    <StatusPill label={session.label} tone={session.tone} icon={session.icon} />
                  ) : null}
                </View>
                {active && !online && lastSeen ? (
                  <Text style={[styles.cameraLastSeen, { color: colors.textFaint }]}>
                    {lastSeen}
                  </Text>
                ) : null}
              </View>
              <Icon name="arrowRight" size={16} color={colors.textFaint} />
            </Pressable>
          );
        }) : (
          <StateBlock
            icon="camera"
            title="No cameras yet"
            body="Add a camera to start monitoring."
            action={
              <Button
                title="Add camera"
                onPress={() => router.push('/add-camera')}
                compact
                variant="secondary"
              />
            }
          />
        )}

        {/* Recent events */}
        <SectionHeader
          title="Recent activity"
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
          <Card style={styles.emptyEvents}>
            <Icon name="clock" size={18} color={colors.textFaint} />
            <Text style={[styles.emptyEventsText, { color: colors.textFaint }]}>
              No events yet. Activity appears when a camera connects.
            </Text>
          </Card>
        ) : (
          <View style={styles.eventList}>
            {recent.map((event) => (
              <EventRow key={event.id} event={event} />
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
  'camera-offline': { icon: 'power', tone: 'warn', label: 'Camera offline' },
  'stream-live': { icon: 'eye', tone: 'live', label: 'Stream started' },
  'stream-stopped': { icon: 'close', tone: 'neutral', label: 'Stream ended' },
  'session-failed': { icon: 'alert', tone: 'bad', label: 'Stream failed' },
  'signaling-error': { icon: 'wifiOff', tone: 'bad', label: 'Signaling error' },
};

export function EventRow({ event }: { event: SecurityEvent }) {
  const { colors } = useTheme();
  const meta = EVENT_META[event.kind];
  const time = new Date(event.at);
  const clock = `${String(time.getHours()).padStart(2, '0')}:${String(
    time.getMinutes(),
  ).padStart(2, '0')}`;
  return (
    <ListRow
      icon={meta.icon}
      title={meta.label}
      subtitle={`${clock} · ${event.cameraId}`}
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
  scroll: {
    flex: 1,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  monitorCard: {
    gap: spacing.md,
  },
  monitorTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  monitorIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monitorText: {
    flex: 1,
    gap: 2,
  },
  monitorLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  monitorValue: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  monitorHint: {
    fontSize: 12,
  },
  monitorActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  monitorButton: {
    flex: 1,
  },
  addCamera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  addCameraText: {
    fontSize: 13,
    fontWeight: '700',
  },
  cameraCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  cameraPreview: {
    width: 76,
    height: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cameraInfo: {
    flex: 1,
    gap: 4,
  },
  cameraName: {
    fontSize: 15,
    fontWeight: '700',
  },
  cameraMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  cameraLastSeen: {
    fontSize: 11,
  },
  seeAll: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyEvents: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  emptyEventsText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  eventList: {
    gap: spacing.sm,
  },
});
