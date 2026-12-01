import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../src/components/Button';
import { Field, TextButton } from '../../src/components/Field';
import { Logo } from '../../src/components/Logo';
import { StatusPill } from '../../src/components/StatusPill';
import { Card, ListRow, SectionHeader } from '../../src/components/ui';
import { APP_VERSION } from '../../src/config';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import {
  useAppearance,
  useTheme,
  spacing,
  type AppearancePreference,
} from '../../src/theme';
import { displaySignalingUrl, isValidSignalingUrl } from '../../src/utils/signalingUrl';

/**
 * Settings: connection & camera management (pairing), appearance,
 * privacy, mode switch and about. Detection settings and notifications are
 * not part of this build and are therefore not shown.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const { settings, update, reset } = useSettings();
  const { clearEvents, controller } = useViewer();
  const { cameras: pairedCameras, identity, unregisterDevice } = useDevices();
  const { colors } = useTheme();
  const { preference, setPreference } = useAppearance();

  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [unregistering, setUnregistering] = useState(false);
  const [deviceDeleted, setDeviceDeleted] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const edit = (patch: Partial<typeof draft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
    setSaved(false);
    setError(null);
  };

  const save = (): boolean => {
    const signalingUrl = draft.signalingUrl.trim();
    const token = draft.token.trim();
    if (!isValidSignalingUrl(signalingUrl)) {
      setError('Enter a valid Worker URL (https://… or http://… for LAN dev).');
      return false;
    }
    if (!token) {
      setError('Auth token is required.');
      return false;
    }
    update({ ...draft, signalingUrl, token });
    setSaved(true);
    return true;
  };

  const deleteDeviceRegistration = () => {
    Alert.alert(
      'Delete this device registration?',
      `This removes ${
        identity?.deviceId ?? 'this device'
      } and all of its pairings from the server. Live access is revoked and a new device identity is created. Local settings are kept, but cameras must be paired again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setUnregistering(true);
            setDeviceError(null);
            controller.disconnect();
            unregisterDevice()
              .then(() => {
                setDeviceDeleted(true);
                setSaved(false);
              })
              .catch((caught) => {
                setDeviceError(
                  caught instanceof Error
                    ? caught.message
                    : 'Could not delete this device registration.',
                );
              })
              .finally(() => setUnregistering(false));
          },
        },
      ],
    );
  };

  const appearanceOptions: Array<{ value: AppearancePreference; label: string }> = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView · Viewer
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>Settings</Text>
        </View>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Account */}
        <SectionHeader title="Account" />
        <Card style={styles.noteCard}>
          <Text style={[styles.noteText, { color: colors.textMuted }]}>
            FarView works without an account. Your cameras and credentials are
            tied to this device only.
          </Text>
        </Card>

        {/* Camera management */}
        <SectionHeader
          title="Camera management"
          action={
            <StatusPill
              label={controller.activeCameraId ? 'Connected' : 'Not connected'}
              tone={controller.activeCameraId ? 'ok' : 'neutral'}
              icon={controller.activeCameraId ? 'check' : 'power'}
            />
          }
        />
        <Card style={styles.sectionCard}>
          <ListRow
            icon="camera"
            title="Default camera"
            subtitle={
              pairedCameras.length > 0
                ? `${pairedCameras.length} camera${pairedCameras.length === 1 ? '' : 's'} paired`
                : 'No cameras paired yet'
            }
            onPress={() => router.push('/cameras')}
          />
          <ListRow
            icon="plus"
            title="Pair a new camera"
            subtitle="Pairing code and auth token setup"
            onPress={() => router.push('/pair')}
          />
          <ListRow
            icon="trash"
            title="Delete this device registration"
            subtitle={
              deviceDeleted
                ? 'Deleted — this phone now uses a new identity'
                : `Remove ${
                    identity?.deviceId ?? 'this device'
                  } and all pairings from the server`
            }
            onPress={unregistering ? undefined : deleteDeviceRegistration}
            disabled={unregistering}
            right={
              unregistering ? (
                <StatusPill label="Deleting" tone="warn" icon="refresh" />
              ) : null
            }
          />
          {deviceError ? (
            <Text style={[styles.error, { color: colors.danger }]}>
              {deviceError}
            </Text>
          ) : null}
        </Card>

        {/* Connection */}
        <SectionHeader title="Connection" />
        <Card style={styles.sectionCard}>
          <Field
            label="Worker URL"
            value={draft.signalingUrl}
            onChangeText={(signalingUrl) => edit({ signalingUrl })}
            placeholder="https://farview-signaling.example.workers.dev"
            keyboardType="url"
            error={Boolean(error)}
            hint={
              error ?? 'Cloudflare Worker + Durable Object signaling endpoint.'
            }
          />
          <Field
            label="Auth token"
            value={draft.token}
            onChangeText={(token) => edit({ token })}
            placeholder="shared auth token"
            secureTextEntry={!showToken}
            accessory={
              <TextButton
                title={showToken ? 'Hide' : 'Show'}
                onPress={() => setShowToken((value) => !value)}
              />
            }
            hint="Stored on-device in AsyncStorage."
          />
          {error ? (
            <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>
          ) : null}
          <View style={styles.saveRow}>
            <Button
              title={saved ? 'Saved' : 'Save changes'}
              onPress={save}
              variant={saved ? 'secondary' : 'primary'}
              style={styles.saveButton}
            />
            <TextButton title="Revert" onPress={() => setDraft(settings)} />
          </View>
        </Card>

        {/* Advanced ICE */}
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowAdvanced((value) => !value)}
          style={({ pressed }) => [
            styles.advancedToggle,
            { backgroundColor: colors.panel, borderColor: colors.border },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Text style={[styles.advancedTitle, { color: colors.text }]}>
            ICE / TURN
          </Text>
          <Text style={[styles.advancedValue, { color: colors.textFaint }]}>
            {draft.forceRelay ? 'Relay only' : 'STUN + TURN'} ·{' '}
            {showAdvanced ? 'Hide' : 'Show'}
          </Text>
        </Pressable>
        {showAdvanced ? (
          <Card style={styles.sectionCard}>
            <Field
              label="STUN URLs"
              value={draft.stunUrls}
              onChangeText={(stunUrls) => edit({ stunUrls })}
              placeholder="stun:stun.l.google.com:19302"
              hint="Comma separated. STUN is enough on the same Wi-Fi."
            />
            <Field
              label="TURN URL"
              value={draft.turnUrl}
              onChangeText={(turnUrl) => edit({ turnUrl })}
              placeholder="turn:turn.example.com:3478?transport=udp"
              hint="Required when both phones are behind restrictive NATs."
            />
            <Field
              label="TURN username"
              value={draft.turnUsername}
              onChangeText={(turnUsername) => edit({ turnUsername })}
            />
            <Field
              label="TURN credential"
              value={draft.turnCredential}
              onChangeText={(turnCredential) => edit({ turnCredential })}
              secureTextEntry
            />
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={[styles.switchTitle, { color: colors.text }]}>
                  Force relay
                </Text>
                <Text style={[styles.switchHint, { color: colors.textFaint }]}>
                  Route all media through TURN.
                </Text>
              </View>
              <Switch
                value={draft.forceRelay}
                onValueChange={(forceRelay) => edit({ forceRelay })}
                trackColor={{ false: colors.borderStrong, true: colors.primarySoft }}
                thumbColor={draft.forceRelay ? colors.primary : colors.textFaint}
              />
            </View>
          </Card>
        ) : null}

        {/* Appearance */}
        <SectionHeader title="Appearance" />
        <Card style={styles.sectionCard}>
          <View style={styles.appearanceRow}>
            {appearanceOptions.map((option) => {
              const selected = preference === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setPreference(option.value)}
                  style={({ pressed }) => [
                    styles.appearanceOption,
                    {
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.primarySoft : colors.panelAlt,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text
                    style={[
                      styles.appearanceLabel,
                      { color: selected ? colors.primary : colors.textMuted },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {/* Privacy */}
        <SectionHeader title="Privacy" />
        <Card style={styles.sectionCard}>
          <Text style={[styles.privacyText, { color: colors.textMuted }]}>
            Credentials and events are stored only on this device. Video
            streams peer-to-peer (WebRTC); capture starts only while a viewer
            is connected.
          </Text>
          <ListRow
            icon="info"
            title="Clear local data"
            subtitle="Stored pairing, ICE settings and event history"
            onPress={() => {
              reset();
              clearEvents();
              setSaved(false);
              setError(null);
            }}
          />
        </Card>

        {/* Switch mode */}
        <SectionHeader title="Mode" />
        <Card style={styles.sectionCard}>
          <ListRow
            icon="camera"
            title="Switch to Camera Mode"
            subtitle="Use this phone as a camera"
            onPress={() => router.push('/camera')}
          />
        </Card>

        {/* About */}
        <SectionHeader title="About" />
        <Card style={styles.aboutCard}>
          <Logo size={34} />
          <Text style={[styles.tagline, { color: colors.primary }]}>
            See what matters.
          </Text>
          <Text style={[styles.aboutText, { color: colors.textFaint }]}>
            FarView {APP_VERSION} · Smart Security Camera{'\n'}
            Signaling: {displaySignalingUrl(settings.signalingUrl) || 'not configured'}
          </Text>
        </Card>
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
  content: {
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  noteCard: {
    padding: spacing.md,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 19,
  },
  sectionCard: {
    gap: spacing.md,
  },
  error: {
    fontSize: 12,
  },
  saveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  saveButton: {
    flex: 1,
  },
  advancedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  advancedTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  advancedValue: {
    fontSize: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  switchText: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  switchHint: {
    fontSize: 12,
    lineHeight: 16,
  },
  appearanceRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  appearanceOption: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  appearanceLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  privacyText: {
    fontSize: 13,
    lineHeight: 19,
  },
  aboutCard: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
  },
  tagline: {
    fontSize: 13,
    fontWeight: '700',
  },
  aboutText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
});
