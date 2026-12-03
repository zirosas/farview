import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { Card, ListRow, SectionHeader } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useTheme, radius, spacing } from '../../src/theme';
import { formatLastSeen } from '../../src/utils/uiState';

/**
 * Devices: every phone registered to this account's home. Cameras can be
 * renamed or removed (which revokes live access immediately); viewer phones
 * show last-seen status.
 */
export default function DevicesScreen() {
  const router = useRouter();
  const {
    devices,
    identity,
    loading,
    refresh,
    renameCamera,
    removeCamera,
  } = useDevices();
  const { colors } = useTheme();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const cameras = devices.filter((device) => device.mode === 'camera');
  const viewers = devices.filter((device) => device.mode === 'viewer');

  const confirmRemove = (id: string, name: string) => {
    Alert.alert(
      `Remove ${name}?`,
      'The camera is removed from your account and live access is revoked immediately. The camera phone stays signed in as a camera.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void removeCamera(id).catch((caught) => {
              Alert.alert(
                'Could not remove camera',
                caught instanceof Error ? caught.message : 'Try again.',
              );
            });
          },
        },
      ],
    );
  };

  const submitRename = (id: string) => {
    const name = renameDraft.trim();
    if (!name) {
      setRenaming(null);
      return;
    }
    void renameCamera(id, name)
      .then(() => setRenaming(null))
      .catch((caught) => {
        Alert.alert(
          'Could not rename camera',
          caught instanceof Error ? caught.message : 'Try again.',
        );
      });
  };

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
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
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>Devices</Text>
        </View>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <SectionHeader title={`Cameras · ${cameras.length}`} />
        {cameras.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Icon name="camera" size={18} color={colors.textFaint} />
            <Text style={[styles.emptyText, { color: colors.textFaint }]}>
              No cameras yet. Pair a camera phone to start watching.
            </Text>
          </Card>
        ) : (
          <View style={styles.list}>
            {cameras.map((camera) => {
              const name = camera.name || camera.cameraId || 'Camera';
              return (
                <Card key={camera.id} style={styles.deviceCard}>
                  <View style={styles.deviceTop}>
                    <View style={[styles.tile, { backgroundColor: colors.primarySoft }]}>
                      <Icon name="camera" size={20} color={colors.primary} />
                    </View>
                    <View style={styles.deviceInfo}>
                      <Text style={[styles.deviceName, { color: colors.text }]}>
                        {name}
                      </Text>
                      <View style={styles.metaRow}>
                        <StatusPill
                          label={camera.online ? 'Online' : 'Offline'}
                          tone={camera.online ? 'ok' : 'neutral'}
                          icon={camera.online ? 'wifi' : 'wifiOff'}
                        />
                        <Text style={[styles.meta, { color: colors.textFaint }]}>
                          {camera.online ? 'Ready for live view' : 'Not reachable'}
                        </Text>
                      </View>
                      {!camera.online && camera.lastSeenAt ? (
                        <Text style={[styles.meta, { color: colors.textFaint }]}>
                          {formatLastSeen(camera.lastSeenAt, Date.now())}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  {renaming === camera.id ? (
                    <View style={styles.renameRow}>
                      <TextInput
                        value={renameDraft}
                        onChangeText={setRenameDraft}
                        placeholder="Camera name"
                        placeholderTextColor={colors.textFaint}
                        autoFocus
                        style={[
                          styles.renameInput,
                          {
                            borderColor: colors.border,
                            backgroundColor: colors.panelAlt,
                            color: colors.text,
                          },
                        ]}
                      />
                      <Button
                        title="Save"
                        compact
                        onPress={() => submitRename(camera.id)}
                      />
                      <Button
                        title="Cancel"
                        compact
                        variant="ghost"
                        onPress={() => setRenaming(null)}
                      />
                    </View>
                  ) : (
                    <View style={styles.actions}>
                      <Button
                        title="Rename"
                        compact
                        variant="secondary"
                        onPress={() => {
                          setRenameDraft(name);
                          setRenaming(camera.id);
                        }}
                      />
                      <Button
                        title="Remove"
                        compact
                        variant="danger"
                        onPress={() => confirmRemove(camera.id, name)}
                      />
                    </View>
                  )}
                </Card>
              );
            })}
          </View>
        )}

        <SectionHeader title={`Phones · ${viewers.length}`} />
        <Card style={styles.sectionCard}>
          {viewers.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.textFaint }]}>
              No viewer phones registered yet.
            </Text>
          ) : (
            viewers.map((viewer) => {
              const self = viewer.clientId === identity?.deviceId;
              return (
                <ListRow
                  key={viewer.id}
                  icon="eye"
                  title={viewer.name || 'Viewer phone'}
                  subtitle={`${self ? 'This phone · ' : ''}${
                    viewer.online ? 'Active now' : 'Last seen recently'
                  }`}
                  right={
                    <StatusPill
                      label={viewer.online ? 'Online' : 'Offline'}
                      tone={viewer.online ? 'ok' : 'neutral'}
                      icon={viewer.online ? 'wifi' : 'wifiOff'}
                    />
                  }
                />
              );
            })
          )}
        </Card>

        <Button
          title="Pair a camera"
          onPress={() => router.push('/add-camera')}
        />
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
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  list: {
    gap: spacing.sm,
  },
  sectionCard: {
    gap: spacing.xs,
  },
  deviceCard: {
    gap: spacing.md,
  },
  deviceTop: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceInfo: {
    flex: 1,
    gap: 3,
  },
  deviceName: {
    fontSize: 15,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  meta: {
    fontSize: 11,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  renameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  renameInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
  },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
  },
  emptyText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
});
