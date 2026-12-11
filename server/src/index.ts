import { isValidCameraId } from '../../shared/pairing';
import { PROTOCOL_VERSION } from '../../shared/protocol';
import type { Env } from './env';
import { Room } from './room';
import {
  cameraDeviceByRoom,
  handlePairingRoute,
} from './pairing';
import {
  authContext,
  sbRpc,
  supabaseConfigured,
  type AuthContext,
} from './supabase';
import { handleTurnRoute } from './turn';

export { Room } from './room';
export { PairingRegistry } from './pairing';

/**
 * FarView signaling Worker.
 *
 * Routes:
 *   GET    /health                     - liveness probe
 *   POST   /pairing/open               - unregistered camera: open QR/code session
 *   POST   /pairing/sessions           - camera: open session (device token)
 *   POST   /pairing/claim              - signed-in viewer: claim by token/code
 *   GET    /pairing/sessions/:id       - camera/viewer: poll status
 *   POST   /pairing/sessions/:id/approve|reject
 *   DELETE /pairing/sessions/:id       - cancel
 *   POST   /devices/register           - signed-in viewer: register this device
 *   GET    /devices                    - signed-in viewer: devices + cameras
 *   PATCH  /devices/:id                - rename
 *   DELETE /devices/:id                - remove + revoke
 *   DELETE /account                    - delete the signed-in account
 *   GET    /turn-credentials           - short-lived TURN credentials (auth)
 *   GET    /room-status?cameraId=      - live presence
 *   GET    /ws?cameraId=               - WebSocket, forwarded to the Room DO
 *
 * Viewers authenticate with their Supabase access token. Cameras use the
 * device token issued at first pairing. Pairing tokens/codes only ever travel
 * in request/response bodies, never in URLs.
 */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    'authorization, content-type, x-camera-secret, x-camera-token, x-device-platform',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === '/health') {
      return json(
        {
          ok: true,
          service: 'farview-signaling',
          protocol: PROTOCOL_VERSION,
          pairing: true,
          auth: 'supabase',
          time: new Date().toISOString(),
        },
        200,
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

    if (url.pathname === '/turn-credentials') {
      return withCors(await handleTurnRoute(request, env));
    }

    const pairingRoute = await handlePairingRoute(
      request,
      env,
      url.pathname,
      url.searchParams,
    );
    if (pairingRoute) return withCors(pairingRoute);

    if (url.pathname === '/room-status') {
      if (request.method !== 'GET') {
        return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
      }
      const statusCameraId = url.searchParams.get('cameraId');
      if (!statusCameraId || !isValidCameraId(statusCameraId)) {
        return json({ error: 'invalid cameraId' }, 400);
      }
      const auth = await authContext(request, env);
      if (!auth || !(await canViewRoom(env, auth, statusCameraId))) {
        return json({ error: 'unauthorized' }, 401);
      }
      const id = env.ROOMS.idFromName(statusCameraId);
      return withCors(
        await env.ROOMS.get(id).fetch(
          `https://room.do/status?cameraId=${encodeURIComponent(statusCameraId)}`,
        ),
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

    if (!supabaseConfigured(env)) {
      return json({ error: 'auth unavailable' }, 503);
    }

    // Reject unknown rooms early; the actual credential check happens in the
    // Room DO on the `hello` message.
    const camera = await cameraDeviceByRoom(env, cameraId).catch(() => null);
    if (!camera) {
      return json({ error: 'unknown camera' }, 403);
    }

    const id = env.ROOMS.idFromName(cameraId);
    return env.ROOMS.get(id).fetch(request);
  },
} satisfies ExportedHandler<Env>;

async function canViewRoom(
  env: Env,
  auth: AuthContext,
  cameraId: string,
): Promise<boolean> {
  if (auth.kind === 'camera') {
    return auth.device.camera_id === cameraId;
  }
  try {
    return await sbRpc<boolean>(env, 'can_view', {
      p_camera_id: cameraId,
      p_user_id: auth.user.userId,
    });
  } catch {
    return false;
  }
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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
      ...CORS,
      ...headers,
    },
  });
}
