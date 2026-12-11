import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';

import { handlePairingRoute } from '../src/pairing';
import { sha256Hex, type DeviceRow, type PairingSessionRow } from '../src/supabase';
import type { Env } from '../src/env';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const deviceId = '44444444-4444-4444-8444-444444444444';
const secret = 'camera-local-secret-with-enough-entropy';
const deviceSecret = 'registered-camera-secret-long-enough';
const deviceToken = `fvd_${deviceId}.${deviceSecret}`;
const env = {
  SUPABASE_URL: 'https://supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  SUPABASE_JWT_SECRET: 'test-jwt-signing-secret-at-least-32-characters',
} as Env;

let session: PairingSessionRow;
let device: DeviceRow;
let rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
let ownerToken: string;
let otherToken: string;

async function token(userId: string) {
  return new SignJWT({ email: `${userId === owner ? 'owner' : 'other'}@example.test` })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
    .setIssuer(`${env.SUPABASE_URL}/auth/v1`).setAudience('authenticated')
    .setExpirationTime('5m').sign(new TextEncoder().encode(env.SUPABASE_JWT_SECRET));
}

async function route(path: string, bearer?: string, headers: Record<string, string> = {}, body: unknown = {}) {
  const request = new Request(`https://farview.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers },
    body: JSON.stringify(body),
  });
  return (await handlePairingRoute(request, env, path, new URLSearchParams()))!;
}

beforeEach(async () => {
  rpcCalls = [];
  ownerToken = await token(owner);
  otherToken = await token(other);
  session = {
    id: sessionId, camera_owner_id: owner, camera_owner_email: 'owner@example.test',
    home_id: deviceId, camera_device_id: null, camera_id: 'cam-testing123',
    camera_client_id: 'dev-testing123', camera_name: 'Camera',
    camera_secret_hash: await sha256Hex(secret), token_hash: 'token-hash', code_hash: 'code-hash',
    status: 'pending-approval', claimed_by: owner, claimed_by_name: 'Untrusted display name',
    attempts: 1, expires_at: new Date(Date.now() + 300000).toISOString(),
    consumed_at: null, created_at: new Date().toISOString(),
  };
  device = {
    id: deviceId, home_id: deviceId, client_id: 'dev-testing123', name: 'Camera', mode: 'camera',
    registered_by: owner, platform: 'android', camera_id: 'cam-testing123',
    device_token_hash: await sha256Hex(deviceSecret), last_seen_at: null, created_at: new Date().toISOString(),
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/auth/v1/user') return Response.json({}, { status: 401 });
    if (url.pathname === '/rest/v1/pairing_sessions') return Response.json([session]);
    const name = url.pathname.split('/rpc/')[1];
    const args = JSON.parse(init?.body as string ?? '{}');
    if (name) rpcCalls.push({ name, args });
    if (name === 'bump_rate_limit') return Response.json(true);
    if (name === 'camera_device_for_token') {
      return Response.json(args.p_device_id === device.id && args.p_token_hash === device.device_token_hash ? device : null);
    }
    if (name === 'pairing_open') return Response.json(session);
    if (name === 'pairing_approve') return Response.json([{ result: 'ok', session, device, issued_token: true }]);
    if (name === 'pairing_claim') return Response.json([{ result: 'account-mismatch', session }]);
    throw new Error(`Unexpected fetch: ${url}`);
  });
});

afterEach(() => vi.restoreAllMocks());

describe('camera pairing account authorization', () => {
  const openBody = { cameraId: 'cam-testing123', clientId: 'dev-testing123', name: 'Camera', cameraSecret: secret };

  it('rejects anonymous registration even with a camera secret', async () => {
    expect((await route('/pairing/open', undefined, { 'x-camera-secret': secret }, openBody)).status).toBe(401);
    expect(rpcCalls).toEqual([]);
  });

  it('binds registration to the verified token identity, ignoring body identity', async () => {
    const response = await route('/pairing/open', ownerToken, {}, { ...openBody, ownerId: other, ownerEmail: 'spoof@example.test' });
    expect(response.status).toBe(201);
    expect(rpcCalls.find(call => call.name === 'pairing_open')?.args).toMatchObject({
      p_camera_owner_id: owner, p_camera_owner_email: 'owner@example.test',
    });
    expect(await response.json()).toMatchObject({ session: { ownerEmail: 'owner@example.test' } });
  });

  it('rejects a device token alone for new and registered-camera pairing', async () => {
    expect((await route('/pairing/open', deviceToken, {}, openBody)).status).toBe(401);
    expect((await route('/pairing/sessions', deviceToken)).status).toBe(401);
    expect(rpcCalls.some(call => call.name === 'pairing_open')).toBe(false);
  });

  it('requires both the registered owner and the existing camera token', async () => {
    expect((await route('/pairing/sessions', ownerToken)).status).toBe(401);
    expect((await route('/pairing/sessions', otherToken, { 'x-camera-token': deviceToken })).status).toBe(403);
    expect((await route('/pairing/sessions', ownerToken, { 'x-camera-token': deviceToken })).status).toBe(201);
  });

  it('does not reveal account/session details to a different account on a failed claim', async () => {
    const response = await route('/pairing/claim', otherToken, {}, { code: '123456', viewerName: 'Owner' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'account-mismatch', code: 'account-mismatch' });
  });

  it('rejects approval with only the camera secret, or with the wrong account', async () => {
    const path = `/pairing/sessions/${sessionId}/approve`;
    expect((await route(path, undefined, { 'x-camera-secret': secret })).status).toBe(401);
    expect((await route(path, otherToken, { 'x-camera-secret': secret })).status).toBe(401);
    expect(rpcCalls.some(call => call.name === 'pairing_approve')).toBe(false);
  });

  it('requires camera possession even for the matching signed-in viewer', async () => {
    expect((await route(`/pairing/sessions/${sessionId}/approve`, ownerToken)).status).toBe(401);
    expect(rpcCalls.some(call => call.name === 'pairing_approve')).toBe(false);
  });

  it('approves with the matching account and local secret and issues a device credential', async () => {
    const response = await route(`/pairing/sessions/${sessionId}/approve`, ownerToken, { 'x-camera-secret': secret });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ deviceToken: expect.stringMatching(/^fvd_/) });
    expect(rpcCalls.find(call => call.name === 'pairing_approve')?.args.p_device_token_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('requires an account for approval of a registered camera too', async () => {
    session.camera_device_id = device.id;
    const path = `/pairing/sessions/${sessionId}/approve`;
    expect((await route(path, deviceToken)).status).toBe(401);
    expect((await route(path, otherToken, { 'x-camera-token': deviceToken })).status).toBe(401);
    expect((await route(path, ownerToken, { 'x-camera-token': deviceToken })).status).toBe(200);
  });

  it('rejects legacy unbound sessions even with the original camera secret', async () => {
    session.camera_owner_id = null;
    expect((await route(`/pairing/sessions/${sessionId}/approve`, ownerToken, { 'x-camera-secret': secret })).status).toBe(401);
  });
});
