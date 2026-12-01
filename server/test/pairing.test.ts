import { describe, expect, it } from 'vitest';

import {
  PAIRING_MAX_ATTEMPTS,
  PAIRING_SESSION_TTL_MS,
  isValidCameraId,
  isValidDeviceId,
  isValidPairingCode,
  isValidPairingToken,
  parseDeviceToken,
} from '../../shared/pairing';

describe('pairing protocol validation', () => {
  it('accepts only well-formed client ids', () => {
    expect(isValidDeviceId('dev-9yop0r65ow97')).toBe(true);
    expect(isValidDeviceId('dev_123456')).toBe(false);
    expect(isValidDeviceId('dev-abc')).toBe(false);
    expect(isValidDeviceId('')).toBe(false);
    expect(isValidDeviceId(null)).toBe(false);
  });

  it('accepts only well-formed camera room ids', () => {
    expect(isValidCameraId('cam-1uv090')).toBe(true);
    expect(isValidCameraId('cam-')).toBe(false);
    expect(isValidCameraId('camera-01')).toBe(false);
  });

  it('accepts only 6-digit pairing codes', () => {
    expect(isValidPairingCode('012345')).toBe(true);
    expect(isValidPairingCode('12345')).toBe(false);
    expect(isValidPairingCode('abcdef')).toBe(false);
  });

  it('accepts opaque pairing tokens and rejects short values', () => {
    expect(isValidPairingToken('a'.repeat(32))).toBe(true);
    expect(isValidPairingToken('short')).toBe(false);
    expect(isValidPairingToken('has spaces in it')).toBe(false);
  });

  it('round-trips camera device tokens', () => {
    const token =
      'fvd_2b0f7d5e-6f0a-4c1e-9a4f-1f0d3c2b1a09.abcdefghijklmnopqrstuvwx';
    const parsed = parseDeviceToken(token);
    expect(parsed).toEqual({
      deviceId: '2b0f7d5e-6f0a-4c1e-9a4f-1f0d3c2b1a09',
      secret: 'abcdefghijklmnopqrstuvwx',
    });
    expect(parseDeviceToken('fvd_not-a-uuid.secret')).toBeNull();
    expect(parseDeviceToken('Bearer abc')).toBeNull();
    expect(parseDeviceToken(null)).toBeNull();
  });

  it('keeps the documented session policy', () => {
    expect(PAIRING_SESSION_TTL_MS).toBe(5 * 60_000);
    expect(PAIRING_MAX_ATTEMPTS).toBe(5);
  });
});
