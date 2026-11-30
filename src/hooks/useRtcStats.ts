import type { RTCPeerConnection } from 'react-native-webrtc';
import { useEffect, useRef, useState } from 'react';

import type { Role } from '../../shared/protocol';
import { EMPTY_STATS, type RtcStats } from '../types';

type Stat = Record<string, unknown>;

interface PreviousSample {
  at: number;
  bytes: number;
  frames: number;
}

function readNumber(
  stat: Stat | null | undefined,
  key: string,
): number | null {
  const value = stat?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readString(
  stat: Stat | null | undefined,
  key: string,
): string | null {
  const value = stat?.[key];
  return typeof value === 'string' ? value : null;
}

function isVideo(stat: Stat): boolean {
  return (
    (stat.kind === 'video' || stat.mediaType === 'video') &&
    stat.isRemote !== true
  );
}

export function computeStats(
  report: Map<string, unknown>,
  role: Role,
  previous: PreviousSample | null,
  now: number,
): RtcStats {
  const stats: Stat[] = [];
  for (const value of report.values()) {
    if (typeof value === 'object' && value !== null) {
      stats.push(value as Stat);
    }
  }

  const byId = new Map<string, Stat>();
  for (const stat of stats) {
    if (typeof stat.id === 'string') byId.set(stat.id, stat);
  }

  const pairs = stats.filter((stat) => stat.type === 'candidate-pair');
  const pair =
    pairs.find((stat) => stat.selected === true) ??
    pairs.find(
      (stat) => stat.state === 'succeeded' && stat.nominated === true,
    ) ??
    pairs.find((stat) => stat.state === 'succeeded') ??
    null;

  const localCandidate =
    pair && typeof pair.localCandidateId === 'string'
      ? byId.get(pair.localCandidateId)
      : undefined;
  const remoteCandidate =
    pair && typeof pair.remoteCandidateId === 'string'
      ? byId.get(pair.remoteCandidateId)
      : undefined;

  const localType =
    readString(localCandidate, 'candidateType') ??
    (readString(localCandidate, 'type')?.includes('candidate')
      ? null
      : readString(localCandidate, 'type'));
  const remoteType =
    readString(remoteCandidate, 'candidateType') ??
    (readString(remoteCandidate, 'type')?.includes('candidate')
      ? null
      : readString(remoteCandidate, 'type'));

  let iceType: RtcStats['iceType'] = 'unknown';
  if (localType || remoteType) {
    iceType =
      localType === 'relay' || remoteType === 'relay' ? 'relay' : 'direct';
  }

  const outbound = stats.find(
    (stat) => stat.type === 'outbound-rtp' && isVideo(stat),
  );
  const inbound = stats.find(
    (stat) => stat.type === 'inbound-rtp' && isVideo(stat),
  );
  const remoteInbound = stats.find(
    (stat) => stat.type === 'remote-inbound-rtp' && isVideo(stat),
  );

  const bytes =
    role === 'camera'
      ? readNumber(outbound, 'bytesSent')
      : readNumber(inbound, 'bytesReceived');
  const frames =
    role === 'camera'
      ? readNumber(outbound, 'framesEncoded')
      : readNumber(inbound, 'framesDecoded');

  let bitrateKbps: number | null = null;
  let computedFps: number | null = null;
  if (previous) {
    const elapsed = now - previous.at;
    if (elapsed > 0) {
      if (bytes !== null && bytes >= previous.bytes) {
        bitrateKbps = ((bytes - previous.bytes) * 8) / elapsed;
      }
      if (frames !== null && frames >= previous.frames) {
        computedFps = ((frames - previous.frames) * 1000) / elapsed;
      }
    }
  }

  const reportedFps =
    role === 'camera'
      ? readNumber(outbound, 'framesPerSecond')
      : readNumber(inbound, 'framesPerSecond');

  const rttSeconds =
    readNumber(pair, 'currentRoundTripTime') ??
    readNumber(remoteInbound, 'roundTripTime');

  const packetsLost =
    role === 'camera'
      ? readNumber(remoteInbound, 'packetsLost')
      : readNumber(inbound, 'packetsLost');
  const packetsReceived =
    role === 'camera'
      ? readNumber(remoteInbound, 'packetsReceived')
      : readNumber(inbound, 'packetsReceived');
  const fractionLost = readNumber(remoteInbound, 'fractionLost');

  let packetLossPct: number | null = null;
  if (role === 'camera' && fractionLost !== null) {
    packetLossPct = fractionLost * 100;
  } else if (
    packetsLost !== null &&
    packetsReceived !== null &&
    packetsLost + packetsReceived > 0
  ) {
    packetLossPct =
      (packetsLost / (packetsLost + packetsReceived)) * 100;
  }

  const jitterSeconds =
    readNumber(inbound, 'jitter') ?? readNumber(remoteInbound, 'jitter');

  return {
    bitrateKbps,
    fps: reportedFps ?? computedFps,
    bytes,
    packetsLost,
    packetLossPct,
    rttMs: rttSeconds === null ? null : rttSeconds * 1000,
    jitterMs: jitterSeconds === null ? null : jitterSeconds * 1000,
    width:
      readNumber(inbound, 'frameWidth') ?? readNumber(outbound, 'frameWidth'),
    height:
      readNumber(inbound, 'frameHeight') ??
      readNumber(outbound, 'frameHeight'),
    iceType,
    localCandidateType: localType,
    remoteCandidateType: remoteType,
    qualityLimitationReason: readString(outbound, 'qualityLimitationReason'),
    frames,
  };
}

/**
 * Polls RTCPeerConnection.getStats() once per second and derives the metrics
 * shown in the debug panel.
 */
export function useRtcStats(
  pc: RTCPeerConnection | null,
  role: Role,
  enabled: boolean,
): RtcStats {
  const [snapshot, setSnapshot] = useState<RtcStats>(EMPTY_STATS);
  const previousRef = useRef<PreviousSample | null>(null);

  useEffect(() => {
    previousRef.current = null;
    setSnapshot(EMPTY_STATS);

    if (!pc || !enabled) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      try {
        const report = (await pc.getStats()) as Map<string, unknown>;
        if (cancelled) return;
        const now = Date.now();
        const next = computeStats(report, role, previousRef.current, now);
        if (next.bytes !== null && next.frames !== null) {
          previousRef.current = {
            at: now,
            bytes: next.bytes,
            frames: next.frames,
          };
        }
        setSnapshot(next);
      } catch {
        // The connection may be closing; keep the last snapshot.
      }
      if (!cancelled) {
        timer = setTimeout(tick, 1_000);
      }
    };

    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pc, role, enabled]);

  return snapshot;
}
