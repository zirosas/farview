import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { Button } from '../src/components/Button';
import { Field, TextButton } from '../src/components/Field';
import { Screen } from '../src/components/Screen';
import { StatusPill } from '../src/components/StatusPill';
import { APP_VERSION, VIDEO } from '../src/config';
import { useSettings } from '../src/settings';
import { colors, radius, spacing } from '../src/theme';
import { isValidSignalingUrl } from '../src/utils/signalingUrl';

export default function HomeScreen() {
  const router = useRouter();
  const { settings, update } = useSettings();
  const [draft, setDraft] = useState(settings);
  const [showToken, setShowToken] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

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
    const cameraId = draft.cameraId.trim();
    const token = draft.token.trim();

    if (!isValidSignalingUrl(signalingUrl)) {
      setError('Enter a valid signaling URL (https://… or http://… for LAN dev).');
      return false;
    }
    if (!cameraId) {
      setError('Camera ID is required.');
      return false;
    }
    if (!token) {
      setError('Auth token is required.');
      return false;
    }

    update({
      ...draft,
      signalingUrl,
      cameraId,
      token,
    });
    setSaved(true);
    setError(null);
    return true;
  };

  const openMode = (path: '/camera' | '/viewer') => {
    if (!save()) return;
    router.push(path);
  };

  return (
    <Screen
      title="FarView"
      eyebrow="Remote camera"
      right={<StatusPill label="Live video" tone="neutral" />}
    >
      <View style={styles.hero}>
        <Text style={styles.heroTitle}>Two phones.{'\n'}One live view.</Text>
        <Text style={styles.heroBody}>
          On-demand WebRTC streaming from a camera phone at home to a viewer
          phone on mobile data. Capture stays off until a viewer connects.
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Signaling</Text>
          <Text style={styles.cardMeta}>Cloudflare Worker + Durable Object</Text>
        </View>

        <Field
          label="Worker URL"
          value={draft.signalingUrl}
          onChangeText={(signalingUrl) => edit({ signalingUrl })}
          placeholder="https://farview-signaling.example.workers.dev"
          keyboardType="url"
          hint="Use http://<LAN-IP>:8787 when running `wrangler dev`."
        />
        <Field
          label="Camera ID"
          value={draft.cameraId}
          onChangeText={(cameraId) => edit({ cameraId })}
          placeholder="camera-01"
          hint="Must be allowed by CAMERA_ID or CAMERA_IDS on the Worker. One camera per ID."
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
          hint="Stored on-device in AsyncStorage. Build-time defaults are embedded in the APK."
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.saveRow}>
          <Button
            title={saved ? 'Saved' : 'Save settings'}
            onPress={save}
            variant={saved ? 'secondary' : 'primary'}
            style={styles.saveButton}
          />
          <TextButton title="Revert" onPress={() => setDraft(settings)} />
        </View>
      </View>

      <View style={styles.modeRow}>
        <ModeCard
          glyph="◉"
          title="Camera"
          body="Standby until a viewer requests the stream. Rear camera, landscape."
          onPress={() => openMode('/camera')}
          tone="accent"
        />
        <ModeCard
          glyph="▣"
          title="Viewer"
          body="Enter the camera ID, connect, and watch the live feed."
          onPress={() => openMode('/viewer')}
          tone="neutral"
        />
      </View>

      <Pressable
        onPress={() => setShowAdvanced((value) => !value)}
        style={({ pressed }) => [styles.advancedToggle, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.advancedTitle}>ICE / TURN</Text>
        <Text style={styles.advancedValue}>
          {draft.forceRelay ? 'Relay only' : 'STUN + TURN'} ·{' '}
          {showAdvanced ? 'Hide' : 'Show'}
        </Text>
      </Pressable>

      {showAdvanced ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>ICE servers</Text>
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
              <Text style={styles.switchTitle}>Force relay</Text>
              <Text style={styles.switchHint}>
                Route all media through TURN. Useful to verify the relay path.
              </Text>
            </View>
            <Switch
              value={draft.forceRelay}
              onValueChange={(forceRelay) => edit({ forceRelay })}
              trackColor={{ false: colors.borderStrong, true: colors.accentSoft }}
              thumbColor={draft.forceRelay ? colors.accent : colors.textMuted}
            />
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Video profile</Text>
        <ProfileRow label="Resolution" value={`${VIDEO.width}×${VIDEO.height}`} />
        <ProfileRow label="Frame rate" value={`${VIDEO.frameRate} fps`} />
        <ProfileRow
          label="Max bitrate"
          value={`${Math.round(VIDEO.maxBitrate / 1000)} kbps`}
        />
        <ProfileRow label="Audio" value="Off" />
        <ProfileRow label="Camera" value="Rear" />
        <ProfileRow label="Orientation" value="Landscape" />
      </View>

      <Text style={styles.footer}>
        FarView {APP_VERSION} · Shared-token access. Keep credentials private.
        See README.md for setup and testing.
      </Text>
    </Screen>
  );
}

function ModeCard({
  glyph,
  title,
  body,
  onPress,
  tone,
}: {
  glyph: string;
  title: string;
  body: string;
  onPress: () => void;
  tone: 'accent' | 'neutral';
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.modeCard,
        tone === 'accent' && styles.modeCardAccent,
        pressed && styles.modeCardPressed,
      ]}
    >
      <Text
        style={[
          styles.modeGlyph,
          tone === 'accent' ? styles.modeGlyphAccent : styles.modeGlyphNeutral,
        ]}
      >
        {glyph}
      </Text>
      <Text style={styles.modeTitle}>{title}</Text>
      <Text style={styles.modeBody}>{body}</Text>
      <Text style={styles.modeArrow}>Open →</Text>
    </Pressable>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.profileRow}>
      <Text style={styles.profileLabel}>{label}</Text>
      <Text style={styles.profileValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  heroTitle: {
    color: colors.text,
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  heroBody: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
  },
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardHeader: {
    gap: 2,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  cardMeta: {
    color: colors.textFaint,
    fontSize: 11,
  },
  error: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  saveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  saveButton: {
    flex: 1,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  modeCard: {
    flex: 1,
    minHeight: 170,
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modeCardAccent: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  modeCardPressed: {
    opacity: 0.75,
  },
  modeGlyph: {
    fontSize: 26,
  },
  modeGlyphAccent: {
    color: colors.accent,
  },
  modeGlyphNeutral: {
    color: colors.textMuted,
  },
  modeTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
  },
  modeBody: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  modeArrow: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '800',
  },
  advancedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.panelAlt,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  advancedTitle: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  advancedValue: {
    color: colors.textMuted,
    fontSize: 11,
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
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  switchHint: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 15,
  },
  profileRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  profileLabel: {
    color: colors.textMuted,
    fontSize: 12,
  },
  profileValue: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  footer: {
    color: colors.textFaint,
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
});
