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

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useTheme, radius, spacing } from '../../src/theme';
import { formatLastSeen } from '../../src/utils/uiState';

/**
 * Camera list — pairing-based only. Entries come from the device pairing
 * registry with a real online flag; each can be removed (revoked) which
 * cuts live access immediately.
 */
export default function CamerasScreen() {
  const router = useRouter();
  const { controller, lastSeenAt } = useViewer();
  const {
    cameras: paired,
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

  const lastSeen = formatLastSeen(lastSeenAt, now);

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView · Viewer
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>Cameras</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add camera"
          onPress={() => router.push('/add-camera')}
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: colors.primarySoft },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Icon name="plus" size={16} color={colors.primary} />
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
          const armed = controller.activeCameraId === camera.cameraId;
          const online = armed ? controller.cameraOnline : camera.online;
          const live = armed && controller.phase === 'live';
          const name = camera.name || camera.cameraId;
          return (
            <View key={camera.pairingId} style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/live',
                    params: { camera: camera.cameraId },
                  } as never)
                }
                style={({ pressed }) => [
                  styles.cameraCard,
                  { backgroundColor: colors.panel, borderColor: colors.border },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <View style={[styles.preview, { backgroundColor: colors.videoBg }]}>
                  {live ? (
                    <Icon name="eye" size={30} color={colors.primary} />
                  ) : (
                    <Icon name="camera" size={30} color={colors.textFaint} />
                  )}
                </View>
                <View style={styles.info}>
                  <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                    {name}
                  </Text>
                  <View style={styles.metaRow}>
                    <StatusPill
                      label={online ? 'Online' : 'Offline'}
                      tone={online ? 'ok' : 'warn'}
                      icon={online ? 'wifi' : 'wifiOff'}
                    />
                    {live ? (
                      <StatusPill label="Live" tone="live" icon="eye" pulse />
                    ) : armed ? (
                      <StatusPill label="Connected" tone="neutral" icon="power" />
                    ) : null}
                  </View>
                  {armed && !online && lastSeen ? (
                    <Text style={[styles.lastSeen, { color: colors.textFaint }]}>
                      {lastSeen}
                    </Text>
                  ) : null}
                </View>
                <Icon name="arrowRight" size={16} color={colors.textFaint} />
              </Pressable>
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
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${name}`}
                  onPress={() => setConfirming(camera.pairingId)}
                  style={({ pressed }) => [
                    styles.removeButton,
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <Icon name="close" size={14} color={colors.textFaint} />
                </Pressable>
              )}
            </View>
          );
        })}

        {paired.length === 0 ? (
          pairedLoading ? (
            <StateBlock icon="camera" title="Finding cameras…" />
          ) : (
            <StateBlock
              icon="camera"
              title="No cameras yet"
              body="Add a camera by scanning its QR code or entering the 6-digit pairing code shown on the camera phone."
              action={
                <Button
                  title="Add camera"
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
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  rowWrap: {
    position: 'relative',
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
    width: 84,
    height: 60,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    gap: 4,
  },
  name: {
    fontSize: 15,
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
  removeButton: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmRow: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    marginTop: spacing.sm,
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
