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
import { AppState, Platform } from 'react-native';

import type { DeviceRecord, PairedCamera } from '../../shared/pairing';
import { useAuth } from '../auth/AuthProvider';
import { createPairingClient, PairingApiError } from '../pairing/api';
import { resetDeviceIdentity } from '../pairing/device';
import { useSettings } from '../settings';

/**
 * Device identity + home device registry for Viewer Mode.
 *
 * The device list is stored in Supabase and scoped by the signed-in account's
 * home membership, so it follows the account across devices and survives
 * reinstalls. The local viewer device row is registered on first launch.
 */

interface DevicesContextValue {
  identity: { deviceId: string; name: string } | null;
  cameras: PairedCamera[];
  devices: DeviceRecord[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  removeCamera: (pairingId: string) => Promise<void>;
  renameCamera: (cameraDeviceId: string, name: string) => Promise<void>;
  /**
   * Delete this phone's viewer device row, then mint a fresh local identity.
   * Camera devices stay in the home; they can be removed from Devices.
   */
  unregisterDevice: () => Promise<void>;
  /** Assign a friendly name to a newly paired camera (client-side cache). */
  cameraNames: Record<string, string>;
  setCameraName: (cameraId: string, name: string) => void;
}

const DevicesContext = createContext<DevicesContextValue | null>(null);

const CAMERA_NAMES_KEY = 'farview.cameraNames.v1';

/** How often the device list is refreshed while the app is open. */
const REFRESH_INTERVAL_MS = 15_000;

export function DevicesProvider({ children }: { children: React.ReactNode }) {
  const { settings, update } = useSettings();
  const { session, getAccessToken } = useAuth();
  const deviceId = settings.deviceId;
  const deviceName = settings.deviceName || 'FarView device';
  const [cameras, setCameras] = useState<PairedCamera[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [viewerDeviceId, setViewerDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraNames, setCameraNamesState] = useState<Record<string, string>>(
    {},
  );

  const getTokenRef = useRef(getAccessToken);
  getTokenRef.current = getAccessToken;

  const authed = Boolean(session);

  const client = useCallback(
    () =>
      createPairingClient({
        signalingUrl: settings.signalingUrl,
        getToken: () => getTokenRef.current(),
      }),
    [settings.signalingUrl],
  );

  const load = useCallback(
    async (reportErrors: boolean) => {
      if (!deviceId || !authed) return;
      if (reportErrors) {
        setLoading(true);
        setError(null);
      }
      try {
        const api = client();
        const viewer = await api.registerViewerDevice({
          clientId: deviceId,
          name: deviceName,
          platform: Platform.OS,
        });
        setViewerDeviceId(viewer.id);
        const list = await api.listDevices(deviceId);
        setDevices(list.devices);
        setCameras(list.cameras);
      } catch (caught) {
        if (reportErrors) {
          setError(
            caught instanceof PairingApiError
              ? caught.message
              : 'Could not load your devices.',
          );
        }
        // Silent polls keep the last known list.
      } finally {
        if (reportErrors) setLoading(false);
      }
    },
    [authed, client, deviceId, deviceName],
  );

  const refresh = useCallback(() => {
    void load(true);
  }, [load]);

  const refreshSilent = useCallback(() => {
    void load(false);
  }, [load]);

  // Keep the list fresh while signed in: periodic poll + foreground refetch.
  useEffect(() => {
    if (!authed || !deviceId) {
      setCameras([]);
      setDevices([]);
      setViewerDeviceId(null);
      return;
    }
    refresh();
    const interval = setInterval(refreshSilent, REFRESH_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [authed, deviceId, refresh, refreshSilent]);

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
      await client().removeDevice(pairingId);
      setCameras((previous) =>
        previous.filter((camera) => camera.pairingId !== pairingId),
      );
      setDevices((previous) => previous.filter((device) => device.id !== pairingId));
      refresh();
    },
    [client, refresh],
  );

  const renameCamera = useCallback(
    async (cameraDeviceId: string, name: string) => {
      const updated = await client().renameDevice(cameraDeviceId, name);
      setDevices((previous) =>
        previous.map((device) =>
          device.id === updated.id ? updated : device,
        ),
      );
      setCameras((previous) =>
        previous.map((camera) =>
          camera.pairingId === updated.id
            ? { ...camera, name: updated.name }
            : camera,
        ),
      );
    },
    [client],
  );

  const unregisterDevice = useCallback(async () => {
    if (!viewerDeviceId) {
      refresh();
      throw new Error('This device is not registered with the server yet.');
    }
    await client().removeDevice(viewerDeviceId);

    // Clear the local camera-name cache for the old identity.
    try {
      await AsyncStorage.removeItem(CAMERA_NAMES_KEY);
    } catch {
      // Non-fatal.
    }
    setCameraNamesState({});
    setCameras([]);
    setDevices([]);
    setViewerDeviceId(null);

    // New identity, so this phone registers as a new device next time.
    const next = await resetDeviceIdentity();
    update({ deviceId: next.deviceId, deviceName: next.name });
  }, [client, refresh, update, viewerDeviceId]);

  const value = useMemo<DevicesContextValue>(
    () => ({
      identity: { deviceId, name: deviceName },
      cameras,
      devices,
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
      devices,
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
