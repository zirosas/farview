import {
  FATAL_CLOSE_CODES,
  PROTOCOL_VERSION,
  isServerMessage,
  type ClientMessage,
  type Role,
  type ServerMessage,
} from '../../shared/protocol';
import { TIMING } from '../config';
import type { LogLevel } from '../types';
import { buildWebSocketUrl } from '../utils/signalingUrl';

export type SignalingStatus =
  | 'idle'
  | 'connecting'
  | 'authenticating'
  | 'online'
  | 'reconnecting'
  | 'closed'
  | 'error';

export interface SignalingClientOptions {
  baseUrl: string;
  role: Role;
  cameraId: string;
  /**
   * Resolves the credential sent in `hello`. Viewers return their Supabase
   * access token (refreshed on demand); cameras return their device token.
   */
  getToken: () => Promise<string | null>;
  clientId: string;
  /** Stable device id, required for pairing-enforced rooms. */
  deviceId?: string;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: SignalingStatus, detail?: string) => void;
  onLog: (level: LogLevel, message: string) => void;
}

/**
 * WebSocket signaling client.
 *
 * Responsibilities:
 *  - hello / token handshake
 *  - heartbeat + watchdog
 *  - exponential-backoff reconnect (unless the server sent a fatal close code)
 *  - typed message dispatch
 */
export class SignalingClient {
  private readonly options: SignalingClientOptions;
  private readonly wsUrl: string;
  private readonly urlError: string | null;

  private ws: WebSocket | null = null;
  private stopped = false;
  private reconnectAttempt = 0;
  private lastFrameAt = 0;
  private helloReceived = false;

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private helloTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SignalingClientOptions) {
    this.options = options;
    let wsUrl = '';
    let urlError: string | null = null;
    try {
      wsUrl = buildWebSocketUrl(options.baseUrl, options.cameraId, options.deviceId);
    } catch (error) {
      urlError = error instanceof Error ? error.message : String(error);
    }
    this.wsUrl = wsUrl;
    this.urlError = urlError;
  }

  connect(): void {
    if (this.ws) return;
    if (this.urlError) {
      this.setStatus('error', this.urlError);
      this.options.onLog('error', `Invalid signaling URL: ${this.urlError}`);
      return;
    }
    this.stopped = false;
    this.open();
  }

  disconnect(reason = 'client disconnect'): void {
    this.stopped = true;
    this.clearTimers();
    this.clearReconnectTimer();
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try {
        socket.close(1000, reason);
      } catch {
        // Already closed.
      }
    }
    this.setStatus('closed', reason);
  }

  /** Force an immediate reconnect (used by the manual retry button). */
  reconnect(): void {
    if (this.urlError) {
      this.setStatus('error', this.urlError);
      return;
    }
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.clearTimers();
    this.clearReconnectTimer();
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try {
        socket.close(4000, 'manual reconnect');
      } catch {
        // Ignore.
      }
    }
    this.options.onLog('info', 'Manual signaling reconnect');
    this.open();
  }

  send(message: ClientMessage): boolean {
    const socket = this.ws;
    if (!socket || socket.readyState !== 1) {
      this.options.onLog(
        'warn',
        `Dropped ${message.type}: signaling is not connected`,
      );
      return false;
    }
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch (error) {
      this.options.onLog(
        'error',
        `Failed to send ${message.type}: ${describe(error)}`,
      );
      return false;
    }
  }

  // -------------------------------------------------------------------------

  private open(): void {
    if (this.stopped) return;

    this.setStatus(
      this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting',
      this.wsUrl,
    );

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.wsUrl);
    } catch (error) {
      this.options.onLog('error', `WebSocket create failed: ${describe(error)}`);
      this.scheduleReconnect(0, 'create failed');
      return;
    }

    this.ws = socket;
    this.helloReceived = false;
    this.lastFrameAt = Date.now();

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.lastFrameAt = Date.now();
      this.setStatus('authenticating', this.wsUrl);
      this.options.onLog('info', 'WebSocket open, sending hello');
      void (async () => {
        let token: string | null = null;
        try {
          token = await this.options.getToken();
        } catch {
          token = null;
        }
        if (this.ws !== socket) return;
        if (!token) {
          this.options.onLog('error', 'No authentication token available');
          socket.close(4001, 'missing token');
          return;
        }
        this.rawSend({
          type: 'hello',
          protocol: PROTOCOL_VERSION,
          role: this.options.role,
          cameraId: this.options.cameraId,
          token,
          clientId: this.options.clientId,
        });

        this.helloTimeout = setTimeout(() => {
          if (this.helloReceived) return;
          this.options.onLog('warn', 'hello timed out');
          socket.close(4000, 'hello timeout');
        }, TIMING.helloTimeoutMs);
      })();
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      this.lastFrameAt = Date.now();

      if (typeof event.data !== 'string') {
        this.options.onLog('warn', 'Ignored a non-text signaling frame');
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        this.options.onLog('warn', 'Ignored malformed signaling JSON');
        return;
      }

      if (!isServerMessage(parsed)) {
        this.options.onLog('warn', 'Ignored an unknown signaling message');
        return;
      }

      if (parsed.type === 'hello-ok') {
        this.helloReceived = true;
        this.reconnectAttempt = 0;
        this.clearHelloTimeout();
        this.startHeartbeat(socket);
        this.setStatus(
          'online',
          `camera ${parsed.cameraId} · peer ${parsed.peerOnline ? 'online' : 'offline'}`,
        );
        this.options.onLog(
          'info',
          `Signaling online (peer ${parsed.peerOnline ? 'online' : 'offline'})`,
        );
      }

      if (parsed.type === 'error') {
        this.options.onLog(
          parsed.code === 'session-timeout' ? 'warn' : 'error',
          `Server error [${parsed.code}]: ${parsed.message}`,
        );
      }

      this.options.onMessage(parsed);
    };

    socket.onerror = (event) => {
      if (this.ws !== socket) return;
      const message =
        typeof event === 'object' && event !== null && 'message' in event
          ? String((event as { message?: unknown }).message ?? 'unknown')
          : 'unknown';
      this.options.onLog('warn', `WebSocket error: ${message}`);
    };

    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.clearTimers();

      if (this.stopped) return;

      if (FATAL_CLOSE_CODES.has(event.code)) {
        this.stopped = true;
        const detail = event.reason || `closed with code ${event.code}`;
        this.setStatus('error', detail);
        this.options.onLog('error', `Signaling closed: ${detail}`);
        return;
      }

      this.scheduleReconnect(event.code, event.reason);
    };
  }

  private startHeartbeat(socket: WebSocket): void {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws !== socket) return;

      this.rawSend({ type: 'ping', t: Date.now() });

      if (Date.now() - this.lastFrameAt > TIMING.watchdogMs) {
        this.options.onLog('warn', 'Heartbeat watchdog fired');
        socket.close(4000, 'heartbeat watchdog');
      }
    }, TIMING.heartbeatMs);
  }

  private scheduleReconnect(code: number, reason: string): void {
    if (this.stopped || this.reconnectTimer) return;

    this.reconnectAttempt += 1;
    const exponent = Math.min(this.reconnectAttempt - 1, 5);
    const base = Math.min(
      TIMING.reconnectMaxMs,
      TIMING.reconnectMinMs * 2 ** exponent,
    );
    const delay = Math.round(base * (0.8 + Math.random() * 0.4));

    const detail = `closed ${code}${reason ? ` (${reason})` : ''} — retry in ${delay} ms`;
    this.setStatus('reconnecting', detail);
    this.options.onLog('warn', `Signaling ${detail}`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private rawSend(message: ClientMessage): void {
    const socket = this.ws;
    if (!socket || socket.readyState !== 1) return;
    try {
      socket.send(JSON.stringify(message));
    } catch (error) {
      this.options.onLog(
        'error',
        `Failed to send ${message.type}: ${describe(error)}`,
      );
    }
  }

  private setStatus(status: SignalingStatus, detail?: string): void {
    this.options.onStatus(status, detail);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearHelloTimeout(): void {
    if (this.helloTimeout) {
      clearTimeout(this.helloTimeout);
      this.helloTimeout = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    this.clearHelloTimeout();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
