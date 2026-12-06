/**
 * Turn a user-entered base URL into the WebSocket endpoint used by the Worker.
 *
 * Accepted inputs:
 *   farview.example.workers.dev
 *   https://farview.example.workers.dev
 *   http://192.168.1.10:8787   (development builds only)
 *   wss://farview.example.workers.dev/ws
 */
import { IS_PRODUCTION } from '../config';

function splitScheme(value: string): {
  scheme: string;
  rest: string;
} | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(value);
  return match ? { scheme: match[1]!.toLowerCase(), rest: match[2]! } : null;
}

function assertSecureInProduction(scheme: string): void {
  if (
    IS_PRODUCTION &&
    (scheme === 'http' || scheme === 'ws')
  ) {
    throw new Error(
      'Cleartext signaling is not allowed in production builds. Use https:// or wss://.',
    );
  }
}

export function buildWebSocketUrl(
  base: string,
  cameraId: string,
  deviceId?: string,
): string {
  let value = base.trim();
  if (!value) {
    throw new Error('Signaling URL is empty');
  }

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  const parsed = splitScheme(value);
  if (!parsed) {
    throw new Error('Signaling URL must use http(s) or ws(s)');
  }
  assertSecureInProduction(parsed.scheme);

  if (parsed.scheme === 'https') {
    value = `wss://${parsed.rest}`;
  } else if (parsed.scheme === 'http') {
    value = `ws://${parsed.rest}`;
  } else if (parsed.scheme !== 'wss' && parsed.scheme !== 'ws') {
    throw new Error('Signaling URL must use http(s) or ws(s)');
  }

  value = value.replace(/\/+$/, '');
  if (!/\/ws$/i.test(value)) {
    value = `${value}/ws`;
  }

  const params: string[] = [`cameraId=${encodeURIComponent(cameraId)}`];
  if (deviceId && deviceId.trim()) {
    params.push(`deviceId=${encodeURIComponent(deviceId.trim())}`);
  }
  return `${value}?${params.join('&')}`;
}

/** Human-friendly form for display: no /ws suffix, no query string. */
export function displaySignalingUrl(base: string): string {
  const value = base.trim().replace(/\/+$/, '');
  if (!value) return '';
  return value.replace(/\/ws$/i, '') || '—';
}

/** Turn a user-entered base URL into an HTTP endpoint on the Worker. */
export function buildHttpUrl(base: string, path: string): string {
  let value = base.trim();
  if (!value) {
    throw new Error('Signaling URL is empty');
  }

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `https://${value}`;
  }

  const parsed = splitScheme(value);
  if (!parsed || (parsed.scheme !== 'http' && parsed.scheme !== 'https')) {
    throw new Error('Signaling URL must use http(s)');
  }
  assertSecureInProduction(parsed.scheme);

  value = `${parsed.scheme}://${parsed.rest}`;
  value = displaySignalingUrl(value);
  return `${value}${path.startsWith('/') ? path : `/${path}`}`;
}

export function isValidSignalingUrl(base: string): boolean {
  try {
    buildWebSocketUrl(base, 'camera-01');
    return true;
  } catch {
    return false;
  }
}
