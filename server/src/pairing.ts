import {
  PAIRING_MAX_ATTEMPTS,
  PAIRING_RATE_LIMIT,
  PAIRING_SESSION_TTL_MS,
  isDeviceType,
  isPairingStatus,
  isValidDeviceId,
  isValidPairingCode,
  isValidPairingToken,
  type DeviceRecord,
  type DeviceType,
  type PairingSessionView,
  type PairingStatus,
  type PairedCamera,
} from '../../shared/pairing';

/**
 * PairingRegistry Durable Object.
 *
 * A single logical registry per deployment (idFromName('primary')). All state
 * lives in DO storage so devices and pairings survive restarts and deploys.
 * The DO is single-threaded, which makes claim/approve operations atomic
 * without extra locking.
 *
 * Secrets policy:
 *   - QR tokens and pairing codes are NEVER stored in plaintext. The token is
 *     stored as SHA-256, the 6-digit code as HMAC-SHA256 keyed with a server
 *     secret.
 *   - The plaintext values are returned exactly once, when the session is
 *     created.
 *   - They are never logged or echoed back afterwards.
 */

const CAMERA_ID_PREFIX = 'cam-';
const CAMERA_ID_RANDOM_LENGTH = 6;

interface StoredDevice extends DeviceRecord {}interface StoredSession {
  id: string;
  cameraDeviceId: string;
  tokenHash: string;
  codeHash: string;
  status: PairingStatus;
  expiresAt: number;
  createdAt: number;
  attempts: number;
  requestedBy: string | null;
  requestedViewerName: string | null;
  consumedAt: number | null;
}

interface StoredPairing {
  id: string;
  cameraDeviceId: string;
  viewerDeviceId: string;
  createdAt: number;
  revokedAt: number | null;
}

interface ClaimRate {
  count: number;
  resetAt: number;
}

export interface PairingRegistryEnv {
  AUTH_TOKEN: string;
  /** Optional dedicated secret for hashing pairing codes. */
  PAIRING_SECRET?: string;
  /** Rooms namespace, used to report camera online status. */
  ROOMS: DurableObjectNamespace;
}

// ---------------------------------------------------------------------------
// HTTP-ish routing used by the Worker
// ---------------------------------------------------------------------------

export class PairingRegistry implements DurableObject {
  private readonly ctx: DurableObjectState;
  private readonly env: PairingRegistryEnv;

  constructor(ctx: DurableObjectState, env: PairingRegistryEnv) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method;

    let body: Record<string, unknown> = {};
    if (method === 'POST' || method === 'PATCH') {
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return json({ error: 'invalid-request' }, 400);
      }
    }

    try {
      if (method === 'POST' && path === '/register') {
        return await this.handleRegister(body);
      }
      if (method === 'POST' && path === '/sessions') {
        return await this.handleCreateSession(body);
      }
      if (method === 'POST' && path === '/claim') {
        return await this.handleClaim(body);
      }

      // Registry administration: list all devices (and their pairings).
      if (method === 'GET' && path === '/all-devices') {
        return await this.handleAllDevices();
      }
      if (method === 'DELETE' && path.startsWith('/all-devices/')) {
        const deviceId = decodeURIComponent(path.slice('/all-devices/'.length));
        return await this.handleDeleteDevice(deviceId);
      }

      const sessionId = matchSessionPath(path);
      if (sessionId) {
        if (method === 'GET') {
          return await this.handleGetSession(sessionId);
        }
        if (method === 'POST' && path.endsWith('/approve')) {
          return await this.handleApprove(sessionId, body);
        }
        if (method === 'POST' && path.endsWith('/reject')) {
          return await this.handleReject(sessionId);
        }
        if (method === 'DELETE') {
          return await this.handleCancel(sessionId);
        }
      }

      const pairingId = matchPairingPath(path);
      if (pairingId && method === 'DELETE') {
        return await this.handleRevoke(pairingId);
      }

      if (method === 'GET' && path === '/viewer-devices') {
        return await this.handleViewerDevices(url);
      }

      if (method === 'GET' && path.startsWith('/camera-by-room/')) {
        const cameraId = decodeURIComponent(path.slice('/camera-by-room/'.length));
        return await this.handleCameraByRoom(cameraId);
      }

      if (method === 'GET' && path === '/access') {
        return await this.handleAccess(url);
      }

      return json({ error: 'not-found' }, 404);
    } catch (error) {
      console.error('pairing registry error', {
        path,
        error: error instanceof Error ? error.message : String(error),
      });
      return json({ error: 'internal' }, 500);
    }
  }

  /**
   * Periodically clears expired sessions and rate-limit entries so storage
   * does not grow forever.
   */
  async alarm(): Promise<void> {
    const now = Date.now();
    const sessions = await this.ctx.storage.list<StoredSession>({
      prefix: 'session:',
    });
    for (const [key, session] of sessions) {
      if (
        session.status !== 'paired' &&
        session.status !== 'rejected' &&
        session.status !== 'cancelled' &&
        now > session.expiresAt
      ) {
        session.status = 'expired';
        await this.ctx.storage.put(key, session);
        await this.deleteSessionIndexes(session);
      }
    }
    for (const [key, rate] of await this.ctx.storage.list<ClaimRate>({
      prefix: 'rl:',
    })) {
      if (now > rate.resetAt) await this.ctx.storage.delete(key);
    }
  }

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  private async handleRegister(
    body: Record<string, unknown>,
  ): Promise<Response> {
    const deviceId = body.deviceId;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const type = body.type;
    const platform = typeof body.platform === 'string' ? body.platform : '';

    if (!isValidDeviceId(deviceId) || !isDeviceType(type)) {
      return json({ error: 'invalid-request' }, 400);
    }
    if (!name || name.length > 64) {
      return json({ error: 'invalid-request' }, 400);
    }

    const key = `device:${deviceId}`;
    const existing = await this.ctx.storage.get<StoredDevice>(key);
    const now = Date.now();

    let cameraId = existing?.cameraId ?? null;
    if (type === 'camera' && !cameraId) {
      cameraId = await this.allocateCameraId();
      await this.ctx.storage.put(`idx:cam:${cameraId}`, deviceId);
    }

    const device: StoredDevice = {
      id: deviceId,
      name,
      type,
      platform: platform.slice(0, 64),
      cameraId,
      lastSeenAt: now,
      createdAt: existing?.createdAt ?? now,
    };
    await this.ctx.storage.put(key, device);
    await this.ensureAlarm();

    return json({ device }, 200);
  }

  private async handleCreateSession(
    body: Record<string, unknown>,
  ): Promise<Response> {
    const cameraDeviceId = body.cameraDeviceId;
    if (!isValidDeviceId(cameraDeviceId)) {
      return json({ error: 'invalid-request' }, 400);
    }
    const camera = await this.ctx.storage.get<StoredDevice>(
      `device:${cameraDeviceId}`,
    );
    if (!camera || camera.type !== 'camera' || !camera.cameraId) {
      return json({ error: 'not-found' }, 404);
    }

    const now = Date.now();

    // A new session invalidates previous waiting ones for this camera.
    for (const [key, session] of await this.ctx.storage.list<StoredSession>({
      prefix: 'session:',
    })) {
      if (
        session.cameraDeviceId === cameraDeviceId &&
        (session.status === 'waiting' || session.status === 'pending-approval')
      ) {
        session.status = 'cancelled';
        await this.ctx.storage.put(key, session);
        await this.deleteSessionIndexes(session);
      }
    }

    const token = randomToken(24); // 192-bit
    const code = randomCode();
    const id = generateId('prs');

    const session: StoredSession = {
      id,
      cameraDeviceId,
      tokenHash: await sha256Hex(token),
      codeHash: await hmacHex(code, this.hashingSecret()),
      status: 'waiting',
      expiresAt: now + PAIRING_SESSION_TTL_MS,
      createdAt: now,
      attempts: 0,
      requestedBy: null,
      requestedViewerName: null,
      consumedAt: null,
    };

    await this.ctx.storage.put(`session:${id}`, session);
    await this.ctx.storage.put(`idx:token:${session.tokenHash}`, id);
    await this.ctx.storage.put(`idx:code:${session.codeHash}`, id);
    await this.ensureAlarm();

    return json(
      {
        session: toSessionView(session, camera),
        token,
        code,
      },
      201,
    );
  }

  private async handleClaim(
    body: Record<string, unknown>,
  ): Promise<Response> {
    const viewerDeviceId = body.viewerDeviceId;
    const viewerName = typeof body.viewerName === 'string' ? body.viewerName.trim() : '';
    const token = typeof body.token === 'string' ? body.token : undefined;
    const code = typeof body.code === 'string' ? body.code : undefined;

    if (
      !isValidDeviceId(viewerDeviceId) ||
      !viewerName ||
      viewerName.length > 64
    ) {
      return json({ error: 'invalid-request' }, 400);
    }
    if (!token && !code) {
      return json({ error: 'invalid-request' }, 400);
    }
    if (token && !isValidPairingToken(token)) {
      return json({ error: 'invalid-request' }, 400);
    }
    if (code && !isValidPairingCode(code)) {
      return json({ error: 'invalid-request' }, 400);
    }

    // Rate limiting per viewer device (network-level abuse guard).
    const now = Date.now();
    const rateKey = `rl:claim:${viewerDeviceId}`;
    let rate = await this.ctx.storage.get<ClaimRate>(rateKey);
    if (!rate || now > rate.resetAt) {
      rate = { count: 0, resetAt: now + PAIRING_RATE_LIMIT.windowMs };
    }
    rate.count += 1;
    await this.ctx.storage.put(rateKey, rate);
    await this.ensureAlarm();
    if (rate.count > PAIRING_RATE_LIMIT.max) {
      return json(
        {
          error: 'rate-limited',
          retryAfterMs: Math.max(0, rate.resetAt - now),
        },
        429,
      );
    }

    // Look the session up by hash.
    let sessionId: string | null = null;
    if (token) {
      sessionId =
        (await this.ctx.storage.get<string>(`idx:token:${await sha256Hex(token)}`)) ??
        null;
    } else if (code) {
      sessionId =
        (await this.ctx.storage.get<string>(`idx:code:${await hmacHex(code, this.hashingSecret())}`)) ??
        null;
    }
    if (!sessionId) {
      return json({ error: 'not-found' }, 404);
    }

    const session = await this.ctx.storage.get<StoredSession>(`session:${sessionId}`);
    if (!session) {
      return json({ error: 'not-found' }, 404);
    }

    // Single-use + expiry + attempts.
    if (session.status === 'paired' || session.consumedAt !== null) {
      return json({ error: 'already-used' }, 410);
    }
    if (session.status === 'rejected') {
      return json({ error: 'invalid-state' }, 410);
    }
    if (session.status === 'cancelled') {
      return json({ error: 'invalid-state' }, 410);
    }
    if (session.status === 'expired' || now > session.expiresAt) {
      session.status = 'expired';
      await this.ctx.storage.put(`session:${session.id}`, session);
      await this.deleteSessionIndexes(session);
      return json({ error: 'expired' }, 410);
    }
    if (session.attempts >= PAIRING_MAX_ATTEMPTS) {
      return json({ error: 'max-attempts' }, 429);
    }

    // A pending session can only be claimed by one viewer. Concurrent
    // requests from a different viewer are rejected as a conflict.
    if (
      session.status === 'pending-approval' &&
      session.requestedBy !== null &&
      session.requestedBy !== viewerDeviceId
    ) {
      return json({ error: 'already-claimed' }, 409);
    }

    const camera = await this.ctx.storage.get<StoredDevice>(
      `device:${session.cameraDeviceId}`,
    );
    if (!camera) {
      return json({ error: 'not-found' }, 404);
    }

    session.attempts += 1;
    session.status = 'pending-approval';
    session.requestedBy = viewerDeviceId;
    session.requestedViewerName = viewerName;
    await this.ctx.storage.put(`session:${session.id}`, session);

    return json({ session: toSessionView(session, camera) }, 200);
  }

  private async handleGetSession(sessionId: string): Promise<Response> {
    const session = await this.ctx.storage.get<StoredSession>(`session:${sessionId}`);
    if (!session) {
      return json({ error: 'not-found' }, 404);
    }

    const now = Date.now();
    if (
      session.status !== 'paired' &&
      session.status !== 'rejected' &&
      session.status !== 'cancelled' &&
      session.status !== 'expired' &&
      now > session.expiresAt
    ) {
      session.status = 'expired';
      await this.ctx.storage.put(`session:${session.id}`, session);
      await this.deleteSessionIndexes(session);
    }

    const camera = await this.ctx.storage.get<StoredDevice>(
      `device:${session.cameraDeviceId}`,
    );
    return json({ session: toSessionView(session, camera) }, 200);
  }

  private async handleApprove(
    sessionId: string,
    body: Record<string, unknown>,
  ): Promise<Response> {
    const cameraDeviceId = body.cameraDeviceId;
    if (!isValidDeviceId(cameraDeviceId)) {
      return json({ error: 'invalid-request' }, 400);
    }
    const session = await this.ctx.storage.get<StoredSession>(`session:${sessionId}`);
    if (!session || session.cameraDeviceId !== cameraDeviceId) {
      return json({ error: 'not-found' }, 404);
    }
    if (session.status !== 'pending-approval' || session.requestedBy === null) {
      return json({ error: 'invalid-state' }, 409);
    }
    const now = Date.now();
    if (now > session.expiresAt) {
      session.status = 'expired';
      await this.ctx.storage.put(`session:${session.id}`, session);
      await this.deleteSessionIndexes(session);
      return json({ error: 'expired' }, 410);
    }

    // Atomic completion: the DO processes this block without interleaving.
    const pairingId = generateId('prg');
    const viewerDeviceId = session.requestedBy;

    const existing = await this.ctx.storage.get<StoredPairing>(
      pairingKey(session.cameraDeviceId, viewerDeviceId),
    );
    if (existing && existing.revokedAt === null) {
      // Idempotent re-approve: already paired.
      session.status = 'paired';
      session.consumedAt = session.consumedAt ?? now;
      await this.ctx.storage.put(`session:${session.id}`, session);
      await this.deleteSessionIndexes(session);
      return json(
        {
          session: toSessionView(session, null),
          pairing: {
            id: existing.id,
            cameraDeviceId: existing.cameraDeviceId,
            viewerDeviceId: existing.viewerDeviceId,
          },
        },
        200,
      );
    }

    const pairing: StoredPairing = {
      id: pairingId,
      cameraDeviceId: session.cameraDeviceId,
      viewerDeviceId,
      createdAt: now,
      revokedAt: null,
    };
    await this.ctx.storage.put(pairingKey(session.cameraDeviceId, viewerDeviceId), pairing);
    await this.ctx.storage.put(`pairing-id:${pairingId}`, pairing);

    // Viewer index for GET /devices.
    const indexKey = `viewer-pairings:${viewerDeviceId}`;
    const index = await this.ctx.storage.get<string[]>(indexKey);
    const next = new Set(index ?? []);
    next.add(pairing.id);
    await this.ctx.storage.put(indexKey, [...next]);

    session.status = 'paired';
    session.consumedAt = now;
    await this.ctx.storage.put(`session:${session.id}`, session);
    await this.deleteSessionIndexes(session);

    return json(
      {
        session: toSessionView(session, null),
        pairing: {
          id: pairing.id,
          cameraDeviceId: pairing.cameraDeviceId,
          viewerDeviceId: pairing.viewerDeviceId,
        },
      },
      200,
    );
  }

  private async handleReject(sessionId: string): Promise<Response> {
    const session = await this.ctx.storage.get<StoredSession>(`session:${sessionId}`);
    if (!session) {
      return json({ error: 'not-found' }, 404);
    }
    if (session.status !== 'pending-approval') {
      return json({ error: 'invalid-state' }, 409);
    }
    session.status = 'rejected';
    await this.ctx.storage.put(`session:${session.id}`, session);
    await this.deleteSessionIndexes(session);
    return json({ session: toSessionView(session, null) }, 200);
  }

  private async handleCancel(sessionId: string): Promise<Response> {
    const session = await this.ctx.storage.get<StoredSession>(`session:${sessionId}`);
    if (!session) {
      return json({ error: 'not-found' }, 404);
    }
    if (
      session.status === 'paired' ||
      session.status === 'rejected' ||
      session.status === 'cancelled' ||
      session.status === 'expired'
    ) {
      return json({ session: toSessionView(session, null) }, 200);
    }
    session.status = 'cancelled';
    await this.ctx.storage.put(`session:${session.id}`, session);
    await this.deleteSessionIndexes(session);
    return json({ session: toSessionView(session, null) }, 200);
  }

  private async handleRevoke(pairingId: string): Promise<Response> {
    const pairing = await this.ctx.storage.get<StoredPairing>(
      `pairing-id:${pairingId}`,
    );
    if (!pairing) {
      return json({ error: 'not-found' }, 404);
    }
    if (pairing.revokedAt === null) {
      pairing.revokedAt = Date.now();
      await this.ctx.storage.put(pairingKey(pairing.cameraDeviceId, pairing.viewerDeviceId), pairing);
      await this.ctx.storage.put(`pairing-id:${pairing.id}`, pairing);
    }
    return json({ pairing }, 200);
  }

  private async handleViewerDevices(url: URL): Promise<Response> {
    const viewerDeviceId = url.searchParams.get('viewerDeviceId');
    if (!isValidDeviceId(viewerDeviceId)) {
      return json({ error: 'invalid-request' }, 400);
    }

    const ids = await this.ctx.storage.get<string[]>(
      `viewer-pairings:${viewerDeviceId}`,
    );
    const cameras: PairedCamera[] = [];
    for (const pairingId of ids ?? []) {
      const pairing = await this.ctx.storage.get<StoredPairing>(
        `pairing-id:${pairingId}`,
      );
      if (!pairing || pairing.revokedAt !== null) continue;
      const camera = await this.ctx.storage.get<StoredDevice>(
        `device:${pairing.cameraDeviceId}`,
      );
      if (!camera || !camera.cameraId) continue;
      const online = await this.roomOnline(camera.cameraId);
      cameras.push({
        pairingId: pairing.id,
        cameraDeviceId: camera.id,
        cameraId: camera.cameraId,
        name: camera.name,
        online,
        pairedAt: pairing.createdAt,
      });
    }
    return json({ cameras }, 200);
  }

  /** Room id → camera device summary (used for WS access checks). */
  private async handleCameraByRoom(cameraId: string): Promise<Response> {
    if (!cameraId) return json({ error: 'invalid-request' }, 400);
    const deviceId = await this.ctx.storage.get<string>(`idx:cam:${cameraId}`);
    if (!deviceId) return json({ error: 'not-found' }, 404);
    const device = await this.ctx.storage.get<StoredDevice>(`device:${deviceId}`);
    if (!device) return json({ error: 'not-found' }, 404);
    return json(
      {
        device: {
          id: device.id,
          name: device.name,
          type: device.type,
          cameraId: device.cameraId,
        },
      },
      200,
    );
  }

  /** List every registered device and its pairings (admin view). */
  private async handleAllDevices(): Promise<Response> {
    const devices: Array<
      DeviceRecord & { pairings: Array<{ id: string; viewerDeviceId: string; revokedAt: number | null }> }
    > = [];
    for (const [key, device] of await this.ctx.storage.list<StoredDevice>({
      prefix: 'device:',
    })) {
      void key;
      const pairings: Array<{
        id: string;
        viewerDeviceId: string;
        revokedAt: number | null;
      }> = [];
      if (device.cameraId) {
        // Camera devices: enumerate pairings via their camera device id.
        for (const pairing of Object.values(
          await this.ctx.storage.list<StoredPairing>({
            prefix: `pairing:${device.id}:`,
          }),
        )) {
          pairings.push({
            id: pairing.id,
            viewerDeviceId: pairing.viewerDeviceId,
            revokedAt: pairing.revokedAt,
          });
        }
      }
      devices.push({ ...device, pairings });
    }
    return json({ devices }, 200);
  }

  /** Delete a device and every pairing that references it. */
  private async handleDeleteDevice(deviceId: string): Promise<Response> {
    const device = await this.ctx.storage.get<StoredDevice>(`device:${deviceId}`);
    const viewerPairingIds = device?.cameraId
      ? []
      : ((await this.ctx.storage.get<string[]>(`viewer-pairings:${deviceId}`)) ?? []);
    if (!device && viewerPairingIds.length === 0) {
      return json({ error: 'not-found' }, 404);
    }

    const toDelete: string[] = device ? [`device:${deviceId}`] : [];

    if (device?.cameraId) {
      toDelete.push(`idx:cam:${device.cameraId}`);
      // Remove all pairings granted to this camera.
      for (const pairing of Object.values(
        await this.ctx.storage.list<StoredPairing>({
          prefix: `pairing:${device.id}:`,
        }),
      )) {
        toDelete.push(
          pairingKey(device.id, pairing.viewerDeviceId),
          `pairing-id:${pairing.id}`,
        );
        const viewerIndex = await this.ctx.storage.get<string[]>(
          `viewer-pairings:${pairing.viewerDeviceId}`,
        );
        if (viewerIndex) {
          const next = viewerIndex.filter((id) => id !== pairing.id);
          if (next.length > 0) {
            await this.ctx.storage.put(
              `viewer-pairings:${pairing.viewerDeviceId}`,
              next,
            );
          } else {
            toDelete.push(`viewer-pairings:${pairing.viewerDeviceId}`);
          }
        }
      }
    } else {
      // Viewer device: revoke every pairing it was granted so access is cut
      // on both the viewer and the camera side.
      for (const pairingId of viewerPairingIds) {
        const pairing = await this.ctx.storage.get<StoredPairing>(
          `pairing-id:${pairingId}`,
        );
        if (!pairing) continue;
        toDelete.push(
          pairingKey(pairing.cameraDeviceId, pairing.viewerDeviceId),
          `pairing-id:${pairingId}`,
        );
      }
      toDelete.push(`viewer-pairings:${deviceId}`);
    }

    // Also clean sessions created by this device.
    for (const [key, session] of await this.ctx.storage.list<StoredSession>({
      prefix: 'session:',
    })) {
      if (session.cameraDeviceId === deviceId) {
        toDelete.push(
          key,
          `idx:token:${session.tokenHash}`,
          `idx:code:${session.codeHash}`,
        );
      }
    }

    await this.ctx.storage.delete(toDelete.filter((key) => key.length > 0));
    return json({ deleted: deviceId }, 200);
  }

  /** Is the viewer device allowed to watch the camera room? */
  private async handleAccess(url: URL): Promise<Response> {
    const cameraId = url.searchParams.get('cameraId');
    const viewerDeviceId = url.searchParams.get('viewerDeviceId');
    if (!cameraId || !isValidDeviceId(viewerDeviceId)) {
      return json({ error: 'invalid-request' }, 400);
    }
    const deviceId = await this.ctx.storage.get<string>(`idx:cam:${cameraId}`);
    if (!deviceId) {
      // Unknown room: legacy allowlist behaviour.
      return json({ registered: false, paired: false }, 200);
    }
    const pairing = await this.ctx.storage.get<StoredPairing>(
      pairingKey(deviceId, viewerDeviceId),
    );
    const revoked = pairing !== undefined && pairing.revokedAt !== null;
    return json(
      {
        registered: true,
        paired: pairing !== undefined && pairing.revokedAt === null,
        revoked,
      },
      200,
    );
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private hashingSecret(): string {
    return this.env.PAIRING_SECRET ?? `farview-pairing:${this.env.AUTH_TOKEN}`;
  }

  private async allocateCameraId(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = `${CAMERA_ID_PREFIX}${randomId(CAMERA_ID_RANDOM_LENGTH)}`;
      const existing = await this.ctx.storage.get(`idx:cam:${candidate}`);
      if (!existing) return candidate;
    }
    // Astronomically unlikely; fall back to a longer id.
    return `${CAMERA_ID_PREFIX}${randomId(12)}`;
  }

  private async deleteSessionIndexes(session: StoredSession): Promise<void> {
    await this.ctx.storage.delete([
      `idx:token:${session.tokenHash}`,
      `idx:code:${session.codeHash}`,
    ]);
  }

  private async roomOnline(cameraId: string): Promise<boolean> {
    try {
      const id = this.env.ROOMS.idFromName(cameraId);
      const response = await this.env.ROOMS.get(id).fetch(
        `https://room.do/status?cameraId=${encodeURIComponent(cameraId)}`,
      );
      if (!response.ok) return false;
      const body = (await response.json()) as { cameraOnline?: unknown };
      return body.cameraOnline === true;
    } catch {
      return false;
    }
  }
  private async ensureAlarm(): Promise<void> {
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) {
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    }
  }
}

// ---------------------------------------------------------------------------
// Crypto + id helpers (WebCrypto, available in Workers and vitest-pool)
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

export async function hmacHex(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(value),
  );
  return toHex(digest);
}

function randomToken(bytes: number): string {
  const random = new Uint8Array(bytes);
  crypto.getRandomValues(random);
  let value = '';
  for (const byte of random) value += byte.toString(36).padStart(2, '0');
  return value.slice(0, bytes * 2);
}

function randomCode(): string {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  const value = random[0] ?? 0;
  return String(value % 1_000_000).padStart(6, '0');
}

function randomId(length: number): string {
  const random = new Uint8Array(length);
  crypto.getRandomValues(random);
  return [...random]
    .map((byte) => (byte % 36).toString(36))
    .join('');
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomId(8)}`;
}

function pairingKey(
  cameraDeviceId: string,
  viewerDeviceId: string,
): string {
  return `pairing:${cameraDeviceId}:${viewerDeviceId}`;
}

function toSessionView(
  session: StoredSession,
  camera: StoredDevice | null | undefined,
): PairingSessionView {
  return {
    id: session.id,
    status: session.status,
    expiresAt: session.expiresAt,
    createdAt: session.createdAt,
    requestedBy: session.requestedBy,
    requestedViewerName: session.requestedViewerName,
    cameraId: camera?.cameraId ?? null,
    cameraDeviceId: session.cameraDeviceId,
    cameraDeviceName: camera?.name ?? null,
  };
}

function matchSessionPath(path: string): string | null {
  const match = /^\/sessions\/([A-Za-z0-9_-]+)(?:\/(approve|reject))?$/.exec(path);
  return match ? match[1] ?? null : null;
}

function matchPairingPath(path: string): string | null {
  const match = /^\/pairings\/([A-Za-z0-9_-]+)$/.exec(path);
  return match ? match[1] ?? null : null;
}

function json(value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export type { DeviceRecord, DeviceType, PairedCamera, PairingSessionView };
export { isPairingStatus };
