import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  jwtVerify,
  type JWTPayload,
} from 'jose';

import type { Env } from './env';
import { parseDeviceToken } from '../../shared/pairing';

/**
 * Thin Supabase client for the Worker. All calls use the service role key and
 * never leave the server.
 */

export interface DeviceRow {
  id: string;
  home_id: string;
  client_id: string;
  name: string;
  mode: 'camera' | 'viewer';
  registered_by: string | null;
  platform: string;
  camera_id: string | null;
  device_token_hash: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface PairingSessionRow {
  camera_owner_id: string | null;
  camera_owner_email: string | null;
  id: string;
  home_id: string | null;
  camera_device_id: string | null;
  camera_id: string;
  camera_name: string;
  camera_client_id: string;
  camera_secret_hash: string | null;
  token_hash: string;
  code_hash: string;
  status:
    | 'waiting'
    | 'pending-approval'
    | 'paired'
    | 'rejected'
    | 'cancelled'
    | 'expired';
  claimed_by: string | null;
  claimed_by_name: string | null;
  attempts: number;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface AuthUser {
  userId: string;
  email: string | null;
}

export type AuthContext =
  | { kind: 'user'; user: AuthUser }
  | { kind: 'camera'; device: DeviceRow };

export function supabaseConfigured(env: Env): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

function baseUrl(env: Env): string {
  return env.SUPABASE_URL.replace(/\/+$/, '');
}

function serviceHeaders(env: Env): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'content-type': 'application/json',
  };
}

// ---------------------------------------------------------------------------
// PostgREST helpers
// ---------------------------------------------------------------------------

async function rest<T>(
  env: Env,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  if (!supabaseConfigured(env)) {
    throw new Error('supabase is not configured');
  }
  const response = await fetch(`${baseUrl(env)}/rest/v1${path}`, {
    method: init.method ?? 'GET',
    headers: { ...serviceHeaders(env), ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new SupabaseError(response.status, text);
  }
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export class SupabaseError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`supabase ${status}: ${body.slice(0, 300)}`);
    this.name = 'SupabaseError';
  }
}

export function sbSelect<T>(
  env: Env,
  table: string,
  query: string,
): Promise<T> {
  return rest<T>(env, `/${table}${query ? `?${query}` : ''}`);
}

export async function sbSelectOne<T>(
  env: Env,
  table: string,
  query: string,
): Promise<T | null> {
  const rows = await sbSelect<T[]>(env, table, query);
  return rows[0] ?? null;
}

export function sbInsert<T>(
  env: Env,
  table: string,
  body: unknown,
  params = 'select=*',
): Promise<T> {
  return rest<T>(env, `/${table}?${params}`, {
    method: 'POST',
    body,
    headers: { prefer: 'return=representation' },
  });
}

export function sbPatch<T>(
  env: Env,
  table: string,
  query: string,
  body: unknown,
): Promise<T> {
  return rest<T>(env, `/${table}?${query}`, {
    method: 'PATCH',
    body,
    headers: { prefer: 'return=representation' },
  });
}

export function sbDelete(
  env: Env,
  table: string,
  query: string,
): Promise<unknown> {
  return rest(env, `/${table}?${query}`, { method: 'DELETE' });
}

export function sbRpc<T>(
  env: Env,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  return rest<T>(env, `/rpc/${fn}`, { method: 'POST', body: args });
}

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return toHex(digest);
}

export async function hmacHex(
  value: string,
  secret: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(value),
  );
  return toHex(signature);
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function jwksFor(env: Env) {
  const url =
    env.SUPABASE_JWKS_URL ??
    `${baseUrl(env)}/auth/v1/.well-known/jwks.json`;
  let jwks = jwksCache.get(url);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(url), {
      cacheMaxAge: 10 * 60_000,
      cooldownDuration: 30_000,
    });
    jwksCache.set(url, jwks);
  }
  return jwks;
}

/**
 * Validate a Supabase access token. Uses the project's JWKS (ES256/RS256) or
 * a legacy HS256 secret, with a `/auth/v1/user` fallback for projects whose
 * signing keys are not exposed.
 */
export async function verifyAccessToken(
  env: Env,
  token: string,
): Promise<AuthUser | null> {
  if (!supabaseConfigured(env) || !token) return null;

  try {
    const header = decodeProtectedHeader(token);
    let payload: JWTPayload | null = null;

    if (header.alg === 'HS256' && env.SUPABASE_JWT_SECRET) {
      const result = await jwtVerify(
        token,
        new TextEncoder().encode(env.SUPABASE_JWT_SECRET),
        {
          issuer: `${baseUrl(env)}/auth/v1`,
          audience: 'authenticated',
        },
      );
      payload = result.payload;
    } else if (header.alg !== 'HS256') {
      const result = await jwtVerify(token, jwksFor(env), {
        issuer: `${baseUrl(env)}/auth/v1`,
        audience: 'authenticated',
      });
      payload = result.payload;
    }

    if (payload?.sub) {
      return {
        userId: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : null,
      };
    }
  } catch {
    // Fall through to the user endpoint.
  }

  return verifyViaUserEndpoint(env, token);
}

async function verifyViaUserEndpoint(
  env: Env,
  token: string,
): Promise<AuthUser | null> {
  try {
    const response = await fetch(`${baseUrl(env)}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      id?: string;
      email?: string | null;
    };
    if (!body.id) return null;
    return { userId: body.id, email: body.email ?? null };
  } catch {
    return null;
  }
}

/** Resolve an Authorization header into a user or camera context. */
export async function authContext(
  request: Request,
  env: Env,
): Promise<AuthContext | null> {
  const token = bearerToken(request);
  if (!token) return null;

  if (token.startsWith('fvd_')) {
    const device = await findCameraByToken(env, token);
    return device ? { kind: 'camera', device } : null;
  }

  const user = await verifyAccessToken(env, token);
  return user ? { kind: 'user', user } : null;
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  return token || null;
}

export async function findCameraByToken(
  env: Env,
  token: string,
): Promise<DeviceRow | null> {
  const parsed = parseDeviceToken(token);
  if (!parsed) return null;
  const hash = await sha256Hex(parsed.secret);
  try {
    return await sbRpc<DeviceRow | null>(
      env,
      'camera_device_for_token',
      { p_device_id: parsed.deviceId, p_token_hash: hash },
    );
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export async function getUserEmail(
  env: Env,
  userId: string,
): Promise<string | null> {
  try {
    const response = await fetch(
      `${baseUrl(env)}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
      { headers: serviceHeaders(env) },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { email?: string | null };
    return body.email ?? null;
  } catch {
    return null;
  }
}

export async function deleteAuthUser(
  env: Env,
  userId: string,
): Promise<boolean> {
  try {
    const response = await fetch(
      `${baseUrl(env)}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
      { method: 'DELETE', headers: serviceHeaders(env) },
    );
    return response.ok;
  } catch {
    return false;
  }
}

export async function userHomeId(
  env: Env,
  userId: string,
): Promise<string | null> {
  const row = await sbSelectOne<{ home_id: string }>(
    env,
    'home_members',
    `select=home_id&user_id=eq.${encodeURIComponent(userId)}&order=created_at.asc&limit=1`,
  );
  return row?.home_id ?? null;
}

export function isHomeMember(
  env: Env,
  userId: string,
  homeId: string,
): Promise<boolean> {
  return sbSelectOne<{ home_id: string }>(
    env,
    'home_members',
    `select=home_id&home_id=eq.${encodeURIComponent(
      homeId,
    )}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  ).then((row) => row !== null);
}
