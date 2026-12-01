import { useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { PairingClaimFlow } from '../../src/pairing/claimFlow';
import { useTheme, spacing } from '../../src/theme';

/**
 * Add Camera (Viewer): claim a pairing session by 6-digit code, wait for the
 * camera owner to approve, then name the camera.
 *
 * In-app QR scanning needs a native scanner dependency the project does not
 * include; instead the camera shows a real QR that this phone's stock camera
 * app can read — the resulting `farview://pair?token=…` link opens the
 * app and runs this same claim flow automatically (see app/pair.tsx).
 */
export default function AddCameraScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <Screen
      title="Add camera"
      eyebrow="FarView · Viewer"
      onBack={() => router.back()}
    >
      <Button
        title="Scan QR code"
        onPress={() => router.push('/scan-qr')}
        style={styles.scanButton}
      />
      <View style={styles.orRow}>
        <View style={[styles.orLine, { backgroundColor: colors.border }]} />
        <Text style={[styles.orLabel, { color: colors.textFaint }]}>
          or enter the pairing code
        </Text>
        <View style={[styles.orLine, { backgroundColor: colors.border }]} />
      </View>
      <PairingClaimFlow mode="code" autoFocusCode />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scanButton: {},
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginVertical: spacing.xs,
  },
  orLine: {
    flex: 1,
    height: 1,
  },
  orLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
});
