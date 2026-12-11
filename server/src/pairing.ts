import {
  PAIRING_MAX_ATTEMPTS,
  PAIRING_OPEN_RATE_LIMIT,
  PAIRING_SESSION_TTL_MS,
  isValidCameraId,
  isValidDeviceId,
  isValidPairingCode,
  isValidPairingToken,
  type ApproveSessionResponse,
  type CreateSessionResponse,
  type DeviceRecord,
  type ListDevicesResponse,
  type PairedCamera,
  type PairingSessionView,
  type RegisterDeviceResponse,
} from '../../shared/pairing';
import type { Env } from './env';
import {
  authContext,
  bearerToken,
  findCameraByToken,
  sbDelete,
  sbInsert,
  sbPatch,
  sbRpc,
  sbSelect,
  sbSelectOne,
  sha256Hex,
  hmacHex,
  supabaseConfigured,
  userHomeId,
  isHomeMember,
  deleteAuthUser,
  type AuthContext,
  type DeviceRow,
  type PairingSessionRow,
} from './supabase';

/**
 * Device pairing + device management API.
 *
 * Pairing state lives in Supabase PostgreSQL. Camera devices authenticate with
 * a device token issued at first pairing; viewers use their Supabase access
 * token. All database writes use the service role.
 */

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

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

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(): string {
  return base64url(randomBytes(24));
}

function randomSecret(): string {
  return base64url(randomBytes(24));
}

function randomCode(): string {
  const value = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
  return value.toString().padStart(6, '0');
}

export function randomCameraId(): string {
  const bytes = randomBytes(8);
  let suffix = '';
  for (const byte of bytes) suffix += (byte % 36).toString(36);
  return `cam-${suffix}`;
}

export function formatDeviceToken(deviceId: string, secret: string): string {
  return `fvd_${deviceId}.${secret}`;
}

function pairingSecret(env: Env): string {
  return env.PAIRING_SECRET ?? env.SUPABASE_SERVICE_ROLE_KEY;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toDeviceRecord(row: DeviceRow, online: boolean): DeviceRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    mode: row.mode,
    platform: row.platform,
    cameraId: row.camera_id,
    online,
    lastSeenAt: row.last_seen_at ? Date.parse(row.last_seen_at) : null,
    createdAt: Date.parse(row.created_at),
  };
}

function toSessionView(row: PairingSessionRow): PairingSessionView {
  return {
    id: row.id,
    status: row.status === 'expired' ? 'expired' : row.status,
    expiresAt: Date.parse(row.expires_at),
    createdAt: Date.parse(row.created_at),
    ownerEmail: row.camera_owner_email,
    requestedBy: row.claimed_by,
    requestedViewerName: row.claimed_by_name,
    cameraId: row.camera_id,
    cameraDeviceId: row.camera_device_id,
    cameraDeviceName: row.camera_name || null,
  };
}

function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

async function rateLimitOpen(env: Env, request: Request): Promise<boolean> {
  try {
    return await sbRpc<boolean>(env, 'bump_rate_limit', {
      p_key: `pairing-open:${clientIp(request)}`,
      p_window_seconds: Math.floor(PAIRING_OPEN_RATE_LIMIT.windowMs / 1000),
      p_limit: PAIRING_OPEN_RATE_LIMIT.max,
    });
  } catch {
    return false;
  }
}

function errorBody(
  code: string,
  message?: string,
): Response {
  return json({ error: code, code, message }, code === 'rate-limited' ? 429 : 400);
}

function mapSessionResult(result: string): {
  status: number;
  error?: string;
} {
  switch (result) {
    case 'ok':
      return { status: 200 };
    case 'not-found':
      return { status: 404, error: 'not-found' };
    case 'expired':
      return { status: 410, error: 'expired' };
    case 'already-claimed':
      return { status: 409, error: 'already-claimed' };
    case 'max-attempts':
      return { status: 429, error: 'max-attempts' };
    case 'rate-limited':
      return { status: 429, error: 'rate-limited' };
    case 'no-home':
      return { status: 409, error: 'no-home' };
    case 'account-mismatch':
      return { status: 403, error: 'account-mismatch' };
    case 'forbidden':
      return { status: 403, error: 'forbidden' };
    case 'invalid-state':
      return { status: 409, error: 'invalid-state' };
    default:
      return { status: 500, error: 'unavailable' };
  }
}

async function roomOnline(env: Env, cameraId: string | null): Promise<boolean> {
  if (!cameraId) return false;
  try {
    const id = env.ROOMS.idFromName(cameraId);
    const response = await env.ROOMS.get(id).fetch(
      `https://room.do/?cameraId=${encodeURIComponent(cameraId)}`,
    );
    if (!response.ok) return false;
    const body = (await response.json()) as { cameraOnline?: boolean };
    return body.cameraOnline === true;
  } catch {
    return false;
  }
}

async function closeRoom(env: Env, cameraId: string): Promise<void> {
  try {
    const id = env.ROOMS.idFromName(cameraId);
    await env.ROOMS.get(id).fetch('https://room.do/revoke', {
      method: 'POST',
    });
  } catch {
    // Best effort: credential deletion already blocks new connections.
  }
}

async function readJson(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const value = await request.json();
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function platformOf(request: Request, fallback?: unknown): string {
  const value = request.headers.get('x-device-platform') ??
    (typeof fallback === 'string' ? fallback : '');
  return value.trim().slice(0, 40);
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

async function createSession(
  env: Env,
  options: {
    ownerId: string;
    ownerEmail: string | null;
    cameraId: string;
    cameraClientId: string;
    cameraName: string;
    cameraSecretHash: string | null;
    homeId: string | null;
    cameraDeviceId: string | null;
  },
): Promise<Response> {
  const token = randomToken();
  const code = randomCode();
  const tokenHash = await sha256Hex(token);
  const codeHash = await hmacHex(code, pairingSecret(env));
  const expiresAt = new Date(Date.now() + PAIRING_SESSION_TTL_MS).toISOString();

  const row = await sbRpc<PairingSessionRow>(env, 'pairing_open', {
    p_camera_owner_id: options.ownerId,
    p_camera_owner_email: options.ownerEmail,
    p_camera_id: options.cameraId,
    p_camera_client_id: options.cameraClientId,
    p_camera_name: options.cameraName,
    p_camera_secret_hash: options.cameraSecretHash,
    p_token_hash: tokenHash,
    p_code_hash: codeHash,
    p_expires_at: expiresAt,
    p_home_id: options.homeId,
    p_camera_device_id: options.cameraDeviceId,
  });

  // `pairing_open` returns the table row (object) or a single-element array
  // depending on the PostgREST version.
  const sessionRow = (Array.isArray(row) ? row[0] : row) as PairingSessionRow;

  const body: CreateSessionResponse = {
    session: toSessionView(sessionRow),
    token,
    code,
  };
  return json(body, 201);
}

async function handleOpen(request: Request, env: Env): Promise<Response> {
  const auth = await authContext(request, env);
  if (auth?.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }
  if (!(await rateLimitOpen(env, request))) {
    return json(
      { error: 'rate-limited', code: 'rate-limited' },
      429,
    );
  }

  const body = await readJson(request);
  if (!body) return errorBody('invalid-request');

  const cameraId = body.cameraId;
  const clientId = body.clientId;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 64) : '';
  const cameraSecret = body.cameraSecret;

  if (
    !isValidCameraId(cameraId) ||
    !isValidDeviceId(clientId) ||
    !name ||
    typeof cameraSecret !== 'string' ||
    cameraSecret.length < 20
  ) {
    return errorBody('invalid-request');
  }

  const cameraSecretHash = await sha256Hex(cameraSecret);
  try {
    return await createSession(env, {
      ownerId: auth.user.userId,
      ownerEmail: auth.user.email,
      cameraId,
      cameraClientId: clientId,
      cameraName: name,
      cameraSecretHash,
      homeId: null,
      cameraDeviceId: null,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('camera-id-in-use')) {
      return json({ error: 'camera-id-in-use', code: 'camera-id-in-use' }, 409);
    }
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }
}

async function handleCreateSession(
  request: Request,
  env: Env,
  auth: AuthContext,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }
  const device = await findCameraByToken(env, request.headers.get('x-camera-token') ?? '');
  if (!device) return json({ error: 'device-revoked', code: 'device-revoked' }, 401);
  if (device.registered_by !== auth.user.userId) {
    return json({ error: 'account-mismatch', code: 'account-mismatch', message: 'Sign in with the account that registered this camera. Remove the camera before changing accounts.' }, 403);
  }
  if (!device.camera_id) {
    return json({ error: 'invalid-state', code: 'invalid-state' }, 409);
  }

  try {
    return await createSession(env, {
      ownerId: auth.user.userId,
      ownerEmail: auth.user.email,
      cameraId: device.camera_id,
      cameraClientId: device.client_id,
      cameraName: device.name,
      cameraSecretHash: null,
      homeId: device.home_id,
      cameraDeviceId: device.id,
    });
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }
}

// ---------------------------------------------------------------------------
// Claim
// ---------------------------------------------------------------------------

async function handleClaim(
  request: Request,
  env: Env,
  auth: AuthContext,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const body = await readJson(request);
  if (!body) return errorBody('invalid-request');

  const token = body.token;
  const code = body.code;
  const viewerName =
    typeof body.viewerName === 'string'
      ? body.viewerName.trim().slice(0, 64)
      : 'Viewer';

  const hasToken = isValidPairingToken(token);
  const hasCode = isValidPairingCode(code);
  if (!hasToken && !hasCode) return errorBody('invalid-request');

  const tokenHash = hasToken
    ? await sha256Hex(token)
    : 'token-not-provided';
  const codeHash = hasCode
    ? await hmacHex(code, pairingSecret(env))
    : 'code-not-provided';

  let rows: Array<{ result: string; session: PairingSessionRow | null }>;
  try {
    rows = await sbRpc(env, 'pairing_claim', {
      p_token_hash: tokenHash,
      p_code_hash: codeHash,
      p_user_id: auth.user.userId,
      p_viewer_name: viewerName,
    });
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }

  const row = rows[0];
  const mapped = mapSessionResult(row?.result ?? 'unavailable');
  if (mapped.error) {
    return json(
      { error: mapped.error, code: mapped.error, session: row?.session?.camera_owner_id === auth.user.userId ? toSessionView(row.session) : undefined },
      mapped.status,
    );
  }

  return json({ session: toSessionView(row!.session!) }, 200);
}

// ---------------------------------------------------------------------------
// Session polling / decisions
// ---------------------------------------------------------------------------

async function loadSession(
  env: Env,
  sessionId: string,
): Promise<PairingSessionRow | null> {
  return sbSelectOne<PairingSessionRow>(
    env,
    'pairing_sessions',
    `select=*&id=eq.${encodeURIComponent(sessionId)}&limit=1`,
  );
}

/**
 * Authorize access to a pairing session as its camera (secret or device
 * token) or as the viewer that claimed it.
 */
async function authorizeSession(
  request: Request,
  env: Env,
  row: PairingSessionRow,
  allowViewer: boolean,
): Promise<AuthContext | 'camera-secret' | 'viewer' | null> {
  const auth = await authContext(request, env);
  // Pairing always needs the account as well as proof of camera possession.
  // Device tokens alone remain sufficient only for normal camera operation.
  if (auth?.kind !== 'user' || !row.camera_owner_id) return null;
  if (auth.user.userId === row.camera_owner_id) {
    if (row.camera_device_id) {
      const device = await findCameraByToken(env, request.headers.get('x-camera-token') ?? '');
      if (device?.id === row.camera_device_id && device.registered_by === auth.user.userId) {
        return { kind: 'camera', device };
      }
    } else {
      const secret = request.headers.get('x-camera-secret');
      if (secret && row.camera_secret_hash &&
          constantTimeEqual(await sha256Hex(secret), row.camera_secret_hash)) {
        return 'camera-secret';
      }
    }
  }
  if (allowViewer && row.claimed_by === auth.user.userId) return 'viewer';

  return null;
}

async function handleGetSession(
  request: Request,
  env: Env,
  sessionId: string,
): Promise<Response> {
  const row = await loadSession(env, sessionId);
  if (!row) return json({ error: 'not-found', code: 'not-found' }, 404);

  const actor = await authorizeSession(request, env, row, true);
  if (!actor) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);

  if (row.status === 'waiting' || row.status === 'pending-approval') {
    if (Date.parse(row.expires_at) <= Date.now()) {
      await sbPatch(env, 'pairing_sessions', `id=eq.${row.id}`, {
        status: 'expired',
      });
      row.status = 'expired';
    }
  }

  if (actor !== 'viewer' && actor !== 'camera-secret' && actor.kind === 'camera') {
    await sbPatch(env, 'devices', `id=eq.${actor.device.id}`, {
      last_seen_at: new Date().toISOString(),
    });
  }

  return json({ session: toSessionView(row) }, 200);
}

async function handleApprove(
  request: Request,
  env: Env,
  sessionId: string,
): Promise<Response> {
  const requestBody = await readJson(request);
  if (!requestBody) return errorBody('invalid-request');
  const row = await loadSession(env, sessionId);
  if (!row) return json({ error: 'not-found', code: 'not-found' }, 404);

  const actor = await authorizeSession(request, env, row, false);
  if (!actor) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);

  // Only the camera may approve.
  const cameraDevice =
    actor === 'camera-secret'
      ? null
      : actor === 'viewer'
        ? null
        : actor.kind === 'camera'
          ? actor.device
          : null;
  if (!cameraDevice && actor !== 'camera-secret') {
    return json({ error: 'forbidden', code: 'forbidden' }, 403);
  }

  if (!supabaseConfigured(env)) {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }

  const newSecret = randomSecret();
  const tokenHash = cameraDevice ? null : await sha256Hex(newSecret);

  let rows: Array<{
    result: string;
    session: PairingSessionRow | null;
    device: DeviceRow | null;
    issued_token: boolean;
  }>;
  try {
    rows = await sbRpc(env, 'pairing_approve', {
      p_session_id: sessionId,
      p_device_token_hash: tokenHash,
      p_platform: platformOf(request, requestBody.platform),
      p_camera_name: null,
    });
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }

  const result = rows[0];
  const mapped = mapSessionResult(result?.result ?? 'unavailable');
  if (mapped.error || !result?.session || !result.device) {
    return json(
      { error: mapped.error ?? 'unavailable', code: mapped.error ?? 'unavailable' },
      mapped.status,
    );
  }

  let deviceToken: string | undefined;
  if (result.issued_token && !cameraDevice) {
    deviceToken = formatDeviceToken(result.device.id, newSecret);
  }

  const body: ApproveSessionResponse = {
    session: toSessionView(result.session),
    device: toDeviceRecord(result.device, true),
    deviceToken,
  };
  return json(body, 200);
}

async function handleReject(
  request: Request,
  env: Env,
  sessionId: string,
  status: 'rejected' | 'cancelled',
): Promise<Response> {
  const row = await loadSession(env, sessionId);
  if (!row) return json({ error: 'not-found', code: 'not-found' }, 404);

  const actor = await authorizeSession(request, env, row, true);
  if (!actor) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);

  if (status === 'rejected' && actor === 'viewer') {
    return json({ error: 'forbidden', code: 'forbidden' }, 403);
  }
  if (status === 'cancelled' && actor === 'viewer' && row.status !== 'pending-approval') {
    return json({ error: 'invalid-state', code: 'invalid-state' }, 409);
  }

  try {
    const updated = await sbRpc<PairingSessionRow | null>(
      env,
      'pairing_reject',
      { p_session_id: sessionId, p_status: status },
    );
    const updatedRow = (Array.isArray(updated) ? updated[0] : updated) as
      | PairingSessionRow
      | null;
    return json(
      {
        session: updatedRow ? toSessionView(updatedRow) : toSessionView(row),
      },
      200,
    );
  } catch {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }
}

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------

async function handleRegisterDevice(
  request: Request,
  env: Env,
  auth: AuthContext,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const body = await readJson(request);
  if (!body) return errorBody('invalid-request');

  const clientId = body.clientId;
  const name =
    typeof body.name === 'string' ? body.name.trim().slice(0, 64) : '';
  if (!isValidDeviceId(clientId) || !name) {
    return errorBody('invalid-request');
  }

  const homeId = await userHomeId(env, auth.user.userId);
  if (!homeId) return json({ error: 'no-home', code: 'no-home' }, 409);

  const revoked = await sbSelectOne<{ client_id: string }>(
    env,
    'revoked_viewer_ids',
    `select=client_id&home_id=eq.${homeId}&client_id=eq.${encodeURIComponent(clientId)}&limit=1`,
  );
  if (revoked) {
    return json({ error: 'device-revoked', code: 'device-revoked' }, 403);
  }

  const platform = platformOf(request, body.platform);
  const now = new Date().toISOString();

  const existing = await sbSelectOne<DeviceRow>(
    env,
    'devices',
    `select=*&home_id=eq.${homeId}&client_id=eq.${encodeURIComponent(
      clientId,
    )}&mode=eq.viewer&limit=1`,
  );

  let device: DeviceRow;
  if (existing) {
    if (existing.registered_by && existing.registered_by !== auth.user.userId) {
      return json({ error: 'forbidden', code: 'forbidden' }, 403);
    }
    device = await sbPatch<DeviceRow>(env, 'devices', `id=eq.${existing.id}`, {
      name,
      platform: platform || existing.platform,
      last_seen_at: now,
      registered_by: auth.user.userId,
    }).then((rows) => (Array.isArray(rows) ? rows[0]! : rows));
  } else {
    const inserted = await sbInsert<DeviceRow>(
      env,
      'devices',
      {
        home_id: homeId,
        client_id: clientId,
        name,
        mode: 'viewer',
        registered_by: auth.user.userId,
        platform,
        last_seen_at: now,
      },
      'select=*',
    );
    device = Array.isArray(inserted) ? inserted[0]! : inserted;
  }

  const response: RegisterDeviceResponse = {
    device: toDeviceRecord(device, true),
  };
  return json(response, 200);
}

async function handleListDevices(
  request: Request,
  env: Env,
  auth: AuthContext,
  search: URLSearchParams,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const homeId = await userHomeId(env, auth.user.userId);
  if (!homeId) return json({ error: 'no-home', code: 'no-home' }, 409);

  // Viewer heartbeat (used for the device list's online indicator).
  const clientId = search.get('clientId');
  if (clientId && isValidDeviceId(clientId)) {
    await sbPatch(
      env,
      'devices',
      `home_id=eq.${homeId}&client_id=eq.${encodeURIComponent(
        clientId,
      )}&mode=eq.viewer`,
      { last_seen_at: new Date().toISOString() },
    ).catch(() => undefined);
  }

  const rows = await sbSelect<DeviceRow[]>(
    env,
    'devices',
    `select=*&home_id=eq.${homeId}&order=created_at.asc`,
  );

  const cameras: PairedCamera[] = [];
  const devices: DeviceRecord[] = [];

  await Promise.all(
    rows.map(async (row) => {
      if (row.mode === 'camera') {
        const online = await roomOnline(env, row.camera_id);
        devices.push(toDeviceRecord(row, online));
        if (row.camera_id) {
          cameras.push({
            pairingId: row.id,
            cameraDeviceId: row.id,
            cameraId: row.camera_id,
            name: row.name,
            online,
            pairedAt: Date.parse(row.created_at),
          });
        }
      } else {
        const online =
          row.last_seen_at !== null &&
          Date.now() - Date.parse(row.last_seen_at) < 90_000;
        devices.push(toDeviceRecord(row, online));
      }
    }),
  );

  devices.sort((a, b) => a.createdAt - b.createdAt);
  cameras.sort((a, b) => a.pairedAt - b.pairedAt);

  const body: ListDevicesResponse = { devices, cameras };
  return json(body, 200);
}

async function loadDevice(
  env: Env,
  deviceId: string,
): Promise<DeviceRow | null> {
  return sbSelectOne<DeviceRow>(
    env,
    'devices',
    `select=*&id=eq.${encodeURIComponent(deviceId)}&limit=1`,
  );
}

async function handleRenameDevice(
  request: Request,
  env: Env,
  auth: AuthContext,
  deviceId: string,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const row = await loadDevice(env, deviceId);
  if (!row) return json({ error: 'not-found', code: 'not-found' }, 404);
  if (!(await isHomeMember(env, auth.user.userId, row.home_id))) {
    return json({ error: 'forbidden', code: 'forbidden' }, 403);
  }

  const body = await readJson(request);
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 64) : '';
  if (!name) return errorBody('invalid-request');

  const updated = await sbPatch<DeviceRow>(env, 'devices', `id=eq.${row.id}`, {
    name,
  });
  const next = Array.isArray(updated) ? updated[0]! : updated;
  return json(
    { device: toDeviceRecord(next, await roomOnline(env, next.camera_id)) },
    200,
  );
}

async function handleDeleteDevice(
  request: Request,
  env: Env,
  auth: AuthContext,
  deviceId: string,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const row = await loadDevice(env, deviceId);
  if (!row) return json({ error: 'not-found', code: 'not-found' }, 404);
  if (!(await isHomeMember(env, auth.user.userId, row.home_id))) {
    return json({ error: 'forbidden', code: 'forbidden' }, 403);
  }

  if (row.mode === 'viewer') {
    await sbInsert(env, 'revoked_viewer_ids', {
      home_id: row.home_id,
      client_id: row.client_id,
    }, 'on_conflict=home_id,client_id');
  }
  await sbDelete(env, 'devices', `id=eq.${row.id}`);
  if (row.mode === 'camera' && row.camera_id) {
    await closeRoom(env, row.camera_id);
  }

  // Revoke every pending session for a removed camera.
  if (row.mode === 'camera') {
    await sbPatch(
      env,
      'pairing_sessions',
      `camera_device_id=eq.${row.id}&status=in.(waiting,pending-approval)`,
      { status: 'cancelled' },
    ).catch(() => undefined);
  } else {
    const cameras = await sbSelect<Array<{ camera_id: string | null }>>(
      env,
      'devices',
      `select=camera_id&home_id=eq.${row.home_id}&mode=eq.camera`,
    );
    await Promise.all(cameras.map(async ({ camera_id }) => {
      if (!camera_id) return;
      const room = env.ROOMS.get(env.ROOMS.idFromName(camera_id));
      await room.fetch(
        `https://room.do/revoke-viewer?deviceId=${encodeURIComponent(row.client_id)}`,
        { method: 'POST' },
      ).catch(() => undefined);
    }));
  }

  return json({ deleted: row.id }, 200);
}

async function handleDeleteAccount(
  request: Request,
  env: Env,
  auth: AuthContext,
): Promise<Response> {
  if (auth.kind !== 'user') {
    return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
  }

  const homeId = await userHomeId(env, auth.user.userId);
  if (homeId) {
    const cameras = await sbSelect<Array<{ camera_id: string | null }>>(
      env,
      'devices',
      `select=camera_id&home_id=eq.${homeId}&mode=eq.camera`,
    ).catch(() => []);
    await Promise.all(
      cameras
        .map((camera) => camera.camera_id)
        .filter((cameraId): cameraId is string => Boolean(cameraId))
        .map((cameraId) => closeRoom(env, cameraId)),
    );
  }

  const deleted = await deleteAuthUser(env, auth.user.userId);
  if (!deleted) {
    return json({ error: 'unavailable', code: 'unavailable' }, 503);
  }
  return json({ deleted: true }, 200);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export async function handlePairingRoute(
  request: Request,
  env: Env,
  pathname: string,
  search: URLSearchParams,
): Promise<Response | null> {
  const isPairingPath =
    pathname.startsWith('/pairing/') ||
    pathname === '/devices' ||
    pathname.startsWith('/devices/') ||
    pathname === '/account';

  if (!isPairingPath) return null;

  if (!supabaseConfigured(env)) {
    return json(
      { error: 'unavailable', code: 'unavailable', message: 'supabase is not configured' },
      503,
    );
  }

  const method = request.method;

  if (method === 'POST' && pathname === '/pairing/open') {
    return handleOpen(request, env);
  }

  if (method === 'POST' && pathname === '/pairing/claim') {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    return handleClaim(request, env, auth);
  }

  if (method === 'POST' && pathname === '/pairing/sessions') {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    return handleCreateSession(request, env, auth);
  }

  if (method === 'POST' && pathname === '/devices/register') {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    return handleRegisterDevice(request, env, auth);
  }

  if (method === 'GET' && pathname === '/devices') {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    return handleListDevices(request, env, auth, search);
  }

  if (method === 'DELETE' && pathname === '/account') {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    return handleDeleteAccount(request, env, auth);
  }

  const deviceMatch = /^\/devices\/([0-9a-f-]{36})$/.exec(pathname);
  if (deviceMatch) {
    const auth = await authContext(request, env);
    if (!auth) return json({ error: 'unauthorized', code: 'unauthorized' }, 401);
    if (method === 'PATCH') {
      return handleRenameDevice(request, env, auth, deviceMatch[1]!);
    }
    if (method === 'DELETE') {
      return handleDeleteDevice(request, env, auth, deviceMatch[1]!);
    }
    return json({ error: 'method-not-allowed', code: 'invalid-request' }, 405);
  }

  const sessionMatch =
    /^\/pairing\/sessions\/([0-9a-f-]{36})(\/(approve|reject))?$/.exec(pathname);
  if (sessionMatch) {
    const sessionId = sessionMatch[1]!;
    if (method === 'GET') {
      return handleGetSession(request, env, sessionId);
    }
    if (method === 'DELETE') {
      return handleReject(request, env, sessionId, 'cancelled');
    }
    if (method === 'POST' && sessionMatch[3] === 'approve') {
      return handleApprove(request, env, sessionId);
    }
    if (method === 'POST' && sessionMatch[3] === 'reject') {
      return handleReject(request, env, sessionId, 'rejected');
    }
    return json({ error: 'method-not-allowed', code: 'invalid-request' }, 405);
  }

  return null;
}

/** Used by the WebSocket route to check that a camera exists. */
export async function cameraDeviceByRoom(
  env: Env,
  cameraId: string,
): Promise<DeviceRow | null> {
  return sbSelectOne<DeviceRow>(
    env,
    'devices',
    `select=*&camera_id=eq.${encodeURIComponent(
      cameraId,
    )}&mode=eq.camera&limit=1`,
  );
}

/** Re-exported for the signaling room. */
export { findCameraByToken, bearerToken };

/**
 * Deprecated pairing Durable Object.
 *
 * Pairing state moved to Supabase in protocol v2. The class is kept exported
 * only so the Worker bundle still satisfies the existing v2 Durable Object
 * migration record; it is no longer bound in wrangler.jsonc.
 */
export class PairingRegistry {
  constructor(_state: DurableObjectState, _env: Env) {}

  async fetch(): Promise<Response> {
    return new Response(
      JSON.stringify({ error: 'pairing moved to Supabase' }),
      { status: 410, headers: { 'content-type': 'application/json' } },
    );
  }
}
