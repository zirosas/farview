import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Platform, useColorScheme, type ColorSchemeName } from 'react-native';

// Monospace token for technical values (diagnostics, overlays).
export const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
}) as string;

// ---------------------------------------------------------------------------
// Brand tokens
// ---------------------------------------------------------------------------

export const brand = {
  primary: '#00D2C4',
  secondary: '#10B981',
  lightBackground: '#F5F7FA',
  tertiary: '#F97316',
  neutral: '#12151C',
} as const;

export type AppearancePreference = 'system' | 'light' | 'dark';

// ---------------------------------------------------------------------------
// Semantic palettes
// ---------------------------------------------------------------------------

export interface Palette {
  dark: boolean;
  bg: string;
  bgElevated: string;
  panel: string;
  panelAlt: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  secondary: string;
  secondarySoft: string;
  tertiary: string;
  tertiarySoft: string;
  ok: string;
  okSoft: string;
  warn: string;
  warnSoft: string;
  danger: string;
  dangerSoft: string;
  live: string;
  videoBg: string;
  overlay: string;
  shadow: string;
}

export const darkPalette: Palette = {
  dark: true,
  bg: '#0D1017',
  bgElevated: '#12151C',
  panel: '#161B24',
  panelAlt: '#10141B',
  border: '#232C3A',
  borderStrong: '#33415A',
  text: '#EAF1F7',
  textMuted: '#93A7BC',
  textFaint: '#5F7590',
  primary: brand.primary,
  primarySoft: '#0E3B38',
  onPrimary: '#062B28',
  secondary: brand.secondary,
  secondarySoft: '#0D3325',
  tertiary: brand.tertiary,
  tertiarySoft: '#3B2412',
  ok: '#4ADE80',
  okSoft: '#10331F',
  warn: '#FACC15',
  warnSoft: '#38300C',
  danger: '#FB7185',
  dangerSoft: '#3A1420',
  live: '#FF4D67',
  videoBg: '#000000',
  overlay: 'rgba(10, 14, 19, 0.74)',
  shadow: '#000000',
};

export const lightPalette: Palette = {
  dark: false,
  bg: brand.lightBackground,
  bgElevated: '#FFFFFF',
  panel: '#FFFFFF',
  panelAlt: '#EEF2F7',
  border: '#DFE6EE',
  borderStrong: '#C3CEDB',
  text: brand.neutral,
  textMuted: '#5B6B7E',
  textFaint: '#8C9AAC',
  primary: brand.primary,
  primarySoft: '#D6F7F4',
  onPrimary: '#073734',
  secondary: brand.secondary,
  secondarySoft: '#DCF5E9',
  tertiary: brand.tertiary,
  tertiarySoft: '#FFE8D9',
  ok: '#16A34A',
  okSoft: '#DCF5E9',
  warn: '#B45309',
  warnSoft: '#FDEFC8',
  danger: '#E11D48',
  dangerSoft: '#FCE1E8',
  live: '#E11D48',
  videoBg: '#0B0E14',
  overlay: 'rgba(10, 14, 19, 0.6)',
  shadow: '#93A7BC',
};

export function paletteFor(scheme: ColorSchemeName | null): Palette {
  return scheme === 'dark' ? darkPalette : lightPalette;
}

// ---------------------------------------------------------------------------
// Layout tokens
// ---------------------------------------------------------------------------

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
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 34, fontWeight: '800', letterSpacing: -1 },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  heading: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 15, fontWeight: '400', lineHeight: 22 },
  bodyStrong: { fontSize: 15, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '600' },
  caption: { fontSize: 12, fontWeight: '400', lineHeight: 17 },
  micro: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
} as const;

export const shadowStyle = {
  shadowColor: '#0A0E14',
  shadowOpacity: 0.08,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

export interface Theme {
  dark: boolean;
  colors: Palette;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
}

export function makeTheme(palette: Palette): Theme {
  return {
    dark: palette.dark,
    colors: palette,
    spacing,
    radius,
    typography,
  };
}

// ---------------------------------------------------------------------------
// Theme provider
// ---------------------------------------------------------------------------

const AppearanceStorageKey = 'farview.appearanceOverride.v1';

interface ThemeContextValue {
  theme: Theme;
  palette: Palette;
  preference: AppearancePreference;
  setPreference: (value: AppearancePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const systemScheme = useColorScheme();
  // FarView defaults to the signature dark look (see docs/demo.jpeg); the
  // user can switch to Light or follow the system in Settings → Appearance.
  const [preference, setPreferenceState] =
    useState<AppearancePreference>('dark');

  useEffect(() => {
    AsyncStorage.getItem(AppearanceStorageKey)
      .then((stored) => {
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
          setPreferenceState(stored);
        }
      })
      .catch(() => {
        // No override stored: keep the dark default.
      });
  }, []);

  const setPreference = (value: AppearancePreference) => {
    setPreferenceState(value);
    AsyncStorage.setItem(AppearanceStorageKey, value).catch(() => {
      // Non-fatal: the preference still applies for this session.
    });
  };

  const effectiveScheme: ColorSchemeName | null = useMemo(() => {
    if (preference === 'light' || preference === 'dark') return preference;
    return systemScheme;
  }, [preference, systemScheme]);

  const palette = paletteFor(effectiveScheme);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: makeTheme(palette),
      palette,
      preference,
      setPreference,
    }),
    [palette, preference],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): Theme {
  const value = useContext(ThemeContext);
  if (!value) {
    // Sensible fallback so previews and out-of-provider screens still render.
    return makeTheme(darkPalette);
  }
  return value.theme;
}

/** Access the appearance preference (only meaningful inside ThemeProvider). */
export function useAppearance(): {
  preference: AppearancePreference;
  setPreference: (value: AppearancePreference) => void;
} {
  const value = useContext(ThemeContext);
  if (!value) {
    return { preference: 'system', setPreference: () => {} };
  }
  return { preference: value.preference, setPreference: value.setPreference };
}

/**
 * Palette used by mode screens that must always render dark (e.g. Camera
 * Mode), regardless of the system theme.
 */
export const forcedDarkTheme: Theme = makeTheme(darkPalette);
