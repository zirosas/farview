import type { AppSettings } from '../settings';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceConfig {
  iceServers: IceServer[];
  iceTransportPolicy: 'all' | 'relay';
}

export function splitUrls(value: string): string[] {
  return value
    .split(',')
    .map((url) => url.trim())
    .filter((url) => url.length > 0);
}

/**
 * Build the ICE configuration.
 *
 * `turn` overrides the settings:
 * - a TURN server object adds those short-lived credentials,
 * - `null` means no TURN (used when production refuses embedded credentials),
 * - `undefined` keeps the legacy static `settings.turn*` behaviour (dev only).
 */
export function buildIceConfig(
  settings: AppSettings,
  turn?: IceServer | null,
): IceConfig {
  const iceServers: IceServer[] = [];

  for (const url of splitUrls(settings.stunUrls)) {
    iceServers.push({ urls: url });
  }

  if (turn === undefined) {
    const turnUrls = splitUrls(settings.turnUrl);
    if (turnUrls.length > 0) {
      iceServers.push({
        urls: turnUrls,
        ...(settings.turnUsername
          ? { username: settings.turnUsername }
          : {}),
        ...(settings.turnCredential
          ? { credential: settings.turnCredential }
          : {}),
      });
    }
  } else if (turn) {
    iceServers.push(turn);
  }

  return {
    iceServers,
    iceTransportPolicy: settings.forceRelay ? 'relay' : 'all',
  };
}

export function describeIceConfig(config: IceConfig): string {
  const stun = config.iceServers.filter((server) => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.every((url) => url.startsWith('stun:'));
  }).length;
  const turn = config.iceServers.length - stun;
  const relay = config.iceTransportPolicy === 'relay' ? ' · relay only' : '';
  return `${stun} STUN · ${turn} TURN${relay}`;
}

export function hasTurnServer(config: IceConfig): boolean {
  return config.iceServers.some((server) => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.some((url) => url.startsWith('turn:') || url.startsWith('turns:'));
  });
}
