import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from './Icon';
import { useTheme, radius, spacing } from '../theme';

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

export function Card({
  children,
  style,
  padding = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padding?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.panel, borderColor: colors.border },
        !padding && styles.cardFlush,
        style,
      ]}
    >
      {children}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Section header
// ---------------------------------------------------------------------------

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.textFaint }]}>
        {title}
      </Text>
      {action}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Icon tile (coloured rounded square behind an outline icon)
// ---------------------------------------------------------------------------

export function IconTile({
  name,
  size = 40,
  tone = 'primary',
}: {
  name: IconName;
  size?: number;
  tone?: 'primary' | 'secondary' | 'tertiary' | 'neutral' | 'ok' | 'warn' | 'bad';
}) {
  const { colors } = useTheme();
  const toneMap = {
    primary: { bg: colors.primarySoft, fg: colors.primary },
    secondary: { bg: colors.secondarySoft, fg: colors.secondary },
    tertiary: { bg: colors.tertiarySoft, fg: colors.tertiary },
    neutral: { bg: colors.panelAlt, fg: colors.textMuted },
    ok: { bg: colors.okSoft, fg: colors.ok },
    warn: { bg: colors.warnSoft, fg: colors.warn },
    bad: { bg: colors.dangerSoft, fg: colors.danger },
  } satisfies Record<string, { bg: string; fg: string }>;
  const palette =
    toneMap[tone as keyof typeof toneMap] ?? toneMap.neutral;
  const iconSize = Math.round(size * 0.5);
  return (
    <View
      style={[
        styles.iconTile,
        {
          backgroundColor: palette.bg,
          width: size,
          height: size,
          borderRadius: size * 0.32,
        },
      ]}
    >
      <Icon name={name} size={iconSize} color={palette.fg} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// List row
// ---------------------------------------------------------------------------

export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  disabled,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const content = (
    <>
      {icon ? <IconTile name={icon} tone="neutral" size={36} /> : null}
      <View style={styles.listRowText}>
        <Text
          style={[styles.listRowTitle, { color: colors.text }]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.listRowSubtitle, { color: colors.textFaint }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ?? null}
    </>
  );
  if (!onPress) {
    return (
      <View
        style={[
          styles.listRow,
          { borderColor: colors.border },
          disabled && styles.listRowDisabled,
        ]}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.listRow,
        { borderColor: colors.border },
        pressed && { opacity: 0.72 },
        disabled && styles.listRowDisabled,
      ]}
    >
      {content}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Chip (filter / selection)
// ---------------------------------------------------------------------------

export function Chip({
  label,
  selected = false,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: selected ? colors.primary : colors.border,
          backgroundColor: selected ? colors.primarySoft : colors.panel,
        },
        pressed && { opacity: 0.75 },
      ]}
    >
      <Text
        style={[
          styles.chipLabel,
          { color: selected ? colors.primary : colors.textMuted },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Empty / loading / error state block
// ---------------------------------------------------------------------------

export function StateBlock({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.stateBlock}>
      <View style={[styles.stateIcon, { backgroundColor: colors.panelAlt }]}>
        <Icon name={icon} size={26} color={colors.textFaint} />
      </View>
      <Text style={[styles.stateTitle, { color: colors.text }]}>{title}</Text>
      {body ? (
        <Text style={[styles.stateBody, { color: colors.textFaint }]}>{body}</Text>
      ) : null}
      {action ? <View style={styles.stateAction}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  cardFlush: {
    padding: 0,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  iconTile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: 'transparent',
  },
  listRowText: {
    flex: 1,
    gap: 2,
  },
  listRowTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  listRowSubtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  listRowDisabled: {
    opacity: 0.5,
  },
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: 7,
  },
  chipLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  stateBlock: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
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
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
  },
  stateAction: {
    marginTop: spacing.sm,
  },
});
