/**
 * FarView pairing protocol (v1).
 *
 * Shared between the React Native app and the Cloudflare Worker. Like
 * protocol.ts this file stays dependency-free and must not reference DOM or
 * React Native globals.
 *
 * Flow:
 *   1. Camera device registers itself and creates a pairing session
 *      (QR token + 6-digit code, 5 minutes, single-use).
 *   2. Viewer claims the session with the token (QR) or the code.
 *   3. Camera approves or rejects the pending request.
 *   4. Approval atomically records a device pairing; the camera's signaling
 *      room id is then only accessible to paired viewer devices.
 */

export const PAIRING_PROTOCOL_VERSION = 1;

/** Pairing session lifetime. */
export const PAIRING_SESSION_TTL_MS = 5 * 60_000;

/** Maximum attempts to guess the 6-digit code per session. */
export const PAIRING_MAX_ATTEMPTS = 5;

/** Rate limit: claims per viewer device per window. */
export const PAIRING_RATE_LIMIT = {
  max: 20,
  windowMs: 15 * 60_000,
} as const;

export type PairingStatus =
  | 'waiting'
  | 'validating'
  | 'pending-approval'
  | 'pairing'
  | 'paired'
  | 'expired'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export type DeviceType = 'camera' | 'viewer';

export interface DeviceRecord {
  id: string;
  name: string;
  type: DeviceType;
  platform: string;
  /** Signaling room id for camera devices. */
  cameraId: string | null;
  lastSeenAt: number;
  createdAt: number;
}

/** A camera as seen from a paired viewer. */
export interface PairedCamera {
  pairingId: string;
  cameraDeviceId: string;
  cameraId: string;
  name: string;
  /** Room online status at the time of the request. */
  online: boolean;
  pairedAt: number;
}

export interface PairingSessionView {
  id: string;
  status: PairingStatus;
  expiresAt: number;
  createdAt: number;
  /** Present once a viewer has claimed the session. */
  requestedBy: string | null;
  requestedViewerName: string | null;
  /** Camera room id — participants only. */
  cameraId: string | null;
  cameraDeviceId: string;
  cameraDeviceName: string | null;
}

// ---------------------------------------------------------------------------
// API payloads
// ---------------------------------------------------------------------------

export interface RegisterDeviceRequest {
  deviceId: string;
  name: string;
  type: DeviceType;
  platform: string;
}

export interface RegisterDeviceResponse {
  device: DeviceRecord;
}

export interface CreateSessionRequest {
  cameraDeviceId: string;
}

export interface CreateSessionResponse {
  session: PairingSessionView;
  /** Opaque 128-bit+ token for the QR code. Returned once, never stored. */
  token: string;
  /** 6-digit numeric pairing code. Returned once, never stored. */
  code: string;
}

export interface ClaimSessionRequest {
  /** QR token (preferred). */
  token?: string;
  /** 6-digit pairing code. */
  code?: string;
  viewerDeviceId: string;
  viewerName: string;
}

export interface ClaimSessionResponse {
  session: PairingSessionView;
}

export interface GetSessionResponse {
  session: PairingSessionView;
}

export interface ApproveSessionRequest {
  cameraDeviceId: string;
}

export interface ApproveSessionResponse {
  session: PairingSessionView;
  pairing: {
    id: string;
    cameraDeviceId: string;
    viewerDeviceId: string;
  };
}

export interface ListDevicesResponse {
  cameras: PairedCamera[];
}

export interface PairingErrorBody {
  error: string;
  code?:
    | 'invalid-request'
    | 'unauthorized'
    | 'not-found'
    | 'expired'
    | 'already-used'
    | 'max-attempts'
    | 'rate-limited'
    | 'already-claimed'
    | 'invalid-state'
    | 'conflict';
  message?: string;
  retryAfterMs?: number;
}

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------

export function isPairingStatus(value: unknown): value is PairingStatus {
  return (
    value === 'waiting' ||
    value === 'validating' ||
    value === 'pending-approval' ||
    value === 'pairing' ||
    value === 'paired' ||
    value === 'expired' ||
    value === 'rejected' ||
    value === 'cancelled' ||
    value === 'failed'
  );
}

export function isDeviceType(value: unknown): value is DeviceType {
  return value === 'camera' || value === 'viewer';
}

const DEVICE_ID_RE = /^[a-zA-Z0-9-]{8,64}$/;

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID_RE.test(value);
}

/** 6-digit pairing code. */
export function isValidPairingCode(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{6}$/.test(value);
}

/** Opaque pairing token (base64url, 128-bit+ entropy). */
export function isValidPairingToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(value);
}
