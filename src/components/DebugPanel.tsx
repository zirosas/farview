import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, font, radius, spacing } from '../theme';
import type { LogEntry } from '../types';
import { formatClock } from '../utils/format';

export type RowTone = 'normal' | 'ok' | 'warn' | 'bad';

export interface DebugRow {
  label: string;
  value: string;
  tone?: RowTone;
}

export interface DebugSection {
  title: string;
  rows: DebugRow[];
}

const toneColor: Record<RowTone, string> = {
  normal: colors.text,
  ok: colors.ok,
  warn: colors.warn,
  bad: colors.danger,
};

const logColor: Record<LogEntry['level'], string> = {
  debug: colors.textFaint,
  info: colors.textMuted,
  warn: colors.warn,
  error: colors.danger,
};

export function DebugPanel({
  sections,
  logs,
  onShare,
  onClear,
  maxLogs = 10,
}: {
  sections: DebugSection[];
  logs: LogEntry[];
  onShare?: () => void;
  onClear?: () => void;
  maxLogs?: number;
}) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>Diagnostics</Text>
        <View style={styles.actions}>
          {onShare ? (
            <Pressable onPress={onShare} hitSlop={8}>
              {({ pressed }) => (
                <Text style={[styles.action, pressed && styles.pressed]}>
                  Share
                </Text>
              )}
            </Pressable>
          ) : null}
          {onClear ? (
            <Pressable onPress={onClear} hitSlop={8}>
              {({ pressed }) => (
                <Text style={[styles.action, pressed && styles.pressed]}>
                  Clear
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </View>

      {sections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          {section.rows.map((row) => (
            <View key={`${section.title}-${row.label}`} style={styles.row}>
              <Text style={styles.rowLabel} numberOfLines={1}>
                {row.label}
              </Text>
              <Text
                style={[
                  styles.rowValue,
                  { color: toneColor[row.tone ?? 'normal'] },
                ]}
                numberOfLines={1}
              >
                {row.value}
              </Text>
            </View>
          ))}
        </View>
      ))}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Log</Text>
        {logs.length === 0 ? (
          <Text style={styles.emptyLog}>No events yet</Text>
        ) : (
          logs.slice(0, maxLogs).map((entry) => (
            <View key={entry.id} style={styles.logRow}>
              <Text style={styles.logTime}>{formatClock(entry.at)}</Text>
              <Text
                style={[styles.logText, { color: logColor[entry.level] }]}
                numberOfLines={2}
              >
                {entry.message}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panelTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  action: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  pressed: {
    opacity: 0.6,
  },
  section: {
    gap: 3,
  },
  sectionTitle: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLabel: {
    color: colors.textMuted,
    fontSize: 11,
    flexShrink: 1,
  },
  rowValue: {
    fontFamily: font.mono,
    fontSize: 11,
    textAlign: 'right',
    flexShrink: 1,
  },
  emptyLog: {
    color: colors.textFaint,
    fontSize: 11,
  },
  logRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  logTime: {
    color: colors.textFaint,
    fontFamily: font.mono,
    fontSize: 10,
    lineHeight: 15,
  },
  logText: {
    fontFamily: font.mono,
    fontSize: 10,
    lineHeight: 15,
    flex: 1,
  },
});
