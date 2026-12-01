import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

import { isValidDeviceId } from '../../shared/pairing';

/**
 * Stable per-install device identity. Registered with the pairing registry
 * so approvals and revocations can target concrete devices.
 */

const DEVICE_ID_KEY = 'farview.deviceId.v1';
const DEVICE_NAME_KEY = 'farview.deviceName.v1';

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
