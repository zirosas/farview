import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppSettings } from '../settings';
import {
  SignalingClient,
  type SignalingStatus,
} from '../signaling/client';
import type { SessionPhase } from '../types';
import { createClientId } from '../utils/id';
import { buildIceConfig, describeIceConfig } from '../webrtc/ice';
import { resolveIceConfig } from '../webrtc/turn';
import { ViewerSession } from '../webrtc/viewerSession';
import { useLogger } from './useLogger';

const RESTART_REQUEST_DELAY_MS = 2_000;
const RESTART_REQUEST_MIN_INTERVAL_MS = 5_000;

export type ViewerController = ReturnType<typeof useViewerController>;

export function useViewerController(
  settings: AppSettings,
  getAccessToken: () => Promise<string | null>,
) {
  const [signaling, setSignaling] = useState<SignalingStatus>('idle');
  const [signalingDetail, setSignalingDetail] = useState<string | undefined>();
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [phaseDetail, setPhaseDetail] = useState<string | undefined>();
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [pc, setPc] = useState<RTCPeerConnection | null>(null);
  const [cameraOnline, setCameraOnline] = useState(false);
  const [connectionTimeMs, setConnectionTimeMs] = useState<number | null>(null);
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [activeCameraId, setActiveCameraId] = useState<string | null>(null);
  const [iceSummary, setIceSummary] = useState(() =>
    describeIceConfig(buildIceConfig(settings)),
  );

  const { entries, log, clear } = useLogger();
  const clientRef = useRef<SignalingClient | null>(null);
  const sessionRef = useRef<ViewerSession | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRestartRequestRef = useRef(0);
  const joinedOnceRef = useRef(false);
  const cameraPeerIdRef = useRef<string | null>(null);
  const phaseRef = useRef<SessionPhase>('idle');
  const connectAttemptRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const getTokenRef = useRef(getAccessToken);
  getTokenRef.current = getAccessToken;

  const requestRestart = useCallback(() => {
    if (restartTimerRef.current) return;
    if (
      Date.now() - lastRestartRequestRef.current <
      RESTART_REQUEST_MIN_INTERVAL_MS
    ) {
      return;
    }
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      lastRestartRequestRef.current = Date.now();
      const client = clientRef.current;
      if (!client) return;
      log('info', 'Requesting a fresh stream from the camera');
      client.send({ type: 'request-stream' });
    }, RESTART_REQUEST_DELAY_MS);
  }, [log]);

  const stopAll = useCallback((reason: string) => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }

    const client = clientRef.current;
    clientRef.current = null;
    client?.disconnect(reason);

    sessionRef.current?.stop(reason);
    sessionRef.current = null;

    setRemoteStream(null);
    setPc(null);
    setConnectionTimeMs(null);
    setConnectedAt(null);
    setCameraOnline(false);
    setActiveCameraId(null);
    setSignaling('closed');
    setSignalingDetail(reason);
    phaseRef.current = 'idle';
    setPhase('idle');
    setPhaseDetail(reason);
    joinedOnceRef.current = false;
    cameraPeerIdRef.current = null;
    connectAttemptRef.current += 1;
  }, []);

  const connect = useCallback(
    (cameraId: string) => {
      const target = cameraId.trim();
      if (!target) {
        log('error', 'Camera ID is empty');
        return;
      }

      void (async () => {
        const attempt = ++connectAttemptRef.current;

        // Tear down any previous attempt.
        clientRef.current?.disconnect('reconnecting');
        clientRef.current = null;
        sessionRef.current?.stop('reconnecting');
        sessionRef.current = null;
        if (restartTimerRef.current) {
          clearTimeout(restartTimerRef.current);
          restartTimerRef.current = null;
        }
        lastRestartRequestRef.current = 0;
        joinedOnceRef.current = false;
        cameraPeerIdRef.current = null;

        const current = settingsRef.current;

        setActiveCameraId(target);
        setRemoteStream(null);
        setPc(null);
        setConnectionTimeMs(null);
        setConnectedAt(null);
        setCameraOnline(false);
        phaseRef.current = 'idle';
        setPhase('idle');
        setPhaseDetail(undefined);
        log('info', `Connecting to camera ${target}`);

        try {
          const { ice, summary, warning } = await resolveIceConfig(
            current,
            () => getTokenRef.current(),
          );
          if (attempt !== connectAttemptRef.current) return;
          if (warning) log('warn', warning);
          setIceSummary(summary);

          const session = new ViewerSession({
            ice,
            resolveIce: async () => {
              const fresh = await resolveIceConfig(
                settingsRef.current,
                () => getTokenRef.current(),
              );
              if (fresh.warning) log('warn', fresh.warning);
              return fresh.ice;
            },
            sendSignal: (data) => {
              const client = clientRef.current;
              const peerId = cameraPeerIdRef.current ?? target;
              if (!client) return;
              client.send({ type: 'signal', to: peerId, data });
            },
            onRemoteStream: setRemoteStream,
            onPeerConnection: setPc,
            onPhase: (nextPhase, detail) => {
              phaseRef.current = nextPhase;
              setPhase(nextPhase);
              setPhaseDetail(detail);
              if (nextPhase === 'failed') {
                log('warn', `Viewer session failed: ${detail ?? 'unknown'}`);
                requestRestart();
              }
            },
            onConnected: (elapsedMs) => {
              setConnectionTimeMs(elapsedMs);
              setConnectedAt(Date.now());
              lastRestartRequestRef.current = 0;
            },
            log,
          });
          sessionRef.current = session;

          const client = new SignalingClient({
            baseUrl: current.signalingUrl,
            role: 'viewer',
            cameraId: target,
            getToken: () => getTokenRef.current(),
            clientId: createClientId('view'),
            deviceId: current.deviceId || undefined,
            onStatus: (status, detail) => {
              // Closing signaling alone does not close the media connection.
              if (status === 'error') stopAll(detail ?? 'viewer authorization ended');
              setSignaling(status);
              setSignalingDetail(detail);
            },
            onLog: log,
            onMessage: (message) => {
              switch (message.type) {
                case 'hello-ok': {
                  const reconnected = joinedOnceRef.current;
                  joinedOnceRef.current = true;
                  cameraPeerIdRef.current = message.peerId ?? null;
                  setCameraOnline(message.peerOnline);
                  log(
                    'info',
                    `Joined room ${message.cameraId} (camera ${message.peerOnline ? 'online' : 'offline'})`,
                  );
                  if (reconnected && message.peerOnline) {
                    // A signaling socket reconnect does not necessarily break
                    // the media path: only ask for a fresh offer when the
                    // session is not currently live, otherwise we would
                    // interrupt a healthy stream and show Connecting again.
                    if (phaseRef.current !== 'live') {
                      log(
                        'info',
                        'Signaling reconnected; requesting a fresh stream',
                      );
                      clientRef.current?.send({ type: 'request-stream' });
                    }
                  }
                  break;
                }
                case 'peer-status':
                  if (message.role === 'camera') {
                    cameraPeerIdRef.current = message.online
                      ? message.peerId ?? null
                      : null;
                    setCameraOnline(message.online);
                    log(
                      'info',
                      `Camera is ${message.online ? 'online' : 'offline'}`,
                    );
                  }
                  break;
                case 'signal':
                  sessionRef.current?.handleSignal(message.data);
                  break;
                case 'stream-stopped':
                  log('warn', `Camera stopped the stream: ${message.reason}`);
                  stopAll('stopped by camera');
                  break;
                case 'error':
                  if (message.code === 'session-timeout') {
                    stopAll('session timeout');
                  }
                  break;
                default:
                  break;
              }
            },
          });

          clientRef.current = client;
          client.connect();
        } catch (error) {
          if (attempt !== connectAttemptRef.current) return;
          const detail =
            error instanceof Error ? error.message : 'Unknown error';
          log('error', `Could not connect to camera ${target}: ${detail}`);
          phaseRef.current = 'failed';
          setPhase('failed');
          setPhaseDetail(detail);
        }
      })();
    },
    [log, requestRestart, stopAll],
  );

  const disconnect = useCallback(() => {
    log('info', 'Viewer disconnected');
    stopAll('viewer disconnected');
  }, [log, stopAll]);

  const retry = useCallback(() => {
    clientRef.current?.reconnect();
  }, []);

  useEffect(() => {
    return () => {
      connectAttemptRef.current += 1;
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      clientRef.current?.disconnect('screen closed');
      sessionRef.current?.stop('screen closed');
      clientRef.current = null;
      sessionRef.current = null;
    };
  }, []);

  return {
    signaling,
    signalingDetail,
    phase,
    phaseDetail,
    remoteStream,
    pc,
    cameraOnline,
    connectionTimeMs,
    connectedAt,
    activeCameraId,
    iceSummary,
    entries,
    log,
    clearLogs: clear,
    connect,
    disconnect,
    retry,
  };
}
