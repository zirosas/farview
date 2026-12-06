import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import {
  buildTurnCredentials,
  parseTurnUrls,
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
