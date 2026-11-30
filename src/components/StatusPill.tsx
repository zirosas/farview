import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from '../theme';

export type StatusTone = 'ok' | 'warn' | 'bad' | 'neutral' | 'live';

const toneColors: Record<StatusTone, { dot: string; bg: string; text: string }> = {
  ok: { dot: colors.ok, bg: colors.okSoft, text: colors.ok },
  warn: { dot: colors.warn, bg: colors.warnSoft, text: colors.warn },
  bad: { dot: colors.danger, bg: colors.dangerSoft, text: colors.danger },
  neutral: { dot: colors.textFaint, bg: colors.panel, text: colors.textMuted },
  live: { dot: colors.live, bg: colors.dangerSoft, text: colors.live },
};

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: StatusTone;
}) {
  const palette = toneColors[tone];
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <View style={[styles.dot, { backgroundColor: palette.dot }]} />
      <Text style={[styles.label, { color: palette.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radius.pill,
    gap: 6,
    maxWidth: 240,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
});
