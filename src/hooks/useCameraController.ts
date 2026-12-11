import { permissions, type MediaStream, type RTCPeerConnection } from 'react-native-webrtc';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppSettings } from '../settings';
import {
  SignalingClient,
  type SignalingStatus,
} from '../signaling/client';
import { TIMING } from '../config';
import type { SessionPhase } from '../types';
import { createClientId } from '../utils/id';
import { buildIceConfig, describeIceConfig } from '../webrtc/ice';
import { resolveIceConfig } from '../webrtc/turn';
import { CameraSession } from '../webrtc/cameraSession';
import { useLogger } from './useLogger';

export type CameraPermission = 'unknown' | 'granted' | 'denied';

/**
 * Camera credentials for signaling. `getToken` resolves the device token
 * issued at pairing; `null` when this phone has not been paired yet.
 */
export interface CameraAuth {
  cameraId: string;
  deviceId: string | null;
  getToken: () => Promise<string | null>;
}

export function useCameraController(
  settings: AppSettings,
  auth: CameraAuth | null,
) {
  const [signaling, setSignaling] = useState<SignalingStatus>('idle');
  const [signalingDetail, setSignalingDetail] = useState<string | undefined>();
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState<string | undefined>();
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [pc, setPc] = useState<RTCPeerConnection | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [connectionTimeMs, setConnectionTimeMs] = useState<number | null>(null);
  const [streamStartedAt, setStreamStartedAt] = useState<number | null>(null);
  const [permission, setPermission] = useState<CameraPermission>('unknown');
  const [running, setRunning] = useState(true);

  const { entries, log, clear } = useLogger();
  const clientRef = useRef<SignalingClient | null>(null);
  const sessionRef = useRef<CameraSession | null>(null);
  const authRef = useRef(auth);
  authRef.current = auth;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [iceConfig, setIceConfig] = useState(() => buildIceConfig(settings));
  const iceRef = useRef(iceConfig);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const { ice, warning } = await resolveIceConfig(
        settings,
        () => authRef.current?.getToken() ?? Promise.resolve(null),
      );
      if (cancelled) return;
      iceRef.current = ice;
      setIceConfig(ice);
      if (warning) log('warn', warning);
    };

    void refresh();
    const timer = setInterval(refresh, TIMING.turnRefreshMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [
    settings.stunUrls,
    settings.turnUrl,
    settings.turnUsername,
    settings.turnCredential,
    settings.forceRelay,
    settings.signalingUrl,
    log,
  ]);

  const stopSession = useCallback((reason: string) => {
    const session = sessionRef.current;
    sessionRef.current = null;
    session?.stop(reason);
    // Reset eagerly as well as in CameraSession.teardown so no stale preview
    // or viewer can keep the camera out of its no-viewer/standby state.
    setViewerId(null);
    setLocalStream(null);
    setPc(null);
    setPhase('idle');
    setPhaseDetail(undefined);
    setConnectionTimeMs(null);
    setStreamStartedAt(null);
  }, []);

  const startSession = useCallback(
    (nextViewerId: string) => {
      if (sessionRef.current?.viewerId === nextViewerId) return;

      sessionRef.current?.stop('replaced by a new viewer');
      sessionRef.current = null;

      const session = new CameraSession(nextViewerId, {
        ice: iceRef.current,
        resolveIce: async () => {
          const fresh = await resolveIceConfig(
            settingsRef.current,
            () => authRef.current?.getToken() ?? Promise.resolve(null),
          );
          if (fresh.warning) log('warn', fresh.warning);
          iceRef.current = fresh.ice;
          return fresh.ice;
        },
        sendSignal: (data) => {
          const client = clientRef.current;
          if (!client) {
            log('warn', 'Signal dropped: no signaling client');
            return;
          }
          client.send({ type: 'signal', to: nextViewerId, data });
        },
        onLocalStream: setLocalStream,
        onPeerConnection: setPc,
        onPhase: (nextPhase, detail) => {
          setPhase(nextPhase);
          setPhaseDetail(detail);
          if (nextPhase === 'failed') {
            log('error', `Camera session failed: ${detail ?? 'unknown'}`);
          }
        },
        onConnected: setConnectionTimeMs,
        log,
      });

      sessionRef.current = session;
      setViewerId(nextViewerId);
      setStreamStartedAt(Date.now());
      setConnectionTimeMs(null);
      void session.start();
    },
    [log],
  );

  useEffect(() => {
    if (!auth || !running) return;
    const client = new SignalingClient({
      baseUrl: settings.signalingUrl,
      role: 'camera',
      cameraId: auth.cameraId,
      getToken: () => authRef.current?.getToken() ?? Promise.resolve(null),
      clientId: createClientId('cam'),
      deviceId: auth.deviceId ?? undefined,
      onStatus: (status, detail) => {
        // A fatal signaling close includes credential revocation. WebRTC
        // media can outlive its signaling socket, so explicitly stop capture.
        if (status === 'error') stopSession(detail ?? 'camera authorization ended');
        setSignaling(status);
        setSignalingDetail(detail);
      },
      onLog: log,
      onMessage: (message) => {
        switch (message.type) {
          case 'hello-ok':
            log(
              'info',
              `Camera registered in room ${message.cameraId} (viewer ${message.peerOnline ? 'online' : 'offline'})`,
            );
            break;
          case 'viewer-joined':
            log('info', `Viewer joined: ${message.viewerId}`);
            startSession(message.viewerId);
            break;
          case 'viewer-left': {
            // Ignore a stale leave event from an older viewer; it must not
            // stop the session for a newer replacement viewer.
            const activeViewerId = sessionRef.current?.viewerId ?? null;
            if (
              activeViewerId !== null &&
              activeViewerId !== message.viewerId
            ) {
              log(
                'info',
                `Ignoring stale viewer-left for ${message.viewerId}; active viewer is ${activeViewerId}`,
              );
              break;
            }
            log('info', `Viewer left: ${message.reason}`);
            stopSession(`viewer left: ${message.reason}`);
            break;
          }
          case 'stream-requested':
            if (sessionRef.current) {
              sessionRef.current.restart('viewer requested a restart');
            } else {
              startSession(message.viewerId);
            }
            break;
          case 'signal':
            sessionRef.current?.handleSignal(message.data);
            break;
          case 'peer-status':
            break;
          case 'error':
            break;
          default:
            break;
        }
      },
    });

    clientRef.current = client;
    client.connect();

    return () => {
      clientRef.current = null;
      client.disconnect('camera screen closed');
      stopSession('camera screen closed');
    };
  }, [
    settings.signalingUrl,
    auth?.cameraId,
    auth?.deviceId,
    running,
    startSession,
    stopSession,
    log,
  ]);

  useEffect(() => {
    let mounted = true;

    permissions
      .query({ name: 'camera' })
      .then(async (result: string) => {
        if (!mounted) return;
        if (result === 'granted') {
          setPermission('granted');
          return;
        }
        const granted = await permissions.request({ name: 'camera' });
        if (!mounted) return;
        setPermission(granted ? 'granted' : 'denied');
        log(
          granted ? 'info' : 'error',
          granted ? 'Camera permission granted' : 'Camera permission denied',
        );
      })
      .catch((error: unknown) => {
        if (!mounted) return;
        setPermission('denied');
        log(
          'error',
          `Camera permission check failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });

    return () => {
      mounted = false;
    };
  }, [log]);

  const requestPermission = useCallback(async () => {
    try {
      const granted = await permissions.request({ name: 'camera' });
      setPermission(granted ? 'granted' : 'denied');
      log(
        granted ? 'info' : 'error',
        granted ? 'Camera permission granted' : 'Camera permission denied',
      );
      return granted;
    } catch (error) {
      setPermission('denied');
      log(
        'error',
        `Camera permission request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }, [log]);

  const reconnectSignaling = useCallback(() => {
    clientRef.current?.reconnect();
  }, []);

  const stopStreaming = useCallback(() => {
    clientRef.current?.send({ type: 'stop-stream' });
    stopSession('stopped by camera');
  }, [stopSession]);

  /** Turn this phone's camera service off. It can be started again later. */
  const stopCamera = useCallback(() => {
    setRunning(false);
    stopSession('camera stopped');
  }, [stopSession]);

  /** Turn this phone's camera service back on. */
  const startCamera = useCallback(() => {
    setRunning(true);
  }, []);

  const retrySession = useCallback(() => {
    sessionRef.current?.restart('manual retry');
  }, []);

  return {
    signaling,
    signalingDetail,
    phase,
    phaseDetail,
    localStream,
    pc,
    viewerId,
    connectionTimeMs,
    streamStartedAt,
    permission,
    running,
    iceSummary: describeIceConfig(iceConfig),
    entries,
    log,
    clearLogs: clear,
    requestPermission,
    reconnectSignaling,
    stopStreaming,
    stopCamera,
    startCamera,
    retrySession,
  };
}
