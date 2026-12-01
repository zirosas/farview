import React from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useEffect, useRef } from 'react';

import { Icon, type IconName } from './Icon';
import { useTheme, radius, spacing } from '../theme';

export type StatusTone =
  | 'ok'
  | 'primary'
  | 'warn'
  | 'bad'
  | 'neutral'
  | 'live';

/**
 * Unified status pill used across every screen. Each state is identified by
 * tone (colour), an outline icon and a label — never colour alone.
 */
export function StatusPill({
  label,
  tone = 'neutral',
  icon,
  pulse = false,
}: {
  label: string;
  tone?: StatusTone;
  icon?: IconName;
  pulse?: boolean;
}) {
  const { colors } = useTheme();
  const pulseValue = useRef(new Animated.Value(1));

  useEffect(() => {
    if (!pulse) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseValue.current, {
          toValue: 0.35,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulseValue.current, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const palette = toneColors(colors)[tone];

  return (
    <View
      style={[styles.pill, { backgroundColor: palette.bg, borderColor: palette.border }]}
      accessibilityElementsHidden={false}
      accessibilityLabel={label}
    >
      {icon ? (
        <Icon name={icon} size={12} color={palette.text} />
      ) : (
        <Animated.View
          style={[
            styles.dot,
            { backgroundColor: palette.dot, opacity: pulse ? pulseValue.current : 1 },
          ]}
        />
      )}
      <Text style={[styles.label, { color: palette.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

interface TonePalette {
  dot: string;
  bg: string;
  border: string;
  text: string;
}

function toneColors(colors: ReturnType<typeof useTheme>['colors']): Record<
  StatusTone,
  TonePalette
> {
  return {
    ok: { dot: colors.ok, bg: colors.okSoft, border: colors.okSoft, text: colors.ok },
    primary: {
      dot: colors.primary,
      bg: colors.primarySoft,
      border: colors.primarySoft,
      text: colors.primary,
    },
    warn: {
      dot: colors.warn,
      bg: colors.warnSoft,
      border: colors.warnSoft,
      text: colors.warn,
    },
    bad: {
      dot: colors.danger,
      bg: colors.dangerSoft,
      border: colors.dangerSoft,
      text: colors.danger,
    },
    neutral: {
      dot: colors.textFaint,
      bg: colors.panelAlt,
      border: colors.border,
      text: colors.textMuted,
    },
    live: {
      dot: colors.live,
      bg: colors.dangerSoft,
      border: colors.dangerSoft,
      text: colors.live,
    },
  };
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 6,
    maxWidth: 260,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
});
