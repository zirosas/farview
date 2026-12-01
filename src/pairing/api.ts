import {
  PAIRING_SESSION_TTL_MS,
  type ApproveSessionResponse,
  type ClaimSessionResponse,
  type CreateSessionResponse,
  type DeviceRecord,
  type GetSessionResponse,
  type ListDevicesResponse,
  type PairedCamera,
  type PairingSessionView,
  type RegisterDeviceRequest,
  type RegisterDeviceResponse,
} from '../../shared/pairing';
import { buildHttpUrl, isValidSignalingUrl } from '../utils/signalingUrl';

/**
 * Typed client for the FarView pairing API. All calls carry the shared
 * bearer token; pairing tokens and codes only travel inside bodies.
 */

export type PairingApiErrorCode =
  | 'invalid-request'
  | 'unauthorized'
  | 'not-found'
  | 'expired'
  | 'already-used'
  | 'max-attempts'
  | 'rate-limited'
  | 'already-claimed'
  | 'invalid-state'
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
  token: string;
}

function requireUrl(config: PairingClientConfig): string {
  if (!isValidSignalingUrl(config.signalingUrl)) {
    throw new PairingApiError('invalid-request', 0, 'Worker URL is not configured');
  }
  return config.signalingUrl;
}

async function call<T>(
  config: PairingClientConfig,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const base = requireUrl(config);
  const response = await fetch(buildHttpUrl(base, path), {
    method: init?.method ?? 'GET',
    headers: {
      authorization: `Bearer ${config.token}`,
      ...(init?.body !== undefined
        ? { 'content-type': 'application/json' }
        : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const payload = body as {
      error?: string;
      message?: string;
      retryAfterMs?: number;
    } | null;
    throw new PairingApiError(
      (payload?.error as PairingApiErrorCode) ?? 'unavailable',
      response.status,
      payload?.message,
      payload?.retryAfterMs ?? null,
    );
  }

  return body as T;
}

export function createPairingClient(config: PairingClientConfig) {
  return {
    registerDevice(request: RegisterDeviceRequest): Promise<DeviceRecord> {
      return call<RegisterDeviceResponse>(config, '/devices/register', {
        method: 'POST',
        body: request,
      }).then((body) => body.device);
    },

    createPairingSession(
      cameraDeviceId: string,
    ): Promise<CreateSessionResponse> {
      return call<CreateSessionResponse>(config, '/pairing/sessions', {
        method: 'POST',
        body: { cameraDeviceId },
      });
    },

    claimSession(input: {
      token?: string;
      code?: string;
      viewerDeviceId: string;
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

    approveSession(
      sessionId: string,
      cameraDeviceId: string,
    ): Promise<ApproveSessionResponse> {
      return call<ApproveSessionResponse>(
        config,
        `/pairing/sessions/${encodeURIComponent(sessionId)}/approve`,
        { method: 'POST', body: { cameraDeviceId } },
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

    listPairedCameras(viewerDeviceId: string): Promise<PairedCamera[]> {
      return call<ListDevicesResponse>(
        config,
        `/devices?viewerDeviceId=${encodeURIComponent(viewerDeviceId)}`,
      ).then((body) => body.cameras);
    },

    revokePairing(pairingId: string): Promise<void> {
      return call<unknown>(
        config,
        `/device-pairings/${encodeURIComponent(pairingId)}`,
        { method: 'DELETE' },
      ).then(() => undefined);
    },

    renameDevice(deviceId: string, name: string): Promise<void> {
      return call<unknown>(config, `/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PATCH',
        body: { name, platform: '' },
      }).then(() => undefined);
    },

    /**
     * Remove this device's registry entry together with every pairing and
     * pending session that references it. Works for cameras and viewers;
     * an already-absent device resolves successfully.
     */
    async unregisterDevice(deviceId: string): Promise<void> {
      try {
        await call<unknown>(
          config,
          `/registry/devices/${encodeURIComponent(deviceId)}`,
          { method: 'DELETE' },
        );
      } catch (caught) {
        if (caught instanceof PairingApiError && caught.status === 404) {
          return;
        }
        throw caught;
      }
    },
  };
}

export { PAIRING_SESSION_TTL_MS };
