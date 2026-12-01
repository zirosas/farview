/**
 * Turn a user-entered base URL into the WebSocket endpoint used by the Worker.
 *
 * Accepted inputs:
 *   farview.example.workers.dev
 *   https://farview.example.workers.dev
 *   http://192.168.1.10:8787
 *   wss://farview.example.workers.dev/ws
 */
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

  if (value.startsWith('https://')) {
    value = `wss://${value.slice('https://'.length)}`;
  } else if (value.startsWith('http://')) {
    value = `ws://${value.slice('http://'.length)}`;
  } else if (!value.startsWith('wss://') && !value.startsWith('ws://')) {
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

  if (value.startsWith('https://')) {
    value = `https://${value.slice('https://'.length)}`;
  } else if (value.startsWith('http://')) {
    value = `http://${value.slice('http://'.length)}`;
  } else {
    throw new Error('Signaling URL must use http(s)');
  }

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
