import { Platform } from 'react-native';

export const colors = {
  bg: '#0A0E13',
  bgElevated: '#0F151D',
  panel: '#121A24',
  panelAlt: '#0D131A',
  border: '#1F2C3A',
  borderStrong: '#2C3E52',
  text: '#E9F0F7',
  textMuted: '#8FA3B8',
  textFaint: '#5E7389',
  accent: '#48C6FF',
  accentSoft: '#12344A',
  ok: '#4ADE80',
  okSoft: '#10331F',
  warn: '#FACC15',
  warnSoft: '#3A2F0B',
  danger: '#FB7185',
  dangerSoft: '#3A1420',
  live: '#FF3B5C',
  videoBg: '#000000',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  pill: 999,
} as const;

export const font = {
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'monospace',
  }),
} as const;
