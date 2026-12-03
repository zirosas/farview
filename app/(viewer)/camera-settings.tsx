import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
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
import { Card, ListRow, SectionHeader, StateBlock } from '../../src/components/ui';
import { useDevices } from '../../src/state/devices';
import { useSettings } from '../../src/settings';
import { useTheme, radius, spacing } from '../../src/theme';
import { displaySignalingUrl } from '../../src/utils/signalingUrl';
import { cameraStatus, formatLastSeen } from '../../src/utils/uiState';

/**
 * Per-camera settings. General information and connection settings live here;
 * optional monitoring features (motion detection, notifications, recording)
 * will be configured per camera as they become available. Technical details
 * stay inside Diagnostics.
 */
export default function CameraSettingsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ camera?: string; name?: string }>();
  const { cameras, devices = [], renameCamera, removeCamera } = useDevices();
  const { settings } = useSettings();
  const { colors } = useTheme();

  const cameraId = (params.camera ?? '').trim();
  const paramName = typeof params.name === 'string' ? params.name.trim() : '';
  const camera = cameras.find((entry) => entry.cameraId === cameraId);
  const record = devices.find(
    (device) => device.cameraId === cameraId && device.mode === 'camera',
  );

  const [name, setName] = useState(paramName || camera?.name || '');
  const [loadedPairingId, setLoadedPairingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  useEffect(() => {
    if (!camera || camera.pairingId === loadedPairingId) return;
    setName(camera.name || '');
    setLoadedPairingId(camera.pairingId);
  }, [camera, loadedPairingId]);

  const status = cameraStatus(camera?.online ?? record?.online ?? false);
  const lastSeen = formatLastSeen(record?.lastSeenAt ?? null, Date.now());

  const saveName = () => {
    if (!camera) return;
    const next = name.trim();
    if (!next) {
      setSaveError('Enter a camera name.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    renameCamera(camera.pairingId, next)
      .catch((caught) => {
        setSaveError(
          caught instanceof Error ? caught.message : 'Could not save the name.',
        );
      })
      .finally(() => setSaving(false));
  };

  const confirmRemove = () => {
    if (!camera) return;
    const label = camera.name || cameraId;
    Alert.alert(
      `Remove ${label}?`,
      'The camera is removed from your account and live access is revoked immediately.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            void removeCamera(camera.pairingId)
              .then(() => router.back())
              .catch((caught) => {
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
          <Icon name="back" size={18} color={colors.text} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>FarView</Text>
          <Text style={[styles.title, { color: colors.text }]}>Camera settings</Text>
        </View>
        {camera ? <StatusPill label={status.label} tone={status.tone} icon={status.icon} /> : null}
      </View>

      {!camera ? (
        <StateBlock
          icon="camera"
          title="Camera not found"
          body="This camera is no longer paired to your account."
          action={
            <Button
              title="Back to Home"
              onPress={() => router.replace('/home' as never)}
            />
          }
        />
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
          showsVerticalScrollIndicator={false}
        >
          <SectionHeader title="General" />
          <Card style={styles.sectionCard}>
            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
                Camera name
              </Text>
              <TextInput
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  setSaveError(null);
                }}
                placeholder="e.g. Living Room"
                placeholderTextColor={colors.textFaint}
                style={[
                  styles.nameInput,
                  {
                    borderColor: saveError ? colors.danger : colors.borderStrong,
                    backgroundColor: colors.panelAlt,
                    color: colors.text,
                  },
                ]}
                accessibilityLabel="Camera name"
              />
              <Text style={[styles.fieldHint, { color: colors.textFaint }]}>
                Shown on Home and in Activity.
              </Text>
            </View>
            {saveError ? (
              <Text style={[styles.error, { color: colors.danger }]}>{saveError}</Text>
            ) : null}
            <View style={styles.saveRow}>
              <Button
                title={saving ? 'Saving…' : 'Save name'}
                onPress={saveName}
                loading={saving}
                disabled={saving || !name.trim()}
                style={styles.saveButton}
              />
            </View>

            <ListRow
              icon="info"
              title="Camera information"
              subtitle={`${status.label}${lastSeen ? ` · ${lastSeen}` : ''}`}
            />
            <ListRow
              icon="wifi"
              title="Connection settings"
              subtitle="Signaling server and network options"
              onPress={() => router.push('/settings' as never)}
            />
          </Card>

          <SectionHeader title="Monitoring & Alerts" />
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionBody, { color: colors.textMuted }]}>
              Choose which optional features are active for this camera. Live
              view works without any of them.
            </Text>
            <ListRow
              icon="activity"
              title="Motion detection"
              subtitle="Only notify you when something moves."
              right={<StatusPill label="Not available" tone="neutral" />}
              disabled
            />
            <ListRow
              icon="alert"
              title="Notifications"
              subtitle="Alerts for the events you care about."
              right={<StatusPill label="Not available" tone="neutral" />}
              disabled
            />
            <ListRow
              icon="camera"
              title="Recording"
              subtitle="Keep clips on your own devices."
              right={<StatusPill label="Not available" tone="neutral" />}
              disabled
            />
            <Text style={[styles.sectionHint, { color: colors.textFaint }]}>
              These options will appear here as they become available.
            </Text>
          </Card>

          <SectionHeader title="Diagnostics" />
          <Card style={styles.sectionCard}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowDiagnostics((value) => !value)}
              style={({ pressed }) => [
                styles.diagnosticsToggle,
                pressed && { opacity: 0.7 },
              ]}
            >
              <Icon name="info" size={15} color={colors.textMuted} />
              <Text
                style={[styles.diagnosticsTitle, { color: colors.textMuted }]}
              >
                {showDiagnostics ? 'Hide diagnostics' : 'Show diagnostics'}
              </Text>
              <Icon
                name="back"
                size={13}
                color={colors.textFaint}
                style={showDiagnostics ? undefined : styles.chevronCollapsed}
              />
            </Pressable>
            {showDiagnostics ? (
              <View style={styles.diagnosticRows}>
                <DiagnosticRow label="Camera ID" value={camera.cameraId} />
                <DiagnosticRow label="Camera name" value={camera.name || '—'} />
                <DiagnosticRow label="Device ID" value={camera.cameraDeviceId} />
                <DiagnosticRow label="Pairing ID" value={camera.pairingId} />
                <DiagnosticRow label="Connection" value={status.label} />
                <DiagnosticRow
                  label="Signaling server"
                  value={displaySignalingUrl(settings.signalingUrl) || 'not configured'}
                />
                <DiagnosticRow label="Last seen" value={lastSeen ?? '—'} />
              </View>
            ) : null}
          </Card>

          <SectionHeader title="Remove" />
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionBody, { color: colors.textMuted }]}>
              Removing a camera stops live access immediately. The camera phone
              stays signed in and can be paired again later.
            </Text>
            <Button
              title="Remove camera"
              variant="danger"
              onPress={confirmRemove}
            />
          </Card>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function DiagnosticRow({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.diagnosticRow}>
      <Text style={[styles.diagnosticLabel, { color: colors.textMuted }]}>
        {label}
      </Text>
      <Text
        style={[styles.diagnosticValue, { color: colors.text }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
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
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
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
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  sectionCard: {
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  nameInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
  },
  fieldHint: {
    fontSize: 11,
  },
  error: {
    fontSize: 12,
  },
  saveRow: {
    flexDirection: 'row',
  },
  saveButton: {
    flex: 1,
  },
  sectionBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  sectionHint: {
    fontSize: 11,
    lineHeight: 16,
  },
  diagnosticsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  diagnosticsTitle: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  chevronCollapsed: {
    transform: [{ rotate: '180deg' }],
  },
  diagnosticRows: {
    gap: spacing.xs,
  },
  diagnosticRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  diagnosticLabel: {
    fontSize: 11,
  },
  diagnosticValue: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'right',
    flexShrink: 1,
  },
});
