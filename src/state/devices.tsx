import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import type { PairedCamera } from '../../shared/pairing';
import { createPairingClient, PairingApiError } from '../pairing/api';
import { resetDeviceIdentity } from '../pairing/device';
import { useSettings } from '../settings';

/**
 * Device identity + paired-camera registry for Viewer Mode. Registered once
 * per app start; the paired list is fetched from the backend so it survives
 * reinstalls of the camera app and reconnects after restarts.
 */

interface DevicesContextValue {
  identity: { deviceId: string; name: string } | null;
  cameras: PairedCamera[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  removeCamera: (pairingId: string) => Promise<void>;
  renameCamera: (cameraDeviceId: string, name: string) => Promise<void>;
  /**
   * Delete this device's registration, pairings and pending sessions from
   * the server, then mint a fresh local identity.
   */
  unregisterDevice: () => Promise<void>;
  /** Assign a friendly name to a newly paired camera (client-side cache). */
  cameraNames: Record<string, string>;
  setCameraName: (cameraId: string, name: string) => void;
}

const DevicesContext = createContext<DevicesContextValue | null>(null);

const CAMERA_NAMES_KEY = 'farview.cameraNames.v1';

/** How often the paired-camera list is refreshed while the app is open. */
const REFRESH_INTERVAL_MS = 15_000;

export function DevicesProvider({ children }: { children: React.ReactNode }) {
  const { settings, update } = useSettings();
  const deviceId = settings.deviceId;
  const deviceName = settings.deviceName || 'FarView device';
  const [cameras, setCameras] = useState<PairedCamera[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraNames, setCameraNamesState] = useState<Record<string, string>>({});

  const refresh = useCallback(() => {
    if (!deviceId) return;
    const client = createPairingClient({
      signalingUrl: settings.signalingUrl,
      token: settings.token,
    });
    setLoading(true);
    setError(null);
    client
      .listPairedCameras(deviceId)
      .then((list) => {
        setCameras(list);
      })
      .catch((caught) => {
        if (caught instanceof PairingApiError) {
          setError(caught.message);
        } else {
          setError('Could not load paired cameras.');
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [deviceId, settings.signalingUrl, settings.token]);

  /** Poll without toggling the loading flag (avoids spinner flicker). */
  const refreshSilent = useCallback(() => {
    if (!deviceId) return;
    const client = createPairingClient({
      signalingUrl: settings.signalingUrl,
      token: settings.token,
    });
    client
      .listPairedCameras(deviceId)
      .then((list) => {
        setCameras(list);
      })
      .catch(() => {
        // Silent poll failures keep the last known list.
      });
  }, [deviceId, settings.signalingUrl, settings.token]);

  // Keep the list fresh: poll periodically and refetch when the app returns
  // to the foreground, so online status and pairing changes are reflected.
  useEffect(() => {
    if (!deviceId) return;
    const interval = setInterval(() => {
      refreshSilent();
    }, REFRESH_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
    // refreshSilent is stable (no deps).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId, refresh]);

  // Load locally cached camera names.
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(CAMERA_NAMES_KEY)
      .then((stored) => {
        if (mounted && stored) {
          try {
            setCameraNamesState(JSON.parse(stored));
          } catch {
            // Ignore corrupt cache.
          }
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const setCameraName = useCallback((cameraId: string, name: string) => {
    setCameraNamesState((previous) => {
      const next = { ...previous, [cameraId]: name };
      AsyncStorage.setItem(CAMERA_NAMES_KEY, JSON.stringify(next)).catch(
        () => {},
      );
      return next;
    });
  }, []);

  const removeCamera = useCallback(
    async (pairingId: string) => {
      if (!deviceId) return;
      const client = createPairingClient({
        signalingUrl: settings.signalingUrl,
        token: settings.token,
      });
      await client.revokePairing(pairingId);
      refresh();
    },
    [deviceId, refresh, settings.signalingUrl, settings.token],
  );

  const renameCamera = useCallback(
    async (cameraDeviceId: string, name: string) => {
      if (!deviceId) return;
      const client = createPairingClient({
        signalingUrl: settings.signalingUrl,
        token: settings.token,
      });
      await client.renameDevice(cameraDeviceId, name);
      refresh();
    },
    [deviceId, refresh, settings.signalingUrl, settings.token],
  );

  const unregisterDevice = useCallback(async () => {
    if (!deviceId) return;
    const client = createPairingClient({
      signalingUrl: settings.signalingUrl,
      token: settings.token,
    });
    await client.unregisterDevice(deviceId);

    // Clear the local camera-name cache for the old identity.
    try {
      await AsyncStorage.removeItem(CAMERA_NAMES_KEY);
    } catch {
      // Non-fatal.
    }
    setCameraNamesState({});
    setCameras([]);

    // New identity, so opening Camera Mode again registers a new device
    // instead of resurrecting the deleted one.
    const next = await resetDeviceIdentity();
    update({ deviceId: next.deviceId, deviceName: next.name });
  }, [deviceId, settings.signalingUrl, settings.token, update]);

  // Refresh when identity or connection settings change.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<DevicesContextValue>(
    () => ({
      identity: { deviceId, name: deviceName },
      cameras,
      loading,
      error,
      refresh,
      removeCamera,
      renameCamera,
      unregisterDevice,
      cameraNames,
      setCameraName,
    }),
    [
      deviceId,
      deviceName,
      cameras,
      loading,
      error,
      refresh,
      removeCamera,
      renameCamera,
      unregisterDevice,
      cameraNames,
      setCameraName,
    ],
  );

  return (
    <DevicesContext.Provider value={value}>{children}</DevicesContext.Provider>
  );
}

export function useDevices(): DevicesContextValue {
  const value = useContext(DevicesContext);
  if (!value) {
    throw new Error('useDevices must be used inside DevicesProvider');
  }
  return value;
}
