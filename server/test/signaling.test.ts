import {
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CloseCode,
  PROTOCOL_VERSION,
  type ClientMessage,
  type HelloMessage,
  type ServerMessage,
} from '../../shared/protocol';
import type { Env } from '../src/env';

const testEnv = env as unknown as Env;
const TOKEN = testEnv.AUTH_TOKEN;
const openClients: TestClient[] = [];

interface CloseInfo {
  code: number;
  reason: string;
}

interface TestClient {
  ws: WebSocket;
  next: () => Promise<ServerMessage>;
  send: (msg: ClientMessage) => void;
  close: () => void;
  closed: Promise<CloseInfo>;
}

function wrap(ws: WebSocket): TestClient {
  const queue: ServerMessage[] = [];
  const waiters: Array<{
    resolve: (msg: ServerMessage) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  const closeWaiters: Array<(info: CloseInfo) => void> = [];
  let closeInfo: CloseInfo | null = null;

  ws.accept();

  ws.addEventListener('message', (event) => {
    if (typeof event.data !== 'string') return;
    let msg: ServerMessage;
    try {
      msg = JSON.parse(event.data) as ServerMessage;
    } catch {
      return;
    }
    const waiter = waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
    } else {
      queue.push(msg);
    }
  });

  ws.addEventListener('close', (event) => {
    closeInfo = { code: event.code, reason: event.reason };
    for (const resolve of closeWaiters.splice(0)) resolve(closeInfo);
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(`socket closed (${event.code})`));
    }
  });

  return {
    ws,
    next: () => {
      const queued = queue.shift();
      if (queued) return Promise.resolve(queued);
      if (closeInfo) {
        return Promise.reject(new Error(`socket closed (${closeInfo.code})`));
      }
      return new Promise<ServerMessage>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('timed out waiting for a message')),
          3_000,
        );
        waiters.push({ resolve, reject, timer });
      });
    },
    send: (msg) => ws.send(JSON.stringify(msg)),
    close: () => ws.close(),
    closed: closeInfo
      ? Promise.resolve(closeInfo)
      : new Promise<CloseInfo>((resolve) => closeWaiters.push(resolve)),
  };
}

async function connect(cameraId: string): Promise<TestClient> {
  const response = await SELF.fetch(
    `https://farview.test/ws?cameraId=${encodeURIComponent(cameraId)}`,
    { headers: { Upgrade: 'websocket' } },
  );
  expect(response.status).toBe(101);
  expect(response.webSocket).toBeTruthy();
  const client = wrap(response.webSocket!);
  openClients.push(client);
  return client;
}

function helloMessage(
  role: 'camera' | 'viewer',
  cameraId: string,
  clientId: string,
  token = TOKEN,
): HelloMessage {
  return {
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    role,
    cameraId,
    token,
    clientId,
  };
}

async function register(
  cameraId: string,
  role: 'camera' | 'viewer',
  clientId: string,
): Promise<{ client: TestClient; hello: Extract<ServerMessage, { type: 'hello-ok' }> }> {
  const client = await connect(cameraId);
  client.send(helloMessage(role, cameraId, clientId));
  const hello = await client.next();
  expect(hello.type).toBe('hello-ok');
  return {
    client,
    hello: hello as Extract<ServerMessage, { type: 'hello-ok' }>,
  };
}

let cameraSeq = 0;
function freshCameraId(): string {
  cameraSeq += 1;
  return `test-cam-${Date.now()}-${cameraSeq}`;
}

afterEach(() => {
  for (const client of openClients.splice(0)) {
    try {
      client.ws.close();
    } catch {
      // already closed
    }
  }
});

describe('worker routing', () => {
  it('serves health checks', async () => {
    const response = await SELF.fetch('https://farview.test/health');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; protocol: number };
    expect(body.ok).toBe(true);
    expect(body.protocol).toBe(PROTOCOL_VERSION);
  });

  it('rejects a plain HTTP request to /ws', async () => {
    const response = await SELF.fetch('https://farview.test/ws?cameraId=x');
    expect(response.status).toBe(426);
  });

  it('rejects an invalid camera id', async () => {
    const response = await SELF.fetch('https://farview.test/ws?cameraId=bad%20id', {
      headers: { Upgrade: 'websocket' },
    });
    expect(response.status).toBe(400);
  });

  it('lists configured cameras for an authorized client', async () => {
    const response = await SELF.fetch('https://farview.test/cameras', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { cameras: string[] };
    // Production no longer sets CAMERA_ID/CAMERA_IDS: pairing is the only
    // registration path, so the legacy list is empty.
    expect(body.cameras).toEqual([]);
  });

  it('rejects /cameras without a token', async () => {
    const response = await SELF.fetch('https://farview.test/cameras');
    expect(response.status).toBe(401);
  });
});

describe('registration and auth', () => {
  it('registers a camera and reports an empty room', async () => {
    const cameraId = freshCameraId();
    const { hello } = await register(cameraId, 'camera', 'camera-client');
    expect(hello.role).toBe('camera');
    expect(hello.cameraId).toBe(cameraId);
    expect(hello.selfId).toBe('camera-client');
    expect(hello.peerOnline).toBe(false);
  });

  it('lets a camera use a second configured camera id', async () => {
    const { hello } = await register('camera-02', 'camera', 'camera-2');
    expect(hello.cameraId).toBe('camera-02');
    expect(hello.selfId).toBe('camera-2');
    expect(hello.peerOnline).toBe(false);
  });

  it('rejects an invalid token and closes the socket', async () => {
    const cameraId = freshCameraId();
    const client = await connect(cameraId);
    client.send(helloMessage('camera', cameraId, 'camera-client', 'wrong'));

    const error = await client.next();
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('unauthorized');

    const closed = await client.closed;
    expect(closed.code).toBe(CloseCode.Rejected);
  });

  it('rejects a protocol mismatch', async () => {
    const cameraId = freshCameraId();
    const client = await connect(cameraId);
    client.send({
      ...helloMessage('camera', cameraId, 'camera-client'),
      protocol: PROTOCOL_VERSION + 1,
    });
    const error = await client.next();
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('protocol-mismatch');
  });

  it('rejects messages before hello', async () => {
    const cameraId = freshCameraId();
    const client = await connect(cameraId);
    client.send({ type: 'ping', t: 1 });
    const error = await client.next();
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('unauthorized');
  });
});

describe('viewer lifecycle', () => {
  it('notifies the camera when a viewer joins and leaves', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');

    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    expect(viewer.hello.peerOnline).toBe(true);

    const joined = await camera.client.next();
    expect(joined).toEqual({ type: 'viewer-joined', viewerId: 'viewer-1' });

    const cameraOnline = await viewer.client.next();
    expect(cameraOnline).toEqual({
      type: 'peer-status',
      role: 'camera',
      online: true,
      peerId: 'camera-1',
    });

    viewer.client.close();
    const left = await camera.client.next();
    expect(left.type).toBe('viewer-left');
    if (left.type === 'viewer-left') {
      expect(left.viewerId).toBe('viewer-1');
    }
  });

  it('lets a waiting viewer see a camera come online', async () => {
    const cameraId = freshCameraId();
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    expect(viewer.hello.peerOnline).toBe(false);
    // The server sends the initial (offline) camera status right after hello-ok.
    expect(await viewer.client.next()).toEqual({
      type: 'peer-status',
      role: 'camera',
      online: false,
      peerId: null,
    });

    const camera = await register(cameraId, 'camera', 'camera-1');
    expect(camera.hello.peerOnline).toBe(true);

    const joined = await camera.client.next();
    expect(joined).toEqual({ type: 'viewer-joined', viewerId: 'viewer-1' });

    const online = await viewer.client.next();
    expect(online).toEqual({
      type: 'peer-status',
      role: 'camera',
      online: true,
      peerId: 'camera-1',
    });
  });

  it('tells viewers when the camera disconnects', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    await camera.client.next(); // viewer-joined
    await viewer.client.next(); // peer-status online

    camera.client.close();
    const offline = await viewer.client.next();
    expect(offline).toEqual({
      type: 'peer-status',
      role: 'camera',
      online: false,
      peerId: null,
    });
  });

  it('replaces a stale viewer instead of blocking the new one', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const first = await register(cameraId, 'viewer', 'viewer-old');
    await camera.client.next(); // viewer-joined old

    const second = await register(cameraId, 'viewer', 'viewer-new');
    expect(second.hello.peerOnline).toBe(true);

    const closed = await first.client.closed;
    expect(closed.code).toBe(CloseCode.Replaced);

    const joined = await camera.client.next();
    expect(joined).toEqual({ type: 'viewer-joined', viewerId: 'viewer-new' });
  });
});

describe('signaling relay', () => {
  it('relays offer, answer, and ICE candidates both ways', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    await camera.client.next(); // viewer-joined
    await viewer.client.next(); // peer-status

    camera.client.send({
      type: 'signal',
      to: 'viewer-1',
      data: { kind: 'offer', sdp: 'v=0\r\noffer' },
    });
    const offer = await viewer.client.next();
    expect(offer).toEqual({
      type: 'signal',
      from: 'camera-1',
      data: { kind: 'offer', sdp: 'v=0\r\noffer' },
    });

    viewer.client.send({
      type: 'signal',
      to: 'camera-1',
      data: { kind: 'answer', sdp: 'v=0\r\nanswer' },
    });
    const answer = await camera.client.next();
    expect(answer).toEqual({
      type: 'signal',
      from: 'viewer-1',
      data: { kind: 'answer', sdp: 'v=0\r\nanswer' },
    });

    viewer.client.send({
      type: 'signal',
      to: 'camera-1',
      data: {
        kind: 'ice',
        candidate: {
          candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host',
          sdpMid: '0',
          sdpMLineIndex: 0,
        },
      },
    });
    const ice = await camera.client.next();
    expect(ice.type).toBe('signal');
    if (ice.type === 'signal') {
      expect(ice.data.kind).toBe('ice');
      expect(ice.from).toBe('viewer-1');
    }
  });

  it('rejects a signal to an offline peer', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    camera.client.send({
      type: 'signal',
      to: 'nobody',
      data: { kind: 'offer', sdp: 'v=0' },
    });
    const error = await camera.client.next();
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('not-connected');
  });

  it('forwards a viewer stream request to the camera', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    await camera.client.next();
    await viewer.client.next();

    viewer.client.send({ type: 'request-stream' });
    const requested = await camera.client.next();
    expect(requested).toEqual({
      type: 'stream-requested',
      viewerId: 'viewer-1',
    });
  });

  it('stops the viewer when the camera ends the stream', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    await camera.client.next();
    await viewer.client.next();

    camera.client.send({ type: 'stop-stream' });

    const stopped = await viewer.client.next();
    expect(stopped).toEqual({
      type: 'stream-stopped',
      reason: 'stopped by camera',
    });
    const closed = await viewer.client.closed;
    expect(closed.code).toBe(CloseCode.StoppedByCamera);

    const left = await camera.client.next();
    expect(left.type).toBe('viewer-left');
  });
});

describe('heartbeat', () => {
  it('answers ping with the client timestamp', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    camera.client.send({ type: 'ping', t: 12345 });
    const pong = await camera.client.next();
    expect(pong.type).toBe('pong');
    if (pong.type === 'pong') {
      expect(pong.t).toBe(12345);
      expect(typeof pong.serverTime).toBe('number');
    }
  });

  it('closes a silent socket when the alarm detects heartbeat timeout', async () => {
    const cameraId = freshCameraId();
    const camera = await register(cameraId, 'camera', 'camera-1');
    const stub = testEnv.ROOMS.get(testEnv.ROOMS.idFromName(cameraId));

    await runInDurableObject(stub, (_instance, state) => {
      const socket = state.getWebSockets()[0];
      const meta = socket!.deserializeAttachment() as { lastSeen: number };
      meta.lastSeen = Date.now() - 31_000;
      socket!.serializeAttachment(meta);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const closed = await camera.client.closed;
    expect(closed.code).toBe(CloseCode.HeartbeatTimeout);
    expect(closed.reason).toContain('heartbeat timeout');
  });
});

describe('session timeout', () => {
  it('closes an expired viewer session and reports the timeout', async () => {
    const cameraId = freshCameraId();
    const viewer = await register(cameraId, 'viewer', 'viewer-1');
    expect(await viewer.client.next()).toEqual({
      type: 'peer-status',
      role: 'camera',
      online: false,
      peerId: null,
    });

    const stub = testEnv.ROOMS.get(testEnv.ROOMS.idFromName(cameraId));
    await runInDurableObject(stub, (_instance, state) => {
      const socket = state.getWebSockets()[0];
      const meta = socket!.deserializeAttachment() as { connectedAt: number };
      meta.connectedAt = Date.now() - 30 * 60_000 - 1_000;
      socket!.serializeAttachment(meta);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const error = await viewer.client.next();
    expect(error.type).toBe('error');
    if (error.type === 'error') {
      expect(error.code).toBe('session-timeout');
    }

    const closed = await viewer.client.closed;
    expect(closed.code).toBe(CloseCode.SessionTimeout);
    expect(closed.reason).toContain('session timeout');
  });
});
