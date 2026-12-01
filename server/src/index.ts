import {
  PROTOCOL_VERSION,
  isValidCameraId,
  tokensMatch,
} from '../../shared/protocol';
import {
  isValidDeviceId,
  type PairingErrorBody,
} from '../../shared/pairing';
import {
  allowedCameraIds,
  isCameraAllowed,
  type Env,
} from './env';
import { Room } from './room';

export { Room } from './room';
export { PairingRegistry } from './pairing';
/**
 * FarView signaling Worker.
 *
 * Routes:
 *   GET    /health                     - liveness probe
 *   GET    /cameras                    - legacy allowlist (shared token)
 *   POST   /devices/register           - register a camera/viewer device
 *   POST   /pairing/sessions           - camera: create QR + code session
 *   POST   /pairing/claim              - viewer: claim by token or code
 *   GET    /pairing/sessions/:id       - poll pairing status
 *   POST   /pairing/sessions/:id/approve|reject - camera decision
 *   DELETE /pairing/sessions/:id       - cancel session
 *   GET    /devices                    - cameras paired to a viewer device
 *   PATCH  /devices/:id                - rename a device
 *   DELETE /device-pairings/:id        - revoke a pairing
 *   GET    /ws?cameraId=&deviceId=     - WebSocket, forwarded to the Room DO
 *
 * All JSON endpoints require the shared bearer token. Pairing tokens and
 * codes are only ever present in request/response bodies, never in URLs.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return json(
        {
          ok: true,
          service: 'farview-signaling',
          protocol: PROTOCOL_VERSION,
          pairing: true,
          time: new Date().toISOString(),
        },
        200,
        { 'access-control-allow-origin': '*' },
      );
    }

    if (url.pathname === '/') {
      return new Response(
        'FarView signaling server. Connect to /ws?cameraId=<id>.',
        {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        },
      );
    }

    // /ws performs its own authentication inside the Room DO via the first
    // `hello` message, so the shared token must not be required here.
    const requiresBearer =
      url.pathname !== '/ws' && url.pathname !== '/health';

    if (requiresBearer && !isAuthorized(request, env)) {
      return json({ error: 'unauthorized' }, 401);
    }

    if (url.pathname === '/cameras') {
      if (request.method !== 'GET') {
        return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
      }
      return json({ cameras: allowedCameraIds(env) }, 200, {
        'access-control-allow-origin': '*',
      });
    }

    // -----------------------------------------------------------------------
    // Device pairing API
    // -----------------------------------------------------------------------

    if (!env.PAIRING) {
      // Pairing disabled in this deployment.
      if (isPairingRoute(url.pathname)) {
        return json({ error: 'pairing unavailable' }, 503);
      }
    } else {
      const pairingRoute = await handlePairingRoute(
        request,
        env,
        url.pathname,
        url.searchParams,
      );
      if (pairingRoute) return pairingRoute;
    }

    if (url.pathname === '/room-status') {
      if (request.method !== 'GET') {
        return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
      }
      const statusCameraId = url.searchParams.get('cameraId');
      if (!statusCameraId || !isValidCameraId(statusCameraId)) {
        return json({ error: 'invalid cameraId' }, 400);
      }
      const id = env.ROOMS.idFromName(statusCameraId);
      return env.ROOMS.get(id).fetch(
        `https://room.do/status?cameraId=${encodeURIComponent(statusCameraId)}`,
      );
    }

    if (url.pathname !== '/ws') {
      return json({ error: 'not found' }, 404);
    }

    if (request.method !== 'GET') {
      return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
    }

    const cameraId = url.searchParams.get('cameraId');
    if (!cameraId || !isValidCameraId(cameraId)) {
      return json({ error: 'invalid cameraId' }, 400);
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'expected a WebSocket upgrade' }, 426);
    }

    if (!(await isRoomAccessible(env, cameraId))) {
      return json({ error: 'unknown camera' }, 403);
    }

    const id = env.ROOMS.idFromName(cameraId);
    return env.ROOMS.get(id).fetch(request);
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function isAuthorized(request: Request, env: Env): boolean {
  const token = request.headers
    .get('authorization')
    ?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return false;
  return tokensMatch(token, env.AUTH_TOKEN);
}

function isPairingRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/devices') ||
    pathname.startsWith('/pairing') ||
    pathname.startsWith('/device-pairings')
  );
}

// ---------------------------------------------------------------------------
// Pairing routes
// ---------------------------------------------------------------------------

async function handlePairingRoute(
  request: Request,
  env: Env,
  pathname: string,
  search: URLSearchParams,
): Promise<Response | null> {
  const registry = env.PAIRING;
  if (!registry) return null;
  const base = 'https://pairing.do';
  const method = request.method;

  const forward = async (
    path: string,
    body?: unknown,
    forwardMethod: string = method,
  ): Promise<Response> => {
    const response = await registry
      .get(registry.idFromName('primary'))
      .fetch(`${base}${path}`, {
        method: forwardMethod,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    const text = await response.text();
    const status = response.ok ? mapStatus(response.status) : response.status;
    return json(
      text ? (JSON.parse(text) as PairingErrorBody) : {},
      status,
      { 'access-control-allow-origin': '*' },
    );
  };

  if (method === 'POST' && pathname === '/devices/register') {
    const body = await readJson(request);
    if (!body) return json({ error: 'invalid-request' }, 400);
    return forward('/register', body);
  }

  if (method === 'PATCH' && pathname.startsWith('/devices/')) {
    const deviceId = pathname.slice('/devices/'.length);
    if (!isValidDeviceId(deviceId)) return json({ error: 'invalid-request' }, 400);
    const body = await readJson(request);
    if (!body) return json({ error: 'invalid-request' }, 400);
    return forward('/register', {
      deviceId,
      name: String(body.name ?? ''),
      type: 'camera',
      platform: String(body.platform ?? ''),
    });
  }

  if (method === 'POST' && pathname === '/pairing/sessions') {
    const body = await readJson(request);
    if (!body) return json({ error: 'invalid-request' }, 400);
    return forward('/sessions', body);
  }

  if (method === 'POST' && pathname === '/pairing/claim') {
    const body = await readJson(request);
    if (!body) return json({ error: 'invalid-request' }, 400);
    return forward('/claim', body);
  }

  const sessionMatch = /^\/pairing\/sessions\/([A-Za-z0-9_-]+)(\/(approve|reject))?$/.exec(
    pathname,
  );
  if (sessionMatch) {
    const sessionId = sessionMatch[1];
    if (method === 'GET') {
      return forward(`/sessions/${sessionId}`);
    }
    if (method === 'DELETE') {
      return forward(`/sessions/${sessionId}`, undefined, 'DELETE');
    }
    if (method === 'POST' && sessionMatch[3]) {
      const body = await readJson(request);
      if (!body) return json({ error: 'invalid-request' }, 400);
      return forward(`/sessions/${sessionId}/${sessionMatch[3]}`, body);
    }
    return json({ error: 'method not allowed' }, 405);
  }

  if (method === 'GET' && pathname === '/devices') {
    const viewerDeviceId = search.get('viewerDeviceId');
    if (!isValidDeviceId(viewerDeviceId)) {
      return json({ error: 'invalid-request' }, 400);
    }
    return forward(`/viewer-devices?viewerDeviceId=${encodeURIComponent(viewerDeviceId)}`);
  }

  const pairingMatch = /^\/device-pairings\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (pairingMatch && method === 'DELETE') {
    return forward(`/pairings/${pairingMatch[1]}`, undefined, 'DELETE');
  }

  // Registry administration (owner-only; same shared token).
  if (method === 'GET' && pathname === '/registry/devices') {
    return forward('/all-devices');
  }
  const deviceMatch = /^\/registry\/devices\/(.+)$/.exec(pathname);
  if (deviceMatch && method === 'DELETE') {
    const deviceId = deviceMatch[1] ?? '';
    return forward(`/all-devices/${encodeURIComponent(deviceId)}`, undefined, 'DELETE');
  }

  return null;
}

/** Map internal DO statuses to the public API statuses. */
function mapStatus(status: number): number {
  if (status === 200) return 200;
  if (status === 201) return 201;
  return status;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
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

// ---------------------------------------------------------------------------
// Room access
// ---------------------------------------------------------------------------

/**
 * A room is accessible when the camera id is on the legacy allowlist, or when
 * a camera device has been registered (and paired) for it via the pairing
 * registry.
 */
async function isRoomAccessible(env: Env, cameraId: string): Promise<boolean> {
  if (isCameraAllowed(env, cameraId)) return true;
  const registry = env.PAIRING;
  if (!registry) return false;
  try {
    const response = await registry
      .get(registry.idFromName('primary'))
      .fetch(`https://pairing.do/camera-by-room/${encodeURIComponent(cameraId)}`);
    if (response.status === 404) return false;
    if (!response.ok) return false;
    const body = (await response.json()) as {
      device?: { type?: string };
    };
    return body.device?.type === 'camera';
  } catch {
    return false;
  }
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
