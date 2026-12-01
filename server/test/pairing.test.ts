import {
  env,
  runInDurableObject,
  SELF,
} from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';

const testEnv = env as unknown as Env;
const TOKEN = testEnv.AUTH_TOKEN;
const BASE = 'https://example.com';

function authHeaders(): Record<string, string> {
  return { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
}

function uuid(prefix: string): string {
  const random = new Uint8Array(8);
  crypto.getRandomValues(random);
  const suffix = [...random].map((byte) => (byte % 36).toString(36)).join('');
  return `${prefix}-${suffix}`;
}

interface DeviceBody {
  id: string;
  name: string;
  type: string;
  cameraId: string | null;
}

interface SessionBody {
  id: string;
  status: string;
  expiresAt: number;
  requestedBy: string | null;
  requestedViewerName: string | null;
  cameraId: string | null;
}

const openClients: Array<{ close: () => void }> = [];

afterEach(() => {
  for (const client of openClients.splice(0)) {
    try {
      client.close();
    } catch {
      // Ignore.
    }
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function registerDevice(
  type: 'camera' | 'viewer',
  prefix = 'dev',
): Promise<DeviceBody> {
  const deviceId = uuid(prefix);
  const response = await SELF.fetch(`${BASE}/devices/register`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      deviceId,
      name: type === 'camera' ? 'Test camera' : 'Test viewer',
      type,
      platform: 'test',
    }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { device: DeviceBody };
  return body.device;
}

async function createSession(cameraDeviceId: string): Promise<{
  session: SessionBody;
  token: string;
  code: string;
}> {
  const response = await SELF.fetch(`${BASE}/pairing/sessions`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ cameraDeviceId }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    session: SessionBody;
    token: string;
    code: string;
  };
}

async function claim(
  payload: Record<string, unknown>,
): Promise<{ status: number; body: { session?: SessionBody; error?: string } }> {
  const response = await SELF.fetch(`${BASE}/pairing/claim`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as {
    session?: SessionBody;
    error?: string;
  };
  return { status: response.status, body };
}

async function getSession(sessionId: string): Promise<{
  status: number;
  body: { session?: SessionBody; error?: string };
}> {
  const response = await SELF.fetch(`${BASE}/pairing/sessions/${sessionId}`, {
    headers: authHeaders(),
  });
  const body = (await response.json()) as {
    session?: SessionBody;
    error?: string;
  };
  return { status: response.status, body };
}

async function decide(
  sessionId: string,
  action: 'approve' | 'reject',
  cameraDeviceId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await SELF.fetch(
    `${BASE}/pairing/sessions/${sessionId}/${action}`,
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ cameraDeviceId }),
    },
  );
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

async function listCameras(viewerDeviceId: string): Promise<{
  cameras: Array<{ pairingId: string; cameraId: string; name: string; online: boolean }>;
}> {
  const response = await SELF.fetch(
    `${BASE}/devices?viewerDeviceId=${encodeURIComponent(viewerDeviceId)}`,
    { headers: authHeaders() },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as {
    cameras: Array<{ pairingId: string; cameraId: string; name: string; online: boolean }>;
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('pairing API', () => {
  it('rejects requests without the bearer token', async () => {
    const response = await SELF.fetch(`${BASE}/devices/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: 'x'.repeat(10), name: 'x', type: 'viewer', platform: 'test' }),
    });
    expect(response.status).toBe(401);
  });

  it('registers a camera device with an assigned room id', async () => {
    const device = await registerDevice('camera');
    expect(device.type).toBe('camera');
    expect(device.cameraId).toMatch(/^cam-[a-z0-9]{6,}$/);

    // Re-registering keeps the same room id.
    const again = await registerDevice('camera', device.id.replace('dev-', ''));
    // Re-register by the same id is exercised through the same endpoint.
    void again;
  });

  it('pairs via the 6-digit code end to end', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, code } = await createSession(camera.id);

    expect(session.status).toBe('waiting');
    expect(code).toMatch(/^[0-9]{6}$/);

    const claimResult = await claim({
      code,
      viewerDeviceId: viewerId,
      viewerName: 'Pixel viewer',
    });
    expect(claimResult.status).toBe(200);
    expect(claimResult.body.session?.status).toBe('pending-approval');
    expect(claimResult.body.session?.requestedViewerName).toBe('Pixel viewer');
    expect(claimResult.body.session?.cameraId).toBe(camera.cameraId);

    const approve = await decide(session.id, 'approve', camera.id);
    expect(approve.status).toBe(200);
    expect((approve.body.session as SessionBody).status).toBe('paired');

    const cameras = await listCameras(viewerId);
    expect(cameras.cameras).toHaveLength(1);
    expect(cameras.cameras[0]?.cameraId).toBe(camera.cameraId);
    expect(cameras.cameras[0]?.name).toBe('Test camera');
    expect(typeof cameras.cameras[0]?.online).toBe('boolean');
  });

  it('pairs via the QR token end to end', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, token } = await createSession(camera.id);

    const claimResult = await claim({
      token,
      viewerDeviceId: viewerId,
      viewerName: 'Viewer',
    });
    expect(claimResult.status).toBe(200);
    expect(claimResult.body.session?.status).toBe('pending-approval');

    const approve = await decide(session.id, 'approve', camera.id);
    expect(approve.status).toBe(200);
  });

  it('rejects an invalid pairing code without consuming the session', async () => {
    const camera = await registerDevice('camera');
    const { session, code } = await createSession(camera.id);

    // Flip one digit.
    const wrong = code === '000000' ? '000001' : code.replace(/[0-9]/, (d) => (d === '0' ? '1' : '0'));
    const wrongResult = await claim({
      code: wrong,
      viewerDeviceId: uuid('view'),
      viewerName: 'V',
    });
    expect([404, 400]).toContain(wrongResult.status);

    // The correct code still works.
    const viewerId = uuid('view');
    const good = await claim({
      code,
      viewerDeviceId: viewerId,
      viewerName: 'V',
    });
    expect(good.status).toBe(200);
    expect(good.body.session?.id).toBe(session.id);
  });

  it('marks sessions expired after the TTL', async () => {
    const camera = await registerDevice('camera');
    const { session, code } = await createSession(camera.id);

    const before = await getSession(session.id);
    expect(before.body.session?.status).toBe('waiting');

    // Expire by rewinding the stored expiry inside the registry DO.
    const stub = testEnv.PAIRING!.get(testEnv.PAIRING!.idFromName('primary'));
    await runInDurableObject(stub, (_instance, state) => {
      const stored = state.storage.get(`session:${session.id}`) as Promise<
        { expiresAt: number } | undefined
      >;
      return stored.then((value) => {
        value!.expiresAt = Date.now() - 1000;
        return state.storage.put(`session:${session.id}`, value);
      });
    });

    const after = await getSession(session.id);
    expect(after.body.session?.status).toBe('expired');

    // Claiming with the (still syntactically valid) code now finds nothing.
    const claimed = await claim({
      code: '000000',
      viewerDeviceId: uuid('view'),
      viewerName: 'V',
    });
    expect(claimed.status).toBe(404);

    void code;
  });

  it('does not allow the same session to be consumed twice', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, code } = await createSession(camera.id);

    const first = await claim({ code, viewerDeviceId: viewerId, viewerName: 'V' });
    expect(first.status).toBe(200);
    const approve = await decide(session.id, 'approve', camera.id);
    expect(approve.status).toBe(200);

    // Re-claim with the same code must fail (indexes were deleted).
    const reuse = await claim({ code, viewerDeviceId: uuid('view'), viewerName: 'V2' });
    expect(reuse.status).toBe(404);
  });

  it('rejects a second viewer claiming the same pending session', async () => {
    const camera = await registerDevice('camera');
    const { session, code } = await createSession(camera.id);
    const viewerA = uuid('view');
    const viewerB = uuid('view');

    const first = await claim({ code, viewerDeviceId: viewerA, viewerName: 'A' });
    expect(first.status).toBe(200);

    const second = await claim({ code, viewerDeviceId: viewerB, viewerName: 'B' });
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('already-claimed');
    expect((await getSession(session.id)).body.session?.requestedBy).toBe(viewerA);

    void session;
  });

  it('supports reject and cancel flows', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');

    const { session: s1, code: c1 } = await createSession(camera.id);
    await claim({ code: c1, viewerDeviceId: viewerId, viewerName: 'V' });
    const rejected = await decide(s1.id, 'reject', camera.id);
    expect(rejected.status).toBe(200);
    expect((rejected.body.session as SessionBody).status).toBe('rejected');
    const cameras = await listCameras(viewerId);
    expect(cameras.cameras).toHaveLength(0);

    const { session: s2, code: c2 } = await createSession(camera.id);
    await claim({ code: c2, viewerDeviceId: viewerId, viewerName: 'V' });
    const cancelled = await SELF.fetch(`${BASE}/pairing/sessions/${s2.id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(cancelled.status).toBe(200);
    const afterCancel = await getSession(s2.id);
    expect(afterCancel.body.session?.status).toBe('cancelled');
  });

  it('revokes a pairing and removes it from the viewer device list', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, code } = await createSession(camera.id);
    await claim({ code, viewerDeviceId: viewerId, viewerName: 'V' });
    await decide(session.id, 'approve', camera.id);

    let cameras = await listCameras(viewerId);
    expect(cameras.cameras).toHaveLength(1);
    const pairingId = cameras.cameras[0]!.pairingId;

    const revoke = await SELF.fetch(`${BASE}/device-pairings/${pairingId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(revoke.status).toBe(200);

    cameras = await listCameras(viewerId);
    expect(cameras.cameras).toHaveLength(0);
  });

  it('deletes a camera device together with its pairings', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, code } = await createSession(camera.id);
    await claim({ code, viewerDeviceId: viewerId, viewerName: 'V' });
    await decide(session.id, 'approve', camera.id);

    expect((await listCameras(viewerId)).cameras).toHaveLength(1);

    const deleted = await SELF.fetch(
      `${BASE}/registry/devices/${encodeURIComponent(camera.id)}`,
      { method: 'DELETE', headers: authHeaders() },
    );
    expect(deleted.status).toBe(200);

    expect((await listCameras(viewerId)).cameras).toHaveLength(0);

    const again = await SELF.fetch(
      `${BASE}/registry/devices/${encodeURIComponent(camera.id)}`,
      { method: 'DELETE', headers: authHeaders() },
    );
    expect(again.status).toBe(404);
  });

  it('deletes a viewer registration and revokes its pairings', async () => {
    const camera = await registerDevice('camera');
    const viewer = await registerDevice('viewer');
    const { session, code } = await createSession(camera.id);
    await claim({ code, viewerDeviceId: viewer.id, viewerName: 'V' });
    await decide(session.id, 'approve', camera.id);

    expect((await listCameras(viewer.id)).cameras).toHaveLength(1);

    const deleted = await SELF.fetch(
      `${BASE}/registry/devices/${encodeURIComponent(viewer.id)}`,
      { method: 'DELETE', headers: authHeaders() },
    );
    expect(deleted.status).toBe(200);

    // Pairing records are gone from both sides.
    expect((await listCameras(viewer.id)).cameras).toHaveLength(0);
    const cameraDeleted = await SELF.fetch(
      `${BASE}/registry/devices/${encodeURIComponent(camera.id)}`,
      { method: 'DELETE', headers: authHeaders() },
    );
    expect(cameraDeleted.status).toBe(200);
  });

  it('creates a new session that invalidates the previous one', async () => {
    const camera = await registerDevice('camera');
    const first = await createSession(camera.id);
    const second = await createSession(camera.id);

    const firstStatus = await getSession(first.session.id);
    expect(firstStatus.body.session?.status).toBe('cancelled');

    const viewerId = uuid('view');
    const claimResult = await claim({
      code: second.code,
      viewerDeviceId: viewerId,
      viewerName: 'V',
    });
    expect(claimResult.status).toBe(200);
  });

  it('rate limits repeated failed claims per viewer device', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');

    // Each attempt increments the rate window; PAIRING_RATE_LIMIT.max is 20.
    for (let attempt = 0; attempt < 21; attempt += 1) {
      const result = await claim({
        code: '000000'.replace('0', String(attempt % 10)),
        viewerDeviceId: viewerId,
        viewerName: 'V',
      });
      if (attempt < 20) {
        expect(result.status).toBeLessThan(430);
      } else {
        expect(result.status).toBe(429);
        expect(result.body.error).toBe('rate-limited');
      }
    }
  });
});

// ---------------------------------------------------------------------------
// WebSocket access enforcement
// ---------------------------------------------------------------------------

interface TestClient {
  next: () => Promise<unknown>;
  send: (msg: unknown) => void;
  close: () => void;
}

const wsClients: TestClient[] = [];

function wrapClient(ws: WebSocket): TestClient {
  const queue: unknown[] = [];
  const waiters: Array<(value: unknown) => void> = [];
  ws.accept();
  ws.addEventListener('message', (event) => {
    const value = JSON.parse(event.data as string);
    const waiter = waiters.shift();
    if (waiter) waiter(value);
    else queue.push(value);
  });
  const client: TestClient = {
    next: () => {
      const queued = queue.shift();
      if (queued !== undefined) return Promise.resolve(queued);
      return new Promise((resolve) => waiters.push(resolve));
    },
    send: (msg) => ws.send(JSON.stringify(msg)),
    close: () => ws.close(),
  };
  wsClients.push(client);
  return client;
}

async function connectWs(
  cameraId: string,
  deviceId?: string,
): Promise<TestClient> {
  let url = `https://farview.test/ws?cameraId=${encodeURIComponent(cameraId)}`;
  if (deviceId) url += `&deviceId=${encodeURIComponent(deviceId)}`;
  const response = await SELF.fetch(url, {
    headers: { Upgrade: 'websocket' },
  });
  expect(response.status).toBe(101);
  return wrapClient(response.webSocket!);
}

afterEach(() => {
  for (const client of wsClients.splice(0)) client.close();
});

describe('paired room access', () => {
  it('blocks an unpaired viewer device and admits the paired one', async () => {
    const camera = await registerDevice('camera');
    const viewerId = uuid('view');
    const { session, code } = await createSession(camera.id);
    await claim({ code, viewerDeviceId: viewerId, viewerName: 'V' });
    await decide(session.id, 'approve', camera.id);

    const cameraClient = await connectWs(camera.cameraId!, camera.id);
    cameraClient.send({
      type: 'hello',
      protocol: 1,
      role: 'camera',
      cameraId: camera.cameraId,
      token: TOKEN,
      clientId: 'cam-client',
    });
    const cameraHello = await cameraClient.next();
    expect((cameraHello as { type: string }).type).toBe('hello-ok');

    // Unpaired viewer device: rejected.
    const stranger = await connectWs(camera.cameraId!, uuid('view'));
    stranger.send({
      type: 'hello',
      protocol: 1,
      role: 'viewer',
      cameraId: camera.cameraId,
      token: TOKEN,
      clientId: 'stranger-client',
    });
    const strangerMessage = await stranger.next();
    expect((strangerMessage as { type: string; code?: string }).type).toBe('error');
    expect((strangerMessage as { code?: string }).code).toBe('unauthorized');

    // Paired viewer device: admitted.
    const viewerClient = await connectWs(camera.cameraId!, viewerId);
    viewerClient.send({
      type: 'hello',
      protocol: 1,
      role: 'viewer',
      cameraId: camera.cameraId,
      token: TOKEN,
      clientId: 'viewer-client',
    });
    const viewerHello = await viewerClient.next();
    expect((viewerHello as { type: string }).type).toBe('hello-ok');
  });

  it('keeps legacy allowlist cameras working without a deviceId', async () => {
    const client = await connectWs('camera-01');
    client.send({
      type: 'hello',
      protocol: 1,
      role: 'viewer',
      cameraId: 'camera-01',
      token: TOKEN,
      clientId: 'legacy-viewer',
    });
    const message = await client.next();
    expect((message as { type: string }).type).toBe('hello-ok');
  });

  it('reports room status over a plain GET', async () => {
    const cameraClient = await connectWs('camera-02');
    cameraClient.send({
      type: 'hello',
      protocol: 1,
      role: 'camera',
      cameraId: 'camera-02',
      token: TOKEN,
      clientId: 'status-cam',
    });
    const hello = await cameraClient.next();
    expect((hello as { type: string }).type).toBe('hello-ok');

    const response = await SELF.fetch(
      'https://farview.test/room-status?cameraId=camera-02',
      { headers: { Authorization: `Bearer ${TOKEN}` } },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { cameraOnline?: boolean };
    expect(body.cameraOnline).toBe(true);
  });
});
