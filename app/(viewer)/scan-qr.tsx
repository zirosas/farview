import { useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../src/components/Button';
import { Icon } from '../../src/components/Icon';
import { StatusPill } from '../../src/components/StatusPill';
import { PairingClaimFlow } from '../../src/pairing/claimFlow';
import { forcedDarkTheme, radius, spacing } from '../../src/theme';

/**
 * In-app QR scanner for the Viewer: scans the camera device's pairing QR
 * (`farview://pair?token=…`) with expo-camera and hands the token to the
 * shared claim flow. Scanning pauses while the claim runs.
 */

type Stage = 'scanning' | 'claimed' | 'denied' | 'invalid';

export default function ScanQrScreen() {
  const router = useRouter();
  const t = forcedDarkTheme;
  const colors = t.colors;
  const [permission, requestPermission] = useCameraPermissions();
  const [stage, setStage] = useState<Stage>('scanning');
  const [token, setToken] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const handleBarcode = useCallback(
    ({ data }: { data: string }) => {
      if (stage !== 'scanning') return;
      const match = /farview:\/\/pair\?token=([A-Za-z0-9_-]+)/.exec(data ?? '');
      if (!match) {
        setScanError('This QR code is not a FarView pairing code.');
        return;
      }
      setScanError(null);
      setToken(match[1] ?? null);
      setStage('claimed');
    },
    [stage],
  );

  const rescan = useCallback(() => {
    setToken(null);
    setScanError(null);
    setStage('scanning');
  }, []);

  let content: React.ReactNode;

  if (permission === null || !permission.granted) {
    content = (
      <View style={styles.center}>
        <View style={[styles.stateIcon, { backgroundColor: colors.panel }]}>
          <Icon name="camera" size={26} color={colors.textFaint} />
        </View>
        <Text style={[styles.stateTitle, { color: colors.text }]}>
          Camera permission needed
        </Text>
        <Text style={[styles.stateBody, { color: colors.textFaint }]}>
          FarView uses the camera only to scan pairing QR codes on this screen.
        </Text>
        <Button
          title="Grant camera permission"
          onPress={() => void requestPermission()}
        />
        <Button
          title="Enter code instead"
          variant="secondary"
          onPress={() => router.replace('/add-camera')}
        />
      </View>
    );
  } else if (stage === 'claimed' && token) {
    content = (
      <View style={styles.claimWrap}>
        <PairingClaimFlow mode="token" token={token} />
        {scanError ? (
          <Text style={[styles.claimError, { color: colors.danger }]}>
            {scanError}
          </Text>
        ) : null}
      </View>
    );
  } else {
    content = (
      <>
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleBarcode}
        />
        {/* Viewfinder hint */}
        <View style={styles.overlay} pointerEvents="none">
          <View style={[styles.frame, { borderColor: colors.primary }]} />
          <Text style={[styles.hint, { color: colors.text }]}>
            Point at the QR code shown on the camera phone
          </Text>
        </View>
        {scanError ? (
          <View style={[styles.errorCard, { backgroundColor: colors.dangerSoft }]}>
            <Icon name="alert" size={15} color={colors.danger} />
            <Text style={[styles.errorText, { color: colors.danger }]}>
              {scanError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={rescan}
              style={({ pressed }) => [pressed && { opacity: 0.6 }]}
            >
              <Text style={[styles.errorAction, { color: colors.danger }]}>
                Scan again
              </Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.footer}>
          <Button
            title="Enter code instead"
            variant="secondary"
            onPress={() => router.replace('/add-camera')}
          />
        </View>
      </>
    );
  }

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.bg }]}
      edges={['top', 'left', 'right']}
    >
      <View style={styles.header}>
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
        <Text style={[styles.title, { color: colors.text }]}>Scan QR code</Text>
        {stage === 'claimed' ? (
          <StatusPill label="Paired" tone="ok" icon="check" />
        ) : null}
      </View>
      <View style={styles.body}>{content}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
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
  title: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    flex: 1,
  },
  body: {
    flex: 1,
    overflow: 'hidden',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  stateIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  stateBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 11, 17, 0.55)',
  },
  frame: {
    width: 240,
    height: 240,
    borderWidth: 2,
    borderRadius: 24,
  },
  hint: {
    marginTop: spacing.lg,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    margin: spacing.lg,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  errorAction: {
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.lg,
  },
  claimWrap: {
    flex: 1,
    gap: spacing.md,
    padding: spacing.lg,
  },
  claimError: {
    fontSize: 12,
    textAlign: 'center',
  },
});
