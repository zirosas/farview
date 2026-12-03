import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useTheme, radius, spacing } from '../../src/theme';
import { cameraStatus, formatLastSeen } from '../../src/utils/uiState';

/**
 * Camera list — pairing-based only. Entries come from the device pairing
 * registry with a real online flag; each can be opened live, configured, or
 * removed (revoked) which cuts live access immediately.
 */
export default function CamerasScreen() {
  const router = useRouter();
  const { controller, lastSeenAt } = useViewer();
  const {
    cameras: paired,
    devices = [],
    loading: pairedLoading,
    refresh: refreshPaired,
    removeCamera,
  } = useDevices();
  const { colors } = useTheme();
  const [now, setNow] = useState(Date.now());
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>FarView</Text>
          <Text style={[styles.title, { color: colors.text }]}>Cameras</Text>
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
        contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pairedLoading}
            onRefresh={refreshPaired}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {paired.map((camera) => {
          const active = controller.activeCameraId === camera.cameraId;
          const record = devices.find(
            (device) =>
              device.cameraId === camera.cameraId && device.mode === 'camera',
          );
          const online = active ? controller.cameraOnline : camera.online;
          const connecting =
            active &&
            !online &&
            (controller.signaling === 'connecting' ||
              controller.signaling === 'authenticating' ||
              controller.signaling === 'reconnecting');
          const status = cameraStatus(online, connecting);
          const live = active && controller.remoteStream !== null;
          const name = camera.name || camera.cameraId;
          const lastSeen = !online
            ? formatLastSeen(
                active ? lastSeenAt : record?.lastSeenAt ?? null,
                now,
              )
            : null;

          return (
            <View key={camera.pairingId} style={styles.rowWrap}>
              <View
                style={[
                  styles.cameraCard,
                  { backgroundColor: colors.panel, borderColor: colors.border },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`View ${name}`}
                  onPress={() =>
                    router.push({
                      pathname: '/live',
                      params: { camera: camera.cameraId },
                    } as never)
                  }
                  style={({ pressed }) => [
                    styles.cameraMain,
                    pressed && { opacity: 0.78 },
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
                      <Icon name="camera" size={26} color={colors.textMuted} />
                    )}
                    {live ? (
                      <View style={styles.liveBadge}>
                        <StatusPill label="Live" tone="live" icon="eye" pulse />
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.info}>
                    <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                      {name}
                    </Text>
                    <View style={styles.metaRow}>
                      <StatusPill
                        label={status.label}
                        tone={status.tone}
                        icon={status.icon}
                        pulse={status.pulse}
                      />
                    </View>
                    {lastSeen ? (
                      <Text style={[styles.lastSeen, { color: colors.textFaint }]}>
                        {lastSeen}
                      </Text>
                    ) : null}
                  </View>
                  <Icon name="arrowRight" size={16} color={colors.textFaint} />
                </Pressable>

                <View style={[styles.cardFooter, { borderColor: colors.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Settings for ${name}`}
                    onPress={() =>
                      router.push({
                        pathname: '/camera-settings',
                        params: { camera: camera.cameraId, name },
                      } as never)
                    }
                    style={({ pressed }) => [
                      styles.footerAction,
                      pressed && { opacity: 0.6 },
                    ]}
                  >
                    <Icon name="gear" size={14} color={colors.textMuted} />
                    <Text style={[styles.footerActionText, { color: colors.textMuted }]}>
                      Settings
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name}`}
                    onPress={() => setConfirming(camera.pairingId)}
                    style={({ pressed }) => [
                      styles.footerAction,
                      pressed && { opacity: 0.6 },
                    ]}
                  >
                    <Icon name="close" size={13} color={colors.textFaint} />
                    <Text style={[styles.footerActionText, { color: colors.textFaint }]}>
                      Remove
                    </Text>
                  </Pressable>
                </View>
              </View>

              {confirming === camera.pairingId ? (
                <View
                  style={[
                    styles.confirmRow,
                    { backgroundColor: colors.dangerSoft },
                  ]}
                >
                  <Text style={[styles.confirmText, { color: colors.danger }]}>
                    Remove “{name}”? Live access is revoked immediately.
                  </Text>
                  <View style={styles.confirmActions}>
                    <Button
                      title="Remove"
                      variant="danger"
                      compact
                      onPress={() => {
                        setConfirming(null);
                        void removeCamera(camera.pairingId);
                      }}
                    />
                    <Button
                      title="Keep"
                      variant="ghost"
                      compact
                      onPress={() => setConfirming(null)}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}

        {paired.length === 0 ? (
          pairedLoading ? (
            <StateBlock icon="camera" title="Looking for cameras…" />
          ) : (
            <StateBlock
              icon="camera"
              title="No cameras yet"
              body="Connect another phone to start watching. Pair it by scanning its QR code or entering the 6-digit code shown on the camera phone."
              action={
                <Button
                  title="Add Camera"
                  onPress={() => router.push('/add-camera')}
                />
              }
            />
          )
        ) : null}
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
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  rowWrap: {
    gap: spacing.sm,
  },
  cameraCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  cameraMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  preview: {
    width: 92,
    height: 66,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  liveBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
  },
  info: {
    flex: 1,
    gap: 5,
  },
  name: {
    fontSize: 16,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  lastSeen: {
    fontSize: 11,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.lg,
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  footerAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  footerActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  confirmRow: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  confirmText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  confirmActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
