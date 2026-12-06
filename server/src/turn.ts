import type { Env } from './env';
import { parseDuration } from './env';
import {
  authContext,
  sbRpc,
  supabaseConfigured,
  type AuthContext,
} from './supabase';

/**
 * Short-lived TURN credentials.
 *
 * The app never ships a long-lived TURN username/password. Instead it asks this
 * endpoint for coturn REST-API credentials:
 *
 *   username   = "<unix expiry>:<random id>"
 *   credential = base64(HMAC-SHA1(shared secret, username))
 *
 * The TURN server must be configured with the same shared secret
 * (`use-auth-secret` + `static-auth-secret` in coturn). Credentials expire on
 * their own, so a leaked bundle or log cannot be used to relay traffic forever.
 */

const DEFAULT_TTL_SECONDS = 600;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 3_600;

/** Fixed-window limit per account/device. */
const TURN_RATE_LIMIT = { windowSeconds: 3_600, max: 120 } as const;

export interface TurnCredentials {
  urls: string[];
  username: string;
  credential: string;
  expiresAt: number;
}

export function parseTurnUrls(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function hmacBase64(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(value),
  );
  let binary = '';
  for (const byte of new Uint8Array(signature)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function turnTtlSeconds(env: Env): number {
  const parsed = parseDuration(
    env.TURN_TTL_SECONDS,
    DEFAULT_TTL_SECONDS,
  );
  return Math.min(MAX_TTL_SECONDS, Math.max(MIN_TTL_SECONDS, parsed));
}

export async function buildTurnCredentials(
  secret: string,
  urls: string[],
  ttlSeconds: number,
  now = Date.now(),
): Promise<TurnCredentials> {
  const expiresAtSeconds = Math.floor(now / 1000) + ttlSeconds;
  const username = `${expiresAtSeconds}:${randomId()}`;
  return {
    urls,
    username,
    credential: await hmacBase64(secret, username),
    expiresAt: expiresAtSeconds * 1000,
  };
}

function json(
  value: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

async function rateLimit(
  env: Env,
  auth: AuthContext,
): Promise<boolean> {
  const key =
    auth.kind === 'user'
      ? `turn:user:${auth.user.userId}`
      : `turn:camera:${auth.device.id}`;
  return sbRpc<boolean>(env, 'bump_rate_limit', {
    p_key: key,
    p_window_seconds: TURN_RATE_LIMIT.windowSeconds,
    p_limit: TURN_RATE_LIMIT.max,
  });
}

export async function handleTurnRoute(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json(
      { error: 'method-not-allowed', code: 'invalid-request' },
      405,
      { allow: 'GET, POST' },
    );
  }

  if (!supabaseConfigured(env)) {
    return json({ error: 'auth unavailable', code: 'unavailable' }, 503);
  }

  const auth = await authContext(request, env);
  if (!auth) {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const urls = parseTurnUrls(env.TURN_URLS);
  if (!env.TURN_SHARED_SECRET || urls.length === 0) {
    return json(
      { error: 'turn-unavailable', code: 'turn-unavailable' },
      503,
    );
  }

  try {
    if (!(await rateLimit(env, auth))) {
      return json({ error: 'rate-limited', code: 'rate-limited' }, 429);
    }
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }

  try {
    const credentials = await buildTurnCredentials(
      env.TURN_SHARED_SECRET,
      urls,
      turnTtlSeconds(env),
    );
    return json(
      {
        iceServers: [
          {
            urls: credentials.urls,
            username: credentials.username,
            credential: credentials.credential,
          },
        ],
        expiresAt: credentials.expiresAt,
      },
      200,
    );
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }
}
