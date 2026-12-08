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

const CLOUDFLARE_TURN_ENDPOINT =
  'https://rtc.live.cloudflare.com/v1/turn/keys';

interface CloudflareIceServer {
  urls?: string | string[];
  username?: string;
  credential?: string;
}

interface CloudflareTurnResponse {
  iceServers?: CloudflareIceServer | CloudflareIceServer[];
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

/**
 * Pick the relay entry out of a Cloudflare TURN response.
 *
 * `generate-ice-servers` returns an array that mixes a STUN-only entry with a
 * credentialed TURN entry. The app expects a single credentialed entry, so
 * drop STUN-only entries and port 53 (blocked by browsers/mobile WebRTC).
 */
export function pickCloudflareTurnServer(
  body: CloudflareTurnResponse,
): { urls: string[]; username: string; credential: string } | null {
  const servers = Array.isArray(body.iceServers)
    ? body.iceServers
    : body.iceServers
      ? [body.iceServers]
      : [];

  for (const server of servers) {
    if (!server?.username || !server?.credential) continue;
    const raw = Array.isArray(server.urls)
      ? server.urls
      : typeof server.urls === 'string'
        ? [server.urls]
        : [];
    const urls = raw
      .map((url) => url.trim())
      .filter((url) => /^turns?:/i.test(url))
      .filter((url) => !/:53(?:\?|$)/.test(url));
    if (urls.length > 0) {
      return { urls, username: server.username, credential: server.credential };
    }
  }
  return null;
}

/**
 * Ask Cloudflare Realtime for short-lived TURN credentials.
 *
 * The TURN key stays on the Worker; clients only ever receive credentials
 * that expire after `ttlSeconds`.
 */
export async function generateCloudflareTurn(
  fetchImpl: typeof fetch,
  keyId: string,
  apiToken: string,
  ttlSeconds: number,
  now = Date.now(),
): Promise<TurnCredentials> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  let response: Response;
  try {
    response = await fetchImpl(
      `${CLOUDFLARE_TURN_ENDPOINT}/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ttl: ttlSeconds }),
        signal: controller.signal,
      },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(`TURN credential request failed (HTTP ${response.status})`);
  }

  const server = pickCloudflareTurnServer(
    (await response.json()) as CloudflareTurnResponse,
  );
  if (!server) {
    throw new Error('TURN credentials response was incomplete');
  }

  return { ...server, expiresAt: now + ttlSeconds * 1000 };
}

function cloudflareToken(env: Env): string | undefined {
  return env.TURN_KEY_API_TOKEN ?? env.TURN_API_TOKEN;
}

function cloudflareConfigured(env: Env): boolean {
  return Boolean(env.TURN_KEY_ID && cloudflareToken(env));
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
  const useCloudflare = cloudflareConfigured(env);
  if (!useCloudflare && (!env.TURN_SHARED_SECRET || urls.length === 0)) {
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
    const ttl = turnTtlSeconds(env);
    const credentials = useCloudflare
      ? await generateCloudflareTurn(
          fetch,
          env.TURN_KEY_ID!,
          cloudflareToken(env)!,
          ttl,
        )
      : await buildTurnCredentials(
          env.TURN_SHARED_SECRET!,
          urls,
          ttl,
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
