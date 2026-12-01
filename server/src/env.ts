export interface Env {
  ROOMS: DurableObjectNamespace;
  /** Device pairing registry (single logical instance). */
  PAIRING?: DurableObjectNamespace;
  /** Fixed camera ID accepted by this deployment. */
  CAMERA_ID?: string;
  /**
   * Comma-separated list of camera IDs accepted by this deployment.
   * CAMERA_ID is still honored for backwards compatibility.
   */
  CAMERA_IDS?: string;
  /** Shared auth token, provided with `wrangler secret put AUTH_TOKEN`. */
  AUTH_TOKEN: string;
  /** Optional dedicated secret for pairing code hashing. */
  PAIRING_SECRET?: string;
  /** Close sockets that have been silent for this long. Default 30000. */
  HEARTBEAT_TIMEOUT_MS?: string;
  /** Maximum viewer session lifetime in ms. 0 disables. Default 1800000. */
  SESSION_MAX_MS?: string;
  /**
   * Development/test escape hatch: accept any syntactically valid camera ID.
   * Never enable this on a public deployment.
   */
  ALLOW_ANY_CAMERA_ID?: string;
}

export function allowedCameraIds(env: Env): string[] {
  const ids = new Set<string>();
  if (env.CAMERA_ID) ids.add(env.CAMERA_ID);
  for (const rawId of (env.CAMERA_IDS ?? '').split(',')) {
    const id = rawId.trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

export function isCameraAllowed(env: Env, cameraId: string): boolean {
  return (
    env.ALLOW_ANY_CAMERA_ID === 'true' ||
    allowedCameraIds(env).includes(cameraId)
  );
}

export function parseDuration(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}
