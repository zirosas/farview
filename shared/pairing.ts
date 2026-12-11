/**
 * FarView pairing protocol (v2).
 *
 * Shared between the React Native app and the Cloudflare Worker. Like
 * protocol.ts this file stays dependency-free and must not reference DOM or
 * React Native globals.
 *
 * Flow:
 *   1. Camera opens a pairing session (5 minutes, single-use) and shows a QR
 *      token plus a 6-digit code. Both phones sign in to the same account.
 *      Cameras also prove possession with a local secret or device token.
 *   2. A signed-in viewer claims the session with the token (QR) or the code.
 *      The session is bound to the viewer's home.
 *   3. The camera approves or rejects the request. Approval creates the camera
 *      device in the viewer's home and (on first pairing) issues a device
 *      token that the camera stores in secure storage.
 *   4. Live access is checked against the viewer's Supabase session and home
 *      membership; camera sockets are checked against the device token.
 */

export const PAIRING_PROTOCOL_VERSION = 2;

/** Pairing session lifetime. */
export const PAIRING_SESSION_TTL_MS = 5 * 60_000;

/** Maximum successful claims attempted per session. */
export const PAIRING_MAX_ATTEMPTS = 5;

/** Rate limit: failed claims per user per window. */
export const PAIRING_RATE_LIMIT = {
  max: 10,
  windowMs: 10 * 60_000,
} as const;

/** Rate limit: pairing sessions opened per IP per window. */
export const PAIRING_OPEN_RATE_LIMIT = {
  max: 30,
  windowMs: 60 * 60_000,
} as const;

export type PairingStatus =
  | 'waiting'
  | 'pending-approval'
  | 'paired'
  | 'expired'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export type DeviceType = 'camera' | 'viewer';

export interface DeviceRecord {
  /** Server-side device id (uuid). */
  id: string;
  /** Stable per-install id generated on the phone (`dev-...`). */
  clientId: string;
  name: string;
  mode: DeviceType;
  platform: string;
  /** Signaling room id for camera devices. */
  cameraId: string | null;
  /** Live signaling presence at the time of the request. */
  online: boolean;
  lastSeenAt: number | null;
  createdAt: number;
}

/** A camera as seen from a signed-in viewer. */
export interface PairedCamera {
  /** Device id, used for removal/rename. */
  pairingId: string;
  cameraDeviceId: string;
  cameraId: string;
  name: string;
  online: boolean;
  pairedAt: number;
}

export interface PairingSessionView {
  id: string;
  /** Server-verified account registering the camera. */
  ownerEmail: string | null;
  status: PairingStatus;
  expiresAt: number;
  createdAt: number;
  /** Signed-in viewer that claimed the session. */
  requestedBy: string | null;
  requestedViewerName: string | null;
  /** Camera room id — participants only. */
  cameraId: string | null;
  cameraDeviceId: string | null;
  cameraDeviceName: string | null;
}

// ---------------------------------------------------------------------------
// API payloads
// ---------------------------------------------------------------------------

/** Open a pairing session from an unregistered camera. */
export interface OpenSessionRequest {
  cameraId: string;
  clientId: string;
  name: string;
  /** Camera-generated secret proving it owns the session until approval. */
  cameraSecret: string;
}

/** Register/update the signed-in device (viewer row). */
export interface RegisterDeviceRequest {
  clientId: string;
  name: string;
  platform: string;
}

export interface RegisterDeviceResponse {
  device: DeviceRecord;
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
  viewerName: string;
}

export interface ClaimSessionResponse {
  session: PairingSessionView;
}

export interface GetSessionResponse {
  session: PairingSessionView;
}

export interface ApproveSessionResponse {
  session: PairingSessionView;
  device: DeviceRecord;
  /** Returned once, on first registration only. */
  deviceToken?: string;
}

export interface ListDevicesResponse {
  devices: DeviceRecord[];
  cameras: PairedCamera[];
}

export interface PairingErrorBody {
  error: string;
  code?:
    | 'invalid-request'
    | 'unauthorized'
    | 'account-mismatch'
    | 'forbidden'
    | 'not-found'
    | 'expired'
    | 'already-used'
    | 'max-attempts'
    | 'rate-limited'
    | 'already-claimed'
    | 'invalid-state'
    | 'no-home'
    | 'conflict'
    | 'network'
    | 'unavailable';
  message?: string;
  retryAfterMs?: number;
}

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------

export function isPairingStatus(value: unknown): value is PairingStatus {
  return (
    value === 'waiting' ||
    value === 'pending-approval' ||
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

const CLIENT_ID_RE = /^dev-[a-z0-9]{6,40}$/;
const CAMERA_ID_RE = /^cam-[a-z0-9]{6,40}$/;

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && CLIENT_ID_RE.test(value);
}

export function isValidCameraId(value: unknown): value is string {
  return typeof value === 'string' && CAMERA_ID_RE.test(value);
}

/** Camera device token: `fvd_<uuid>.<base64url secret>`. */
const DEVICE_TOKEN_RE = /^fvd_([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,64})$/;

export function parseDeviceToken(
  value: unknown,
): { deviceId: string; secret: string } | null {
  if (typeof value !== 'string') return null;
  const match = DEVICE_TOKEN_RE.exec(value);
  if (!match) return null;
  return { deviceId: match[1]!, secret: match[2]! };
}

/** 6-digit pairing code. */
export function isValidPairingCode(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{6}$/.test(value);
}

/** Opaque pairing token (base64url, 128-bit+ entropy). */
export function isValidPairingToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(value);
}
