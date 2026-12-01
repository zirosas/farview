import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://farview.test';

describe('worker routing', () => {
  it('serves health checks', async () => {
    const response = await SELF.fetch(`${BASE}/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      auth: string;
      pairing: boolean;
    };
    expect(body.ok).toBe(true);
    expect(body.pairing).toBe(true);
    expect(body.auth).toBe('supabase');
  });

  it('answers CORS preflight requests', async () => {
    const response = await SELF.fetch(`${BASE}/devices`, {
      method: 'OPTIONS',
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('404s unknown routes', async () => {
    const response = await SELF.fetch(`${BASE}/nope`);
    expect(response.status).toBe(404);
  });

  it('rejects a plain HTTP request to /ws', async () => {
    const response = await SELF.fetch(`${BASE}/ws?cameraId=cam-1uv090`);
    expect(response.status).toBe(426);
  });

  it('rejects an invalid camera id', async () => {
    const response = await SELF.fetch(`${BASE}/ws?cameraId=not-a-camera`, {
      headers: { Upgrade: 'websocket' },
    });
    expect(response.status).toBe(400);
  });

  it('refuses pairing routes until Supabase is configured', async () => {
    // The test worker has no SUPABASE_URL / service role key.
    const response = await SELF.fetch(`${BASE}/pairing/claim`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer not-a-real-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: '123456', viewerName: 'Test' }),
    });
    expect(response.status).toBe(503);
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe('unavailable');
  });

  it('refuses WebSocket upgrades without auth configuration', async () => {
    const response = await SELF.fetch(`${BASE}/ws?cameraId=cam-1uv090`, {
      headers: { Upgrade: 'websocket' },
    });
    expect(response.status).toBe(503);
  });

  it('rejects an invalid room status camera id', async () => {
    const response = await SELF.fetch(
      `${BASE}/room-status?cameraId=unknown`,
    );
    expect(response.status).toBe(400);
  });
});
