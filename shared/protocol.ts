/**
 * FarView signaling protocol (v1).
 *
 * This file is imported by both the React Native app and the Cloudflare Worker
 * so the two sides can never drift apart. It must stay dependency-free and
 * must not reference DOM or React Native globals.
 *
 * Transport: one WebSocket per client.
 * Topology: one Durable Object per cameraId. At most one camera and one viewer
 * are active at a time. The camera is always the WebRTC
 * offerer; the viewer is always the answerer.
 */

export const PROTOCOL_VERSION = 1;

/** Signals larger than this are rejected before parsing. */
export const MAX_MESSAGE_BYTES = 256 * 1024;

/** Application close codes (4000-4999 are reserved for private use). */
export const CloseCode = {
  Normal: 1000,
  GoingAway: 1001,
  ProtocolError: 1003,
  PolicyViolation: 1008,
  HeartbeatTimeout: 4000,
  StoppedByCamera: 4001,
  SessionTimeout: 4002,
  Replaced: 4003,
  Rejected: 4004,
} as const;

/**
 * Close codes after which a client must NOT reconnect automatically.
 * 4000 (heartbeat) and 1006 (abnormal network close) are intentionally absent.
 */
export const FATAL_CLOSE_CODES: ReadonlySet<number> = new Set([
  CloseCode.Normal,
  CloseCode.ProtocolError,
  CloseCode.PolicyViolation,
  CloseCode.StoppedByCamera,
  CloseCode.SessionTimeout,
  CloseCode.Replaced,
  CloseCode.Rejected,
]);

export type Role = 'camera' | 'viewer';

export type ErrorCode =
  | 'bad-request'
  | 'unauthorized'
  | 'protocol-mismatch'
  | 'camera-not-found'
  | 'camera-busy'
  | 'camera-in-use'
  | 'replaced'
  | 'not-connected'
  | 'session-timeout'
  | 'stopped-by-camera'
  | 'server-misconfigured'
  | 'rate-limited';

/** Subset of RTCIceCandidateInit that both platforms understand. */
export interface IceCandidatePayload {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
}

export type SignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: IceCandidatePayload };

// ---------------------------------------------------------------------------
// Client -> Server
// ---------------------------------------------------------------------------

export interface HelloMessage {
  type: 'hello';
  protocol: number;
  role: Role;
  cameraId: string;
  token: string;
  /** Stable per app launch. Used to replace a stale socket after reconnect. */
  clientId: string;
}

export interface PingMessage {
  type: 'ping';
  /** Client clock, echoed back in the pong for RTT measurement. */
  t: number;
}

export interface RequestStreamMessage {
  type: 'request-stream';
}

export interface StopStreamMessage {
  type: 'stop-stream';
}

export interface ClientSignalMessage {
  type: 'signal';
  /** clientId of the peer. */
  to: string;
  data: SignalPayload;
}

export interface ByeMessage {
  type: 'bye';
}

export type ClientMessage =
  | HelloMessage
  | PingMessage
  | RequestStreamMessage
  | StopStreamMessage
  | ClientSignalMessage
  | ByeMessage;

// ---------------------------------------------------------------------------
// Server -> Client
// ---------------------------------------------------------------------------

export interface HelloOkMessage {
  type: 'hello-ok';
  protocol: number;
  role: Role;
  cameraId: string;
  /** This socket's clientId (echo of the hello). */
  selfId: string;
  /** clientId of the opposite role, when it is online. */
  peerId: string | null;
  /** Whether the opposite role is currently connected. */
  peerOnline: boolean;
  serverTime: number;
}

export interface ErrorMessage {
  type: 'error';
  code: ErrorCode;
  message: string;
}

export interface PongMessage {
  type: 'pong';
  t: number;
  serverTime: number;
}

/** Sent to a viewer when the camera comes online / goes offline. */
export interface PeerStatusMessage {
  type: 'peer-status';
  /** Role of the peer whose status changed. */
  role: Role;
  online: boolean;
  /** clientId of the peer, when it is online. */
  peerId: string | null;
}

/** Sent to the camera when a viewer is ready to receive media. */
export interface ViewerJoinedMessage {
  type: 'viewer-joined';
  viewerId: string;
}

/** Sent to the camera when its viewer is gone. */
export interface ViewerLeftMessage {
  type: 'viewer-left';
  viewerId: string;
  reason: string;
}

/** Sent to the camera when a viewer asks for a (re)started stream. */
export interface StreamRequestedMessage {
  type: 'stream-requested';
  viewerId: string;
}

/** Sent to the viewer when the camera stops the stream. */
export interface StreamStoppedMessage {
  type: 'stream-stopped';
  reason: string;
}

export interface ServerSignalMessage {
  type: 'signal';
  /** clientId of the sender. */
  from: string;
  data: SignalPayload;
}

export type ServerMessage =
  | HelloOkMessage
  | ErrorMessage
  | PongMessage
  | PeerStatusMessage
  | ViewerJoinedMessage
  | ViewerLeftMessage
  | StreamRequestedMessage
  | StreamStoppedMessage
  | ServerSignalMessage;

// ---------------------------------------------------------------------------
// Runtime validation
// ---------------------------------------------------------------------------

const MAX_ID_LENGTH = 64;
// Supabase access JWTs include user claims and can exceed 512 characters.
// Keep this bounded well below MAX_MESSAGE_BYTES while allowing normal JWTs.
const MAX_TOKEN_LENGTH = 8_192;
const MAX_SDP_LENGTH = 200_000;
const MAX_CANDIDATE_LENGTH = 4_096;

const CAMERA_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function isValidCameraId(value: unknown): value is string {
  return typeof value === 'string' && CAMERA_ID_RE.test(value);
}

export function isRole(value: unknown): value is Role {
  return value === 'camera' || value === 'viewer';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH
  );
}

function isIceCandidate(value: unknown): value is IceCandidatePayload {
  if (!isRecord(value)) return false;
  if (typeof value.candidate !== 'string') return false;
  if (value.candidate.length > MAX_CANDIDATE_LENGTH) return false;
  if (value.sdpMid !== null && typeof value.sdpMid !== 'string') return false;
  if (
    value.sdpMLineIndex !== null &&
    (typeof value.sdpMLineIndex !== 'number' ||
      !Number.isInteger(value.sdpMLineIndex) ||
      value.sdpMLineIndex < 0)
  ) {
    return false;
  }
  if (
    value.usernameFragment !== undefined &&
    value.usernameFragment !== null &&
    typeof value.usernameFragment !== 'string'
  ) {
    return false;
  }
  return true;
}

export function isSignalPayload(value: unknown): value is SignalPayload {
  if (!isRecord(value)) return false;
  if (value.kind === 'offer' || value.kind === 'answer') {
    return typeof value.sdp === 'string' && value.sdp.length <= MAX_SDP_LENGTH;
  }
  if (value.kind === 'ice') {
    return isIceCandidate(value.candidate);
  }
  return false;
}

function isSignalMessage(value: Record<string, unknown>): boolean {
  return isId(value.to) && isSignalPayload(value.data);
}

export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > MAX_MESSAGE_BYTES) return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  switch (value.type) {
    case 'hello':
      if (
        typeof value.protocol !== 'number' ||
        !isRole(value.role) ||
        !isValidCameraId(value.cameraId) ||
        typeof value.token !== 'string' ||
        value.token.length === 0 ||
        value.token.length > MAX_TOKEN_LENGTH ||
        !isId(value.clientId)
      ) {
        return null;
      }
      return value as unknown as HelloMessage;

    case 'ping':
      if (typeof value.t !== 'number' || !Number.isFinite(value.t)) return null;
      return value as unknown as PingMessage;

    case 'request-stream':
      return { type: 'request-stream' };

    case 'stop-stream':
      return { type: 'stop-stream' };

    case 'bye':
      return { type: 'bye' };

    case 'signal':
      if (!isSignalMessage(value)) return null;
      return value as unknown as ClientSignalMessage;

    default:
      return null;
  }
}

export function isServerMessage(value: unknown): value is ServerMessage {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'hello-ok':
      return (
        value.protocol === PROTOCOL_VERSION &&
        isRole(value.role) &&
        typeof value.cameraId === 'string' &&
        isId(value.selfId) &&
        (value.peerId === null || isId(value.peerId)) &&
        typeof value.peerOnline === 'boolean' &&
        typeof value.serverTime === 'number'
      );
    case 'error':
      return typeof value.code === 'string' && typeof value.message === 'string';
    case 'pong':
      return typeof value.t === 'number' && typeof value.serverTime === 'number';
    case 'peer-status':
      return (
        isRole(value.role) &&
        typeof value.online === 'boolean' &&
        (value.peerId === null || isId(value.peerId))
      );
    case 'viewer-joined':
      return isId(value.viewerId);
    case 'viewer-left':
      return isId(value.viewerId) && typeof value.reason === 'string';
    case 'stream-requested':
      return isId(value.viewerId);
    case 'stream-stopped':
      return typeof value.reason === 'string';
    case 'signal':
      return isId(value.from) && isSignalPayload(value.data);
    default:
      return false;
  }
}

/** Constant-time-ish comparison for the shared auth token. */
export function tokensMatch(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}
