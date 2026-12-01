import {
  CloseCode,
  PROTOCOL_VERSION,
  isSignalPayload,
  parseClientMessage,
  tokensMatch,
  type ClientMessage,
  type ErrorCode,
  type HelloMessage,
  type Role,
  type ServerMessage,
  type SignalPayload,
} from '../../shared/protocol';
import { isCameraAllowed, parseDuration, type Env } from './env';

/** How often the Durable Object wakes up to check heartbeats. */
const SWEEP_INTERVAL_MS = 10_000;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 30_000;
const DEFAULT_SESSION_MAX_MS = 30 * 60_000;

interface SocketMeta {
  cameraId: string;
  role: Role | 'pending';
  clientId: string;
  /** Stable app-install device id, when the client provides one. */
  deviceId: string | null;
  connectedAt: number;
  lastSeen: number;
}

function cameraIdSupplied(url: URL): boolean {
  return url.searchParams.has('cameraId');
}

/**
 * One Room Durable Object per cameraId.
 *
 * Uses the WebSocket Hibernation API: sockets survive DO eviction and the
 * object only wakes for messages, alarms, or close events. All per-socket
 * state lives in the socket attachment.
 */
export class Room implements DurableObject {
  private readonly ctx: DurableObjectState;
  private readonly env: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const upgrade = request.headers.get('Upgrade');
    const url = new URL(request.url);

    // Non-upgrade request: room status probe (used by the pairing registry).
    if (upgrade?.toLowerCase() !== 'websocket') {
      if (request.method !== 'GET') {
        return json({ error: 'expected a WebSocket upgrade' }, 426);
      }
      const cameraId = url.searchParams.get('cameraId');
      if (!cameraId) {
        return json({ error: 'cameraId is required' }, 400);
      }
      return json(
        {
          cameraId,
          cameraOnline: this.peers('camera').length > 0,
          viewers: this.peers('viewer').length,
        },
        200,
      );
    }

    if (!cameraIdSupplied(url)) {
      return json({ error: 'cameraId is required' }, 400);
    }

    const cameraId = url.searchParams.get('cameraId');
    if (!cameraId) {
      return json({ error: 'cameraId is required' }, 400);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const now = Date.now();
    const meta: SocketMeta = {
      cameraId,
      role: 'pending',
      clientId: '',
      deviceId: url.searchParams.get('deviceId'),
      connectedAt: now,
      lastSeen: now,
    };
    server.serializeAttachment(meta);
    this.ctx.acceptWebSocket(server);

    await this.ensureAlarm();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const meta = this.meta(ws);
    if (!meta) {
      ws.close(CloseCode.ProtocolError, 'missing socket state');
      return;
    }

    if (typeof message !== 'string') {
      this.reject(ws, 'bad-request', 'binary messages are not supported');
      return;
    }

    const parsed = parseClientMessage(message);
    if (!parsed) {
      this.reject(ws, 'bad-request', 'malformed message');
      return;
    }

    // Any valid frame counts as a heartbeat, including pings and signals.
    meta.lastSeen = Date.now();
    ws.serializeAttachment(meta);

    if (parsed.type === 'hello') {
      await this.onHello(ws, meta, parsed);
      return;
    }

    if (meta.role === 'pending' || meta.clientId === '') {
      this.reject(ws, 'unauthorized', 'send hello before any other message');
      return;
    }

    await this.onAuthenticatedMessage(ws, meta, parsed);
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    const meta = this.meta(ws);
    if (!meta || meta.role === 'pending') return;

    if (meta.role === 'camera') {
      // Only tell viewers the camera is gone if no newer camera replaced it.
      if (this.peers('camera', ws).length === 0) {
        for (const viewer of this.peers('viewer')) {
          this.send(viewer, {
            type: 'peer-status',
            role: 'camera',
            online: false,
            peerId: null,
          });
        }
      }
    } else if (this.peers('viewer', ws).length === 0) {
      for (const camera of this.peers('camera')) {
        this.send(camera, {
          type: 'viewer-left',
          viewerId: meta.clientId,
          reason: reason || `closed:${code}`,
        });
      }
    }

    if (this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAlarm();
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    const meta = this.meta(ws);
    console.error('farview websocket error', {
      cameraId: meta?.cameraId,
      role: meta?.role,
      clientId: meta?.clientId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const heartbeatTimeout = parseDuration(
      this.env.HEARTBEAT_TIMEOUT_MS,
      DEFAULT_HEARTBEAT_TIMEOUT_MS,
    );
    const sessionMax = parseDuration(
      this.env.SESSION_MAX_MS,
      DEFAULT_SESSION_MAX_MS,
    );

    let alive = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const meta = this.meta(ws);
      if (!meta) {
        ws.close(CloseCode.ProtocolError, 'missing socket state');
        continue;
      }

      if (now - meta.lastSeen > heartbeatTimeout) {
        ws.close(CloseCode.HeartbeatTimeout, 'heartbeat timeout');
        continue;
      }

      if (
        meta.role === 'viewer' &&
        sessionMax > 0 &&
        now - meta.connectedAt > sessionMax
      ) {
        this.send(ws, {
          type: 'error',
          code: 'session-timeout',
          message: 'viewer session exceeded the configured maximum',
        });
        ws.close(CloseCode.SessionTimeout, 'session timeout');
        continue;
      }

      alive += 1;
    }

    if (alive > 0) {
      await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    }
  }

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------

  private async onHello(
    ws: WebSocket,
    meta: SocketMeta,
    msg: HelloMessage,
  ): Promise<void> {
    if (meta.role !== 'pending') {
      this.reject(ws, 'bad-request', 'hello was already sent');
      return;
    }
    if (msg.protocol !== PROTOCOL_VERSION) {
      this.reject(
        ws,
        'protocol-mismatch',
        `server speaks protocol v${PROTOCOL_VERSION}`,
      );
      return;
    }
    if (msg.cameraId !== meta.cameraId) {
      this.reject(ws, 'camera-not-found', 'cameraId does not match the room');
      return;
    }
    // Room access was already validated by the Worker (/ws route) against the
    // legacy allowlist or the pairing registry; pairing enforcement for
    // registered cameras happens in enforcePairing below.
    if (!this.env.AUTH_TOKEN) {
      this.reject(ws, 'server-misconfigured', 'AUTH_TOKEN is not set');
      return;
    }
    if (!tokensMatch(msg.token, this.env.AUTH_TOKEN)) {
      this.reject(ws, 'unauthorized', 'invalid token');
      return;
    }

    // Pairing enforcement: cameras registered through device pairing only
    // accept their own camera device, and viewers must hold an active
    // pairing. Unregistered rooms keep the legacy allowlist behaviour.
    if (!(await this.enforcePairing(ws, meta, msg))) {
      return;
    }

    // Newest connection wins. This makes reconnects deterministic: a stale
    // socket that has not yet hit the heartbeat timeout cannot block a phone
    // that just came back online.
    for (const peer of this.peers(msg.role, ws)) {
      peer.close(
        CloseCode.Replaced,
        `${msg.role} replaced by a newer connection`,
      );
    }

    const now = Date.now();
    meta.role = msg.role;
    meta.clientId = msg.clientId;
    meta.connectedAt = now;
    meta.lastSeen = now;
    ws.serializeAttachment(meta);

    const peerRole: Role = msg.role === 'camera' ? 'viewer' : 'camera';
    const peer = this.peers(peerRole, ws)[0] ?? null;
    const peerMeta = peer ? this.meta(peer) : null;

    this.send(ws, {
      type: 'hello-ok',
      protocol: PROTOCOL_VERSION,
      role: msg.role,
      cameraId: meta.cameraId,
      selfId: meta.clientId,
      peerId: peerMeta?.clientId ?? null,
      peerOnline: peerMeta !== null,
      serverTime: now,
    });

    if (msg.role === 'camera') {
      if (peer && peerMeta) {
        // The viewer is already waiting: start the on-demand stream now.
        this.send(ws, {
          type: 'viewer-joined',
          viewerId: peerMeta.clientId,
        });
        this.send(peer, {
          type: 'peer-status',
          role: 'camera',
          online: true,
          peerId: meta.clientId,
        });
      }
    } else {
      this.send(ws, {
        type: 'peer-status',
        role: 'camera',
        online: peerMeta !== null,
        peerId: peerMeta?.clientId ?? null,
      });
      if (peer && peerMeta) {
        this.send(peer, {
          type: 'viewer-joined',
          viewerId: meta.clientId,
        });
      }
    }

    await this.ensureAlarm();
  }

  private async enforcePairing(
    ws: WebSocket,
    meta: SocketMeta,
    msg: HelloMessage,
  ): Promise<boolean> {
    const registry = this.env.PAIRING;
    if (!registry) return true;

    const base = 'https://pairing.do';
    let registration: {
      device?: {
        id: string;
        name: string;
        type: string;
        cameraId: string | null;
      };
    };
    try {
      const response = await registry
        .get(registry.idFromName('primary'))
        .fetch(
          `${base}/camera-by-room/${encodeURIComponent(meta.cameraId)}`,
        );
      if (response.status === 404) return true; // legacy allowlist camera
      if (!response.ok) {
        this.reject(ws, 'server-misconfigured', 'pairing registry unavailable');
        return false;
      }
      registration = (await response.json()) as typeof registration;
    } catch {
      this.reject(ws, 'server-misconfigured', 'pairing registry unavailable');
      return false;
    }

    const device = registration.device;
    if (!device || device.type !== 'camera') return true;

    if (msg.role === 'camera') {
      if (meta.deviceId !== device.id) {
        this.reject(ws, 'unauthorized', 'not the paired camera device');
        return false;
      }
      return true;
    }

    if (!meta.deviceId) {
      this.reject(ws, 'unauthorized', 'viewer device id is required');
      return false;
    }
    const accessUrl = new URL(`${base}/access`);
    accessUrl.searchParams.set('cameraId', meta.cameraId);
    accessUrl.searchParams.set('viewerDeviceId', meta.deviceId);
    const accessResponse = await registry
      .get(registry.idFromName('primary'))
      .fetch(accessUrl.toString());
    if (!accessResponse.ok) {
      this.reject(ws, 'server-misconfigured', 'pairing registry unavailable');
      return false;
    }
    const access = (await accessResponse.json()) as { paired?: boolean };
    if (access.paired !== true) {
      this.reject(ws, 'unauthorized', 'viewer device is not paired');
      return false;
    }
    return true;
  }

  private async onAuthenticatedMessage(
    ws: WebSocket,
    meta: SocketMeta,
    msg: Exclude<ClientMessage, HelloMessage>,
  ): Promise<void> {
    switch (msg.type) {
      case 'ping':
        this.send(ws, {
          type: 'pong',
          t: msg.t,
          serverTime: Date.now(),
        });
        return;

      case 'signal':
        this.relaySignal(ws, meta, msg.to, msg.data);
        return;

      case 'request-stream': {
        if (meta.role !== 'viewer') {
          this.reject(ws, 'bad-request', 'only a viewer can request a stream');
          return;
        }
        const camera = this.peers('camera', ws)[0];
        if (!camera) {
          this.sendError(ws, 'not-connected', 'camera is offline');
          return;
        }
        this.send(camera, {
          type: 'stream-requested',
          viewerId: meta.clientId,
        });
        return;
      }

      case 'stop-stream': {
        if (meta.role !== 'camera') {
          this.reject(ws, 'bad-request', 'only a camera can stop a stream');
          return;
        }
        for (const viewer of this.peers('viewer', ws)) {
          this.send(viewer, {
            type: 'stream-stopped',
            reason: 'stopped by camera',
          });
          viewer.close(CloseCode.StoppedByCamera, 'stopped by camera');
        }
        return;
      }

      case 'bye':
        ws.close(CloseCode.Normal, 'client bye');
        return;
    }
  }

  private relaySignal(
    ws: WebSocket,
    meta: SocketMeta,
    to: string,
    data: SignalPayload,
  ): void {
    if (!isSignalPayload(data)) {
      this.reject(ws, 'bad-request', 'invalid signal payload');
      return;
    }

    const target = this.peers('camera', ws)
      .concat(this.peers('viewer', ws))
      .find((candidate) => this.meta(candidate)?.clientId === to);

    if (!target) {
      this.sendError(ws, 'not-connected', 'peer is not connected');
      return;
    }

    const targetMeta = this.meta(target);
    if (!targetMeta || targetMeta.role === meta.role) {
      this.sendError(ws, 'bad-request', 'signals must go to the opposite role');
      return;
    }

    this.send(target, {
      type: 'signal',
      from: meta.clientId,
      data,
    });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private meta(ws: WebSocket): SocketMeta | null {
    const value = ws.deserializeAttachment();
    if (
      typeof value !== 'object' ||
      value === null ||
      typeof (value as SocketMeta).cameraId !== 'string'
    ) {
      return null;
    }
    return value as SocketMeta;
  }

  private peers(role: Role, exclude?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws === exclude) return false;
      return this.meta(ws)?.role === role;
    });
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch (error) {
      console.error('farview send failed', error);
    }
  }

  private sendError(ws: WebSocket, code: ErrorCode, message: string): void {
    this.send(ws, { type: 'error', code, message });
  }

  private reject(ws: WebSocket, code: ErrorCode, message: string): void {
    this.sendError(ws, code, message);
    ws.close(CloseCode.Rejected, code);
  }

  private async ensureAlarm(): Promise<void> {
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) {
      await this.ctx.storage.setAlarm(Date.now() + SWEEP_INTERVAL_MS);
    }
  }
}

function json(value: unknown, status: number): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
