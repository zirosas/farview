import { useCallback, useEffect, useState } from 'react';

import { buildHttpUrl } from '../utils/signalingUrl';

export type CameraListStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CameraList {
  cameraIds: string[];
  status: CameraListStatus;
  error: string | null;
  refresh: () => void;
}

interface CameraListResponse {
  cameras?: unknown;
}

/**
 * Loads the set of camera IDs this deployment allows viewers to join.
 *
 * The signaling server is the single source of truth so adding a camera only
 * requires a Worker variable change.
 */
export function useCameraList(
  signalingUrl: string,
  token: string,
): CameraList {
  const [cameraIds, setCameraIds] = useState<string[]>([]);
  const [status, setStatus] = useState<CameraListStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!signalingUrl.trim() || !token.trim()) {
      setStatus('error');
      setError('Set the Worker URL and auth token on the home screen.');
      return;
    }

    setStatus('loading');
    setError(null);
    try {
      const response = await fetch(buildHttpUrl(signalingUrl, '/cameras'), {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const body = (await response.json()) as CameraListResponse;
      if (!Array.isArray(body.cameras)) {
        throw new Error('Camera list is malformed');
      }
      const ids = body.cameras
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.trim())
        .filter((id) => id.length > 0);
      setCameraIds(ids);
      setStatus('ready');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        return;
      }
      setStatus('error');
      setError(
        caught instanceof Error ? caught.message : String(caught),
      );
    }
  }, [signalingUrl, token]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refresh = useCallback(() => {
    void load();
  }, [load]);

  return { cameraIds, status, error, refresh };
}
