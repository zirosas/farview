export interface Env {
  /** WebRTC signaling room (one Durable Object per camera id). */
  ROOMS: DurableObjectNamespace;
  /** Supabase project URL, e.g. https://xxxx.supabase.co. */
  SUPABASE_URL: string;
  /** Service role key. Never exposed to clients. */
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** Anon key, used only for the auth token verification fallback. */
  SUPABASE_ANON_KEY?: string;
  /** Legacy Supabase JWT secret (HS256 projects). */
  SUPABASE_JWT_SECRET?: string;
  /** Optional JWKS override for asymmetric signing keys. */
  SUPABASE_JWKS_URL?: string;
  /** Optional dedicated secret for pairing code hashing. */
  PAIRING_SECRET?: string;
  /** Close sockets that have been silent for this long. Default 30000. */
  HEARTBEAT_TIMEOUT_MS?: string;
  /** Maximum viewer session lifetime in ms. 0 disables. Default 1800000. */
  SESSION_MAX_MS?: string;
  /** Comma-separated TURN URLs handed to authenticated clients. */
  TURN_URLS?: string;
  /** coturn `static-auth-secret` used to sign short-lived credentials. */
  TURN_SHARED_SECRET?: string;
  /**
   * Cloudflare Realtime TURN key id. When set with TURN_KEY_API_TOKEN, the
   * Worker asks Cloudflare for short-lived credentials instead of signing
   * coturn credentials locally.
   */
  TURN_KEY_ID?: string;
  /** Cloudflare TURN key secret. Server-only; never ship it in the app. */
  TURN_KEY_API_TOKEN?: string;
  /** Legacy alias for TURN_KEY_API_TOKEN. */
  TURN_API_TOKEN?: string;
  /** TURN credential lifetime in seconds. Default 600, clamped 60–3600. */
  TURN_TTL_SECONDS?: string;
}

export function parseDuration(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}
