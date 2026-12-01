import React from 'react';
import { StyleSheet, View } from 'react-native';

import { encodeQr } from './qr/encoder';
import { radius, spacing } from '../theme';

/**
 * Renders a QR code matrix as flat Views (dependency-free). Input is capped
 * by the encoder's supported versions (up to 106 bytes at ECC M).
 */
export function QrCode({
  value,
  size = 220,
}: {
  value: string;
  size?: number;
}) {
  const matrix = encodeQr(value);
  const moduleSize = Math.floor(size / matrix.size);
  const dimension = moduleSize * matrix.size;

  const rows: React.ReactNode[] = [];
  for (let y = 0; y < matrix.size; y += 1) {
    const cells: React.ReactNode[] = [];
    for (let x = 0; x < matrix.size; x += 1) {
      const dark = matrix.modules[y * matrix.size + x];
      cells.push(
        <View
          key={`${x}-${y}`}
          style={{
            width: moduleSize,
            height: moduleSize,
            backgroundColor: dark ? '#12151C' : 'transparent',
          }}
        />,
      );
    }
    rows.push(
      <View key={y} style={styles.row}>
        {cells}
      </View>,
    );
  }

  return (
    <View
      style={[
        styles.frame,
        {
          backgroundColor: '#FFFFFF',
          padding: spacing.md,
          borderRadius: radius.lg,
        },
      ]}
    >
      <View style={{ width: dimension, height: dimension }}>
        {rows}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
  },
});
