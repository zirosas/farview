import Constants from 'expo-constants';

/** Version shown in the UI. Source of truth: app.json → expo.version. */
export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';

/** Public source repository for FarView and its license notices. */
export const SOURCE_CODE_URL = 'https://github.com/zirosas/farview';

/**
 * Runtime environment. Release bundles default to `production`; development
 * builds default to `development`. Set `EXPO_PUBLIC_APP_ENV` to override.
 *
 * Production mode bakes the service URL into the app, rejects cleartext
 * signaling URLs, hides developer connection/TURN credential editing, and never
 * uses TURN credentials embedded with `EXPO_PUBLIC_*`.
 */
export const APP_ENV: 'development' | 'production' =
  process.env.EXPO_PUBLIC_APP_ENV?.trim() === 'development' ||
  process.env.EXPO_PUBLIC_APP_ENV?.trim() === 'production'
    ? (process.env.EXPO_PUBLIC_APP_ENV!.trim() as 'development' | 'production')
    : typeof __DEV__ !== 'undefined' && __DEV__
      ? 'development'
      : 'production';

export const IS_PRODUCTION = APP_ENV === 'production';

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
  /**
   * How long an ICE 'failed' state may persist before we declare the session
   * failed. Cellular networks can transiently fail checks while a relay
   * candidate comes up; tearing down immediately turns that into a
   * connect/disconnect loop.
   */
  iceFailureGraceMs: 4_000,
  /** Delay before re-acquiring the camera after a failed session. */
  sessionRestartDelayMs: 1_200,
  /** Upper bound for the exponential retry backoff after repeated failures. */
  sessionRestartMaxDelayMs: 15_000,
  /** Refresh TURN credentials well before they expire. */
  turnRefreshMs: 4 * 60_000,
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

/**
 * Google OAuth client identifiers (public values only; never a client secret).
 *
 * `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is the audience of the Google ID token
 * used by native Google Sign-In (`signInWithIdToken`). It must match the
 * Web-application OAuth client configured in Google Cloud Console and in the
 * Supabase dashboard. The Android/iOS client IDs are resolved automatically by
 * the native SDKs from package name + SHA-1 (Android) or bundle ID (iOS) and
 * are never read by the app.
 */
export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';

export const GOOGLE_IOS_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() ?? '';

export const GOOGLE_SIGNIN_CONFIGURED = Boolean(GOOGLE_WEB_CLIENT_ID);

export const DEFAULT_STUN_FROM_ENV =
  process.env.EXPO_PUBLIC_STUN_URLS?.trim() || DEFAULT_STUN_URLS;

export const DEFAULT_TURN_URL = IS_PRODUCTION
  ? ''
  : process.env.EXPO_PUBLIC_TURN_URL?.trim() ?? '';

export const DEFAULT_TURN_USERNAME = IS_PRODUCTION
  ? ''
  : process.env.EXPO_PUBLIC_TURN_USERNAME?.trim() ?? '';

export const DEFAULT_TURN_CREDENTIAL = IS_PRODUCTION
  ? ''
  : process.env.EXPO_PUBLIC_TURN_CREDENTIAL?.trim() ?? '';

export const DEFAULT_FORCE_RELAY =
  !IS_PRODUCTION && process.env.EXPO_PUBLIC_FORCE_RELAY === 'true';

/**
 * Static TURN credentials are a development convenience only. Production uses
 * the Worker's short-lived credential endpoint unless this is explicitly
 * enabled (for example, a controlled enterprise deployment).
 */
export const ALLOW_STATIC_TURN =
  !IS_PRODUCTION || process.env.EXPO_PUBLIC_ALLOW_STATIC_TURN === 'true';

/** Worker endpoint that issues short-lived TURN credentials. */
export const TURN_CREDENTIALS_PATH = '/turn-credentials';

/**
 * Public URLs shown in Settings. Point these at the deployed `site/` pages
 * before publishing to Google Play.
 */
export const PRIVACY_POLICY_URL =
  process.env.EXPO_PUBLIC_PRIVACY_URL?.trim() ||
  'https://zirosas.github.io/farview/privacy.html';

export const ACCOUNT_DELETION_URL =
  process.env.EXPO_PUBLIC_DELETE_ACCOUNT_URL?.trim() ||
  'https://zirosas.github.io/farview/delete-account.html';

export const SUPPORT_EMAIL =
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || 'zirosas@gmail.com';
