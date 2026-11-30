import {
  PROTOCOL_VERSION,
  isValidCameraId,
  tokensMatch,
} from '../../shared/protocol';
import {
  allowedCameraIds,
  isCameraAllowed,
  type Env,
} from './env';
import { Room } from './room';

export { Room };

/**
 * FarView signaling Worker.
 *
 * Routes:
 *   GET /health           - liveness probe
 *   GET /ws?cameraId=...  - WebSocket upgrade, forwarded to the camera's Room DO
 *
 * The token is never put in the URL; it is validated in the first `hello`
 * message inside the Durable Object.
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

    if (url.pathname === '/cameras') {
      if (request.method !== 'GET') {
        return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
      }
      const token = request.headers
        .get('authorization')
        ?.replace(/^Bearer\s+/i, '') ?? '';
      if (!tokensMatch(token, env.AUTH_TOKEN)) {
        return json({ error: 'unauthorized' }, 401);
      }
      return json({ cameras: allowedCameraIds(env) }, 200, {
        'access-control-allow-origin': '*',
      });
    }

    if (url.pathname !== '/ws') {
      return json({ error: 'not found' }, 404);
    }

    if (request.method !== 'GET') {
      return json({ error: 'method not allowed' }, 405, { allow: 'GET' });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'expected a WebSocket upgrade' }, 426);
    }

    const cameraId = url.searchParams.get('cameraId');
    if (!cameraId || !isValidCameraId(cameraId)) {
      return json({ error: 'invalid cameraId' }, 400);
    }

    if (!isCameraAllowed(env, cameraId)) {
      return json({ error: 'unknown camera' }, 403);
    }

    const id = env.ROOMS.idFromName(cameraId);
    return env.ROOMS.get(id).fetch(request);
  },
} satisfies ExportedHandler<Env>;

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
