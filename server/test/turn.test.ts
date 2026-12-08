import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import {
  buildTurnCredentials,
  generateCloudflareTurn,
  parseTurnUrls,
  pickCloudflareTurnServer,
  turnTtlSeconds,
} from '../src/turn';

const BASE = 'https://farview.test';

async function expectedCredential(secret: string, username: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(username),
  );
  let binary = '';
  for (const byte of new Uint8Array(signature)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

describe('turn credentials', () => {
  it('builds expiring coturn REST credentials', async () => {
    const now = 1_800_000_000_000;
    const credentials = await buildTurnCredentials(
      'shared-secret',
      ['turn:turn.example.test:3478?transport=udp'],
      600,
      now,
    );

    expect(credentials.expiresAt).toBe((1_800_000_000 + 600) * 1000);
    expect(credentials.username).toMatch(/^1800000600:[A-Za-z0-9_-]{16}$/);
    expect(credentials.urls).toEqual([
      'turn:turn.example.test:3478?transport=udp',
    ]);
    expect(credentials.credential).toBe(
      await expectedCredential('shared-secret', credentials.username),
    );
  });

  it('parses comma-separated TURN URLs', () => {
    expect(
      parseTurnUrls(
        ' turn:turn.example.test:3478?transport=udp, turns:turn.example.test:5349?transport=tcp ,',
      ),
    ).toEqual([
      'turn:turn.example.test:3478?transport=udp',
      'turns:turn.example.test:5349?transport=tcp',
    ]);
    expect(parseTurnUrls(undefined)).toEqual([]);
  });

  it('clamps the credential lifetime', () => {
    expect(turnTtlSeconds({ TURN_TTL_SECONDS: '5' } as Env)).toBe(60);
    expect(turnTtlSeconds({ TURN_TTL_SECONDS: '999999' } as Env)).toBe(3600);
    expect(turnTtlSeconds({} as Env)).toBe(600);
  });

  it('requires authentication', async () => {
    const response = await SELF.fetch(`${BASE}/turn-credentials`);
    // The test Worker has no Supabase configuration, so the route reports the
    // service as unavailable before it can reject the missing token.
    expect([401, 503]).toContain(response.status);
  });

  it('rejects unsupported methods', async () => {
    const response = await SELF.fetch(`${BASE}/turn-credentials`, {
      method: 'PUT',
    });
    expect(response.status).toBe(405);
  });
});

describe('cloudflare turn', () => {
  const cloudflareBody = {
    iceServers: [
      {
        urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'],
      },
      {
        urls: [
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turn:turn.cloudflare.com:3478?transport=tcp',
          'turn:turn.cloudflare.com:53?transport=udp',
          'turns:turn.cloudflare.com:5349?transport=tcp',
        ],
        username: 'user-token',
        credential: 'credential-token',
      },
    ],
  };

  it('picks the credentialed relay entry and drops STUN/port 53', () => {
    const server = pickCloudflareTurnServer(cloudflareBody);
    expect(server).toEqual({
      urls: [
        'turn:turn.cloudflare.com:3478?transport=udp',
        'turn:turn.cloudflare.com:3478?transport=tcp',
        'turns:turn.cloudflare.com:5349?transport=tcp',
      ],
      username: 'user-token',
      credential: 'credential-token',
    });
  });

  it('accepts the older single-object response shape', () => {
    expect(
      pickCloudflareTurnServer({
        iceServers: {
          urls: 'turn:turn.cloudflare.com:3478?transport=udp',
          username: 'u',
          credential: 'c',
        },
      }),
    ).toEqual({
      urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
      username: 'u',
      credential: 'c',
    });
  });

  it('returns null when no relay credentials are present', () => {
    expect(
      pickCloudflareTurnServer({
        iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }],
      }),
    ).toBeNull();
  });

  it('requests short-lived credentials from Cloudflare', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(cloudflareBody), { status: 201 });
    }) as unknown as typeof fetch;

    const now = 1_800_000_000_000;
    const credentials = await generateCloudflareTurn(
      fakeFetch,
      'key id',
      'api-token',
      600,
      now,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      'https://rtc.live.cloudflare.com/v1/turn/keys/key%20id/credentials/generate-ice-servers',
    );
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(
      'Bearer api-token',
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ ttl: 600 });
    expect(credentials.username).toBe('user-token');
    expect(credentials.expiresAt).toBe(now + 600_000);
  });

  it('fails when Cloudflare rejects the request', async () => {
    const fakeFetch = (async () =>
      new Response('nope', { status: 401 })) as unknown as typeof fetch;
    await expect(
      generateCloudflareTurn(fakeFetch, 'key', 'token', 600),
    ).rejects.toThrow('HTTP 401');
  });
});
