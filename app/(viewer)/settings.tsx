import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { Button } from '../../src/components/Button';
import { Field, TextButton } from '../../src/components/Field';
import { Logo } from '../../src/components/Logo';
import { StatusPill } from '../../src/components/StatusPill';
import { Card, ListRow, SectionHeader } from '../../src/components/ui';
import {
  ACCOUNT_DELETION_URL,
  APP_VERSION,
  IS_PRODUCTION,
  PRIVACY_POLICY_URL,
  SUPPORT_EMAIL,
} from '../../src/config';
import { useDevices } from '../../src/state/devices';
import { useViewer } from '../../src/state/viewer';
import { useSettings } from '../../src/settings';
import {
  useAppearance,
  useTheme,
  spacing,
  type AppearancePreference,
} from '../../src/theme';
import {
  displaySignalingUrl,
  isValidSignalingUrl,
} from '../../src/utils/signalingUrl';

/**
 * Settings: account, devices, connection, appearance, privacy and mode.
 * Detection settings and notifications are not part of this build.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const { settings, update, reset } = useSettings();
  const { user, signOut } = useAuth();
  const { clearEvents, controller } = useViewer();
  const {
    cameras: pairedCameras,
    devices,
    identity,
    unregisterDevice,
  } = useDevices();
  const { colors } = useTheme();
  const { preference, setPreference } = useAppearance();

  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    if (!isValidSignalingUrl(signalingUrl)) {
      setError('Enter a valid Worker URL (https://… or http://… for LAN dev).');
      return false;
    }
    update({ ...draft, signalingUrl });
    setSaved(true);
    return true;
  };

  const deleteDeviceRegistration = () => {
    Alert.alert(
      'Delete this device registration?',
      `This removes ${
        identity?.deviceId ?? 'this device'
      } from your account. Live view on this phone stops until it registers again. Your cameras stay in the account.`,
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

  const confirmSignOut = () => {
    Alert.alert(
      'Sign out?',
      'This phone\'s camera registration is removed from your account and it stops acting as a camera. Cameras on other phones stay paired.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => {
            controller.disconnect();
            void signOut().then(() => router.replace('/'));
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

  const openLink = (url: string) => {
    void Linking.openURL(url).catch(() => {
      Alert.alert('Could not open link', url);
    });
  };

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={[styles.header, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.headerText}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>
            FarView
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
        <Card style={styles.sectionCard}>
          <ListRow
            icon="shield"
            title={user?.email ?? 'Signed in'}
            subtitle="Email and password account"
            onPress={() => router.push('/account' as never)}
          />
          <ListRow
            icon="power"
            title="Sign out"
            subtitle="Stops this phone's camera and removes its registration"
            onPress={confirmSignOut}
          />
        </Card>

        {/* Devices */}
        <SectionHeader
          title="Devices"
          action={
            <StatusPill
              label={
                devices.filter((device) => device.online).length > 0
                  ? `${devices.filter((device) => device.online).length} online`
                  : 'None online'
              }
              tone={
                devices.some((device) => device.online) ? 'ok' : 'neutral'
              }
              icon={devices.some((device) => device.online) ? 'wifi' : 'wifiOff'}
            />
          }
        />
        <Card style={styles.sectionCard}>
          <ListRow
            icon="camera"
            title="All devices"
            subtitle={
              devices.length > 0
                ? `${devices.length} device${devices.length === 1 ? '' : 's'} · ${pairedCameras.length} camera${
                    pairedCameras.length === 1 ? '' : 's'
                  }`
                : 'No devices yet'
            }
            onPress={() => router.push('/devices' as never)}
          />
          <ListRow
            icon="plus"
            title="Pair a new camera"
            subtitle="Scan a QR code or enter a 6-digit code"
            onPress={() => router.push('/add-camera')}
          />
          <ListRow
            icon="trash"
            title="Delete this device registration"
            subtitle={
              deviceDeleted
                ? 'Deleted — this phone will register again on next launch'
                : `Remove ${identity?.deviceId ?? 'this phone'} from your account`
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
        {IS_PRODUCTION ? (
          <>
            <SectionHeader title="Connection" />
            <Card style={styles.sectionCard}>
              <ListRow
                icon="wifi"
                title="FarView service"
                subtitle={displaySignalingUrl(settings.signalingUrl) || 'Not configured'}
              />
              <View style={styles.switchRow}>
                <View style={styles.switchText}>
                  <Text style={[styles.switchTitle, { color: colors.text }]}>
                    Relay media through TURN
                  </Text>
                  <Text style={[styles.switchHint, { color: colors.textFaint }]}>
                    Use when a direct connection is blocked. Uses more data.
                  </Text>
                </View>
                <Switch
                  value={draft.forceRelay}
                  onValueChange={(forceRelay) => {
                    update({ forceRelay });
                  }}
                  trackColor={{
                    false: colors.borderStrong,
                    true: colors.primarySoft,
                  }}
                  thumbColor={
                    draft.forceRelay ? colors.primary : colors.textFaint
                  }
                />
              </View>
              <Text style={[styles.privacyText, { color: colors.textFaint }]}>
                Production builds use the built-in service endpoint. Developer
                connection settings are hidden.
              </Text>
            </Card>
          </>
        ) : (
          <>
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
                  error ??
                  'Cloudflare Worker + Durable Object signaling endpoint.'
                }
              />
              {error ? (
                <Text style={[styles.error, { color: colors.danger }]}>
                  {error}
                </Text>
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

            {/* Advanced ICE (development only) */}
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
                  hint="Development fallback. Production requests short-lived credentials from the Worker."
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
                    trackColor={{
                      false: colors.borderStrong,
                      true: colors.primarySoft,
                    }}
                    thumbColor={
                      draft.forceRelay ? colors.primary : colors.textFaint
                    }
                  />
                </View>
              </Card>
            ) : null}
          </>
        )}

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
            Live video is sent only to the viewer you approved and is not
            recorded by FarView. Account, device, pairing and connection state
            are stored in the cloud. Diagnostics stay on this phone unless you
            share them.
          </Text>
          <ListRow
            icon="shield"
            title="Privacy policy"
            subtitle="What is collected, why and for how long"
            onPress={() => openLink(PRIVACY_POLICY_URL)}
          />
          <ListRow
            icon="person"
            title="Request account deletion"
            subtitle="Delete your account without the app"
            onPress={() => openLink(ACCOUNT_DELETION_URL)}
          />
          <ListRow
            icon="info"
            title="Contact support"
            subtitle={SUPPORT_EMAIL}
            onPress={() => openLink(`mailto:${SUPPORT_EMAIL}`)}
          />
          <ListRow
            icon="trash"
            title="Clear local data"
            subtitle="Stored connection settings and activity history"
            onPress={() => {
              reset();
              clearEvents();
              setSaved(false);
              setError(null);
            }}
          />
        </Card>

        {/* Viewer / Camera mode */}
        <SectionHeader title="Mode" />
        <Card style={styles.sectionCard}>
          <ListRow
            icon="eye"
            title="Choose Viewer / Camera"
            subtitle="Switch between watching cameras and using this phone as a camera"
            onPress={() => router.push('/mode' as never)}
          />
          <ListRow
            icon="camera"
            title="Use this phone as a camera"
            subtitle="Share a live view from this device"
            onPress={() => {
              controller.disconnect();
              update({ mode: 'camera' });
              router.replace(
                (settings.cameraDeviceId.trim() ? '/camera' : '/camera-pair') as never,
              );
            }}
          />
        </Card>

        {/* About */}
        <SectionHeader title="About" />
        <Card style={styles.aboutCard}>
          <Logo size={34} />
          <Text style={[styles.tagline, { color: colors.primary }]}>
            See what matters, wherever you are.
          </Text>
          <Text style={[styles.aboutText, { color: colors.textFaint }]}>
            FarView {APP_VERSION} · Personal Live Camera
          </Text>
          <ListRow
            icon="info"
            title="License & source code"
            subtitle="GNU GPL v3 · Google Sign-In linking exception"
            onPress={() => router.push('/license' as never)}
          />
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
