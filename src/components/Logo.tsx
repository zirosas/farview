import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme';

import darkMark from '../../assets/eye.png';
import lightMark from '../../assets/eye-dark.png';

/**
 * FarView logo: the eye mark plus the "farview." wordmark.
 * The mark asset is swapped per colour scheme for contrast.
 */
export function Logo({
  size = 40,
  withWordmark = true,
}: {
  size?: number;
  withWordmark?: boolean;
}) {
  const { dark, colors } = useTheme();
  return (
    <View style={[styles.row, !withWordmark && styles.markOnly]}>
      <Image
        source={dark ? darkMark : lightMark}
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
      {withWordmark ? (
        <Text
          style={[
            styles.wordmark,
            { color: colors.text, fontSize: size * 0.78 },
          ]}
        >
          farview.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  markOnly: {
    gap: 0,
  },
  wordmark: {
    fontWeight: '800',
    letterSpacing: -0.5,
  },
});
