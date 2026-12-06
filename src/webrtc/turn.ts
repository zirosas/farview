import {
  ALLOW_STATIC_TURN,
  TURN_CREDENTIALS_PATH,
} from '../config';
import type { AppSettings } from '../settings';
import { buildHttpUrl } from '../utils/signalingUrl';
import {
  buildIceConfig,
  describeIceConfig,
  splitUrls,
  type IceConfig,
  type IceServer,
} from './ice';

/**
 * Resolve ICE servers for a session.
 *
 * Development builds may use static `EXPO_PUBLIC_TURN_*` values for quick
 * LAN testing. Production builds ask the Worker for short-lived coturn REST
 * credentials instead, so a distributed bundle never contains a reusable
 * TURN password.
 */

interface TurnCredentials {
  urls: string[];
  username: string;
  credential: string;
  expiresAt: number;
}

interface TurnResponse {
  iceServers?: Array<{
    urls?: string | string[];
    username?: string;
    credential?: string;
  }>;
  expiresAt?: number;
}

export interface IceResolution {
  ice: IceConfig;
  summary: string;
  warning: string | null;
}

const EXPIRY_MARGIN_MS = 5 * 60_000;

let cache:
  | { baseUrl: string; value: TurnCredentials }
  | null = null;
let inFlight: Promise<TurnCredentials> | null = null;

export function clearTurnCredentialCache(): void {
  cache = null;
  inFlight = null;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readCredentials(
  body: TurnResponse,
  fallbackExpiresAt: number,
): TurnCredentials {
  const first = body.iceServers?.[0];
  const urls = Array.isArray(first?.urls)
    ? first.urls
    : typeof first?.urls === 'string'
      ? splitUrls(first.urls)
      : [];
  if (
    !first ||
    urls.length === 0 ||
    !first.username ||
    !first.credential
  ) {
    throw new Error('TURN credentials response was incomplete');
  }
  return {
    urls,
    username: first.username,
    credential: first.credential,
    expiresAt:
      typeof body.expiresAt === 'number' ? body.expiresAt : fallbackExpiresAt,
  };
}

async function fetchTurnCredentials(
  baseUrl: string,
  token: string,
): Promise<TurnCredentials> {
  if (!token) throw new Error('not signed in');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  let response: Response;
  try {
    response = await fetch(
      buildHttpUrl(baseUrl, TURN_CREDENTIALS_PATH),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        signal: controller.signal,
      },
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new Error(`TURN credential request failed (HTTP ${response.status})`);
  }
  const body = (await response.json()) as TurnResponse;
  return readCredentials(body, Date.now() + 5 * 60_000);
}

async function getTurnCredentials(
  baseUrl: string,
  getToken: () => Promise<string | null>,
): Promise<TurnCredentials> {
  if (
    cache &&
    cache.baseUrl === baseUrl &&
    cache.value.expiresAt - Date.now() > EXPIRY_MARGIN_MS
  ) {
    return cache.value;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const token = await getToken();
    const credentials = await fetchTurnCredentials(baseUrl, token ?? '');
    cache = { baseUrl, value: credentials };
    return credentials;
  })();

  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

export async function resolveIceConfig(
  settings: AppSettings,
  getToken: () => Promise<string | null>,
): Promise<IceResolution> {
  const staticCredentials =
    ALLOW_STATIC_TURN &&
    splitUrls(settings.turnUrl).length > 0 &&
    Boolean(settings.turnUsername) &&
    Boolean(settings.turnCredential);

  if (staticCredentials) {
    const ice = buildIceConfig(settings);
    return { ice, summary: describeIceConfig(ice), warning: null };
  }

  let turn: IceServer | null = null;
  let warning: string | null = null;
  const baseUrl = settings.signalingUrl.trim();

  if (baseUrl) {
    try {
      const credentials = await getTurnCredentials(baseUrl, getToken);
      turn = {
        urls: credentials.urls,
        username: credentials.username,
        credential: credentials.credential,
      };
    } catch (error) {
      warning = `TURN unavailable: ${describe(error)}`;
    }
  }

  const ice = buildIceConfig(settings, turn);
  return { ice, summary: describeIceConfig(ice), warning };
}

export function credentialExpiresAt(): number | null {
  return cache?.value.expiresAt ?? null;
}
