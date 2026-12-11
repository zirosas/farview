import {
  type ApproveSessionResponse,
  type ClaimSessionResponse,
  type CreateSessionResponse,
  type DeviceRecord,
  type GetSessionResponse,
  type ListDevicesResponse,
  type PairingErrorBody,
  type PairingSessionView,
  type RegisterDeviceResponse,
} from '../../shared/pairing';
import { buildHttpUrl, isValidSignalingUrl } from '../utils/signalingUrl';

/**
 * Typed client for the FarView pairing/device API.
 *
 * Both phones pass their Supabase access token, resolved per request.
 * Camera pairing also requires its saved device credential or, before
 * registration, the locally generated camera secret.
 */

export type PairingApiErrorCode =
  | 'invalid-request'
  | 'unauthorized'
  | 'account-mismatch'
  | 'forbidden'
  | 'not-found'
  | 'expired'
  | 'already-used'
  | 'max-attempts'
  | 'rate-limited'
  | 'already-claimed'
  | 'invalid-state'
  | 'no-home'
  | 'camera-id-in-use'
  | 'device-revoked'
  | 'network'
  | 'unavailable';

export class PairingApiError extends Error {
  readonly code: PairingApiErrorCode;
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(
    code: PairingApiErrorCode,
    status: number,
    message?: string,
    retryAfterMs: number | null = null,
  ) {
    super(message ?? code);
    this.name = 'PairingApiError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface PairingClientConfig {
  signalingUrl: string;
  /** User access token or camera device token. */
  token?: string | null;
  /** Resolve a fresh token per request (viewers). */
  getToken?: () => Promise<string | null>;
  /** Existing camera credential, paired with the signed-in account token. */
  cameraToken?: string | null;
  /** Pre-registration camera secret. */
  cameraSecret?: string | null;
}

function requireUrl(config: PairingClientConfig): string {
  if (!isValidSignalingUrl(config.signalingUrl)) {
    throw new PairingApiError('invalid-request', 0, 'Worker URL is not configured');
  }
  return config.signalingUrl;
}

async function resolveToken(
  config: PairingClientConfig,
): Promise<string | null> {
  if (config.getToken) return config.getToken();
  return config.token ?? null;
}

async function call<T>(
  config: PairingClientConfig,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const base = requireUrl(config);
  const token = await resolveToken(config);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (config.cameraSecret) headers['x-camera-secret'] = config.cameraSecret;
  if (config.cameraToken) headers['x-camera-token'] = config.cameraToken;

  let response: Response;
  try {
    response = await fetch(buildHttpUrl(base, path), {
      method: init?.method ?? 'GET',
      headers,
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new PairingApiError('network', 0, 'Could not reach the server.');
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const errorBody = (body ?? {}) as PairingErrorBody;
    throw new PairingApiError(
      (errorBody.code ?? errorBody.error ?? 'unavailable') as PairingApiErrorCode,
      response.status,
      errorBody.message ?? errorBody.error ?? `HTTP ${response.status}`,
      errorBody.retryAfterMs ?? null,
    );
  }

  return body as T;
}

export function createPairingClient(config: PairingClientConfig) {
  return {
    /** Unregistered camera: open a session with a camera-generated secret. */
    openSession(input: {
      cameraId: string;
      clientId: string;
      name: string;
      cameraSecret: string;
    }): Promise<CreateSessionResponse> {
      return call<CreateSessionResponse>(config, '/pairing/open', {
        method: 'POST',
        body: input,
      });
    },

    /** Registered camera: account token plus device credential required. */
    createSession(): Promise<CreateSessionResponse> {
      return call<CreateSessionResponse>(config, '/pairing/sessions', {
        method: 'POST',
        body: {},
      });
    },

    claimSession(input: {
      token?: string;
      code?: string;
      viewerName: string;
    }): Promise<ClaimSessionResponse> {
      return call<ClaimSessionResponse>(config, '/pairing/claim', {
        method: 'POST',
        body: input,
      });
    },

    getSession(sessionId: string): Promise<PairingSessionView> {
      return call<GetSessionResponse>(
        config,
        `/pairing/sessions/${encodeURIComponent(sessionId)}`,
      ).then((body) => body.session);
    },

    approveSession(sessionId: string, platform?: string): Promise<ApproveSessionResponse> {
      return call<ApproveSessionResponse>(
        config,
        `/pairing/sessions/${encodeURIComponent(sessionId)}/approve`,
        { method: 'POST', body: { platform } },
      );
    },

    rejectSession(sessionId: string): Promise<void> {
      return call<{ session: PairingSessionView }>(
        config,
        `/pairing/sessions/${encodeURIComponent(sessionId)}/reject`,
        { method: 'POST', body: {} },
      ).then(() => undefined);
    },

    cancelSession(sessionId: string): Promise<void> {
      return call<unknown>(
        config,
        `/pairing/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' },
      ).then(() => undefined);
    },

    registerViewerDevice(input: {
      clientId: string;
      name: string;
      platform: string;
    }): Promise<DeviceRecord> {
      return call<RegisterDeviceResponse>(config, '/devices/register', {
        method: 'POST',
        body: input,
      }).then((body) => body.device);
    },

    listDevices(clientId?: string): Promise<ListDevicesResponse> {
      const query = clientId
        ? `?clientId=${encodeURIComponent(clientId)}`
        : '';
      return call<ListDevicesResponse>(config, `/devices${query}`);
    },

    renameDevice(deviceId: string, name: string): Promise<DeviceRecord> {
      return call<{ device: DeviceRecord }>(
        config,
        `/devices/${encodeURIComponent(deviceId)}`,
        { method: 'PATCH', body: { name } },
      ).then((body) => body.device);
    },

    removeDevice(deviceId: string): Promise<void> {
      return call<unknown>(
        config,
        `/devices/${encodeURIComponent(deviceId)}`,
        { method: 'DELETE' },
      ).then(() => undefined);
    },

    deleteAccount(): Promise<void> {
      return call<unknown>(config, '/account', { method: 'DELETE' }).then(
        () => undefined,
      );
    },
  };
}
