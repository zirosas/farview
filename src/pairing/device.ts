import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

import { isValidCameraId, isValidDeviceId } from '../../shared/pairing';

/**
 * Stable per-install device identity (AsyncStorage) and camera credentials
 * (OS keychain). Only non-secret identifiers live in AsyncStorage; the camera
 * device token and pairing secret never leave SecureStore.
 */

const DEVICE_ID_KEY = 'farview.deviceId.v1';
const DEVICE_NAME_KEY = 'farview.deviceName.v1';

const CAMERA_ID_KEY = 'farview.camera.id.v1';
const CAMERA_SECRET_KEY = 'farview.camera.secret.v1';
const CAMERA_TOKEN_KEY = 'farview.camera.token.v1';
const CAMERA_DEVICE_KEY = 'farview.camera.device.v1';

export interface DeviceIdentity {
  deviceId: string;
  name: string;
}

function randomDeviceId(): string {
  // Device ids are not security-sensitive: a Math.random-based suffix is
  // sufficient and avoids crypto availability differences across runtimes.
  let suffix = '';
  for (let i = 0; i < 12; i += 1) {
    suffix += Math.floor(Math.random() * 36).toString(36);
  }
  return `dev-${suffix}`;
}

function defaultDeviceName(): string {
  const fromConstants = (Constants as unknown as {
    deviceName?: string;
  }).deviceName;
  if (typeof fromConstants === 'string' && fromConstants.trim()) {
    return fromConstants.trim().slice(0, 64);
  }
  return 'FarView device';
}

export async function loadDeviceIdentity(): Promise<DeviceIdentity> {
  try {
    const storedId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    const storedName = await AsyncStorage.getItem(DEVICE_NAME_KEY);
    const deviceId =
      storedId && isValidDeviceId(storedId) ? storedId : randomDeviceId();
    const name = storedName?.trim() || defaultDeviceName();
    if (deviceId !== storedId) {
      await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
    return { deviceId, name };
  } catch {
    // AsyncStorage unavailable: fall back to a session-scoped identity.
    return { deviceId: randomDeviceId(), name: defaultDeviceName() };
  }
}

export async function saveDeviceName(name: string): Promise<void> {
  const trimmed = name.trim().slice(0, 64);
  if (!trimmed) return;
  try {
    await AsyncStorage.setItem(DEVICE_NAME_KEY, trimmed);
  } catch {
    // Non-fatal.
  }
}

/**
 * Forget this install's identity and mint a fresh one. Used after the device
 * registration is deleted on the server so the phone does not silently
 * re-appear under the old id.
 */
export async function resetDeviceIdentity(): Promise<DeviceIdentity> {
  const identity: DeviceIdentity = {
    deviceId: randomDeviceId(),
    name: defaultDeviceName(),
  };
  try {
    await AsyncStorage.setItem(DEVICE_ID_KEY, identity.deviceId);
    await AsyncStorage.setItem(DEVICE_NAME_KEY, identity.name);
  } catch {
    // Non-fatal: the in-memory identity still applies for this session.
  }
  return identity;
}

// ---------------------------------------------------------------------------
// Camera credentials (SecureStore)
// ---------------------------------------------------------------------------

export interface CameraCredentials {
  cameraId: string;
  /** Server-assigned camera device id, once registered. */
  deviceId: string | null;
  /** Device token (`fvd_...`), once registered. */
  token: string | null;
  /** Pre-registration secret proving ownership of the pairing session. */
  secret: string | null;
}

function randomCameraId(): string {
  let suffix = '';
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 10; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `cam-${suffix}`;
}

async function randomSecret(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(24);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadCameraCredentials(): Promise<CameraCredentials> {
  let cameraId: string | null = null;
  let secret: string | null = null;
  let token: string | null = null;
  let deviceId: string | null = null;
  try {
    cameraId = await SecureStore.getItemAsync(CAMERA_ID_KEY);
    secret = await SecureStore.getItemAsync(CAMERA_SECRET_KEY);
    token = await SecureStore.getItemAsync(CAMERA_TOKEN_KEY);
    deviceId = await SecureStore.getItemAsync(CAMERA_DEVICE_KEY);
  } catch {
    // SecureStore unavailable: use an ephemeral identity.
  }

  if (!cameraId || !isValidCameraId(cameraId)) {
    cameraId = randomCameraId();
  }
  if (!secret) {
    secret = await randomSecret();
  }

  try {
    await SecureStore.setItemAsync(CAMERA_ID_KEY, cameraId);
    await SecureStore.setItemAsync(CAMERA_SECRET_KEY, secret);
  } catch {
    // Non-fatal.
  }

  return { cameraId, secret, token, deviceId };
}

/**
 * Read whatever camera credentials are stored, without creating any.
 *
 * `loadCameraCredentials` mints a camera id/secret when none exist, which is
 * right for the camera screen but wrong for sign-out: forgetting a phone that
 * never registered must stay a no-op.
 */
export async function peekCameraCredentials(): Promise<{
  cameraId: string | null;
  deviceId: string | null;
  token: string | null;
  secret: string | null;
}> {
  try {
    const [cameraId, secret, token, deviceId] = await Promise.all([
      SecureStore.getItemAsync(CAMERA_ID_KEY),
      SecureStore.getItemAsync(CAMERA_SECRET_KEY),
      SecureStore.getItemAsync(CAMERA_TOKEN_KEY),
      SecureStore.getItemAsync(CAMERA_DEVICE_KEY),
    ]);
    return { cameraId, secret, token, deviceId };
  } catch {
    return { cameraId: null, deviceId: null, token: null, secret: null };
  }
}

export async function saveCameraRegistration(input: {
  deviceId: string;
  cameraId: string;
  token: string;
}): Promise<void> {
  try {
    await SecureStore.setItemAsync(CAMERA_DEVICE_KEY, input.deviceId);
    await SecureStore.setItemAsync(CAMERA_ID_KEY, input.cameraId);
    await SecureStore.setItemAsync(CAMERA_TOKEN_KEY, input.token);
    // Keep the locally generated secret: it proves this phone owns the
    // camera id and lets a removed camera pair again without app data reset.
  } catch {
    // Non-fatal.
  }
}

/** Forget only the registration; keep the camera id + ownership secret. */
export async function clearCameraRegistration(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CAMERA_TOKEN_KEY);
    await SecureStore.deleteItemAsync(CAMERA_DEVICE_KEY);
  } catch {
    // Non-fatal.
  }
}

export async function saveCameraRoom(cameraId: string): Promise<void> {
  if (!isValidCameraId(cameraId)) return;
  try {
    await SecureStore.setItemAsync(CAMERA_ID_KEY, cameraId);
  } catch {
    // Non-fatal.
  }
}

export async function clearCameraCredentials(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CAMERA_ID_KEY);
    await SecureStore.deleteItemAsync(CAMERA_SECRET_KEY);
    await SecureStore.deleteItemAsync(CAMERA_TOKEN_KEY);
    await SecureStore.deleteItemAsync(CAMERA_DEVICE_KEY);
  } catch {
    // Non-fatal.
  }
}
