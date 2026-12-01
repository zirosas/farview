export const APP_VERSION = '0.1.0';

/** Default video profile. */
export const VIDEO = {
  width: 1280,
  height: 720,
  frameRate: 15,
  maxBitrate: 500_000,
} as const;

export const TIMING = {
  /** Client heartbeat interval. */
  heartbeatMs: 8_000,
  /** Force a reconnect when no server frame arrives for this long. */
  watchdogMs: 25_000,
  /** Wait this long for hello-ok before retrying. */
  helloTimeoutMs: 8_000,
  reconnectMinMs: 1_000,
  reconnectMaxMs: 10_000,
  /** How long a WebRTC 'disconnected' state may persist before restarting. */
  iceDisconnectGraceMs: 8_000,
  /** Delay before re-acquiring the camera after a failed session. */
  sessionRestartDelayMs: 1_200,
} as const;

export const DEFAULT_STUN_URLS =
  'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302';

export const DEFAULT_SIGNALING_URL =
  process.env.EXPO_PUBLIC_SIGNALING_URL?.trim() ?? '';

/** Supabase project (public values only). */
export const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';

export const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

export const SUPABASE_CONFIGURED = Boolean(
  SUPABASE_URL && SUPABASE_ANON_KEY,
);

export const DEFAULT_STUN_FROM_ENV =
  process.env.EXPO_PUBLIC_STUN_URLS?.trim() || DEFAULT_STUN_URLS;

export const DEFAULT_TURN_URL =
  process.env.EXPO_PUBLIC_TURN_URL?.trim() ?? '';

export const DEFAULT_TURN_USERNAME =
  process.env.EXPO_PUBLIC_TURN_USERNAME?.trim() ?? '';

export const DEFAULT_TURN_CREDENTIAL =
  process.env.EXPO_PUBLIC_TURN_CREDENTIAL?.trim() ?? '';

export const DEFAULT_FORCE_RELAY =
  process.env.EXPO_PUBLIC_FORCE_RELAY === 'true';
