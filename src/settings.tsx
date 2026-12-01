import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  DEFAULT_AUTH_TOKEN,
  DEFAULT_CAMERA_ID,
  DEFAULT_FORCE_RELAY,
  DEFAULT_SIGNALING_URL,
  DEFAULT_STUN_FROM_ENV,
  DEFAULT_TURN_CREDENTIAL,
  DEFAULT_TURN_URL,
  DEFAULT_TURN_USERNAME,
} from './config';
import { loadDeviceIdentity } from './pairing/device';

const STORAGE_KEY = 'farview.settings.v1';

export interface AppSettings {
  signalingUrl: string;
  cameraId: string;
  token: string;
  stunUrls: string;
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
  forceRelay: boolean;
  /** Stable per-install device id, used for device pairing. */
  deviceId: string;
  /** Human-readable device name (this phone). */
  deviceName: string;
  /** Camera device id after camera-side pairing. */
  cameraDeviceId: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  signalingUrl: DEFAULT_SIGNALING_URL,
  cameraId: DEFAULT_CAMERA_ID,
  token: DEFAULT_AUTH_TOKEN,
  stunUrls: DEFAULT_STUN_FROM_ENV,
  turnUrl: DEFAULT_TURN_URL,
  turnUsername: DEFAULT_TURN_USERNAME,
  turnCredential: DEFAULT_TURN_CREDENTIAL,
  forceRelay: DEFAULT_FORCE_RELAY,
  deviceId: '',
  deviceName: '',
  cameraDeviceId: '',
};

interface SettingsContextValue {
  settings: AppSettings;
  ready: boolean;
  update: (patch: Partial<AppSettings>) => void;
  reset: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function sanitize(value: unknown): AppSettings {
  if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
  const raw = value as Record<string, unknown>;
  return {
    signalingUrl: asString(raw.signalingUrl, DEFAULT_SETTINGS.signalingUrl),
    cameraId: asString(raw.cameraId, DEFAULT_SETTINGS.cameraId),
    token: asString(raw.token, DEFAULT_SETTINGS.token),
    stunUrls: asString(raw.stunUrls, DEFAULT_SETTINGS.stunUrls),
    turnUrl: asString(raw.turnUrl, DEFAULT_SETTINGS.turnUrl),
    turnUsername: asString(raw.turnUsername, DEFAULT_SETTINGS.turnUsername),
    turnCredential: asString(
      raw.turnCredential,
      DEFAULT_SETTINGS.turnCredential,
    ),
    forceRelay:
      typeof raw.forceRelay === 'boolean'
        ? raw.forceRelay
        : DEFAULT_SETTINGS.forceRelay,
    deviceId: asString(raw.deviceId, ''),
    deviceName: asString(raw.deviceName, ''),
    cameraDeviceId: asString(raw.cameraDeviceId, ''),
  };
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      // Ensure the stable device identity is part of settings. Everything is
      // guarded so `ready` always flips — a failed identity load must never
      // leave the app stuck on the splash screen.
      try {
        const identity = await loadDeviceIdentity();
        let storedSettings: AppSettings | null = null;
        try {
          const stored = await AsyncStorage.getItem(STORAGE_KEY);
          if (stored) {
            storedSettings = sanitize(JSON.parse(stored));
          }
        } catch {
          storedSettings = null;
        }
        if (!mounted) return;
        if (storedSettings) {
          const next = storedSettings.deviceId
            ? storedSettings
            : {
                ...storedSettings,
                deviceId: identity.deviceId,
                deviceName: identity.name,
              };
          setSettings(next);
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        } else {
          setSettings({
            ...DEFAULT_SETTINGS,
            deviceId: identity.deviceId,
            deviceName: identity.name,
          });
        }
      } catch {
        if (mounted) setSettings(DEFAULT_SETTINGS);
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback((next: AppSettings) => {
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
      // Non-fatal: settings still apply for this session.
    });
  }, []);

  const update = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((previous) => {
        const next = { ...previous, ...patch };
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const reset = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    persist(DEFAULT_SETTINGS);
  }, [persist]);

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, ready, update, reset }),
    [settings, ready, update, reset],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return value;
}
