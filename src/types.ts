export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  at: number;
  level: LogLevel;
  message: string;
}

export type SessionPhase =
  | 'idle'
  | 'acquiring'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'failed';

export interface RtcStats {
  bitrateKbps: number | null;
  fps: number | null;
  bytes: number | null;
  packetsLost: number | null;
  packetLossPct: number | null;
  rttMs: number | null;
  jitterMs: number | null;
  width: number | null;
  height: number | null;
  iceType: 'direct' | 'relay' | 'unknown';
  localCandidateType: string | null;
  remoteCandidateType: string | null;
  qualityLimitationReason: string | null;
  frames: number | null;
}

export const EMPTY_STATS: RtcStats = {
  bitrateKbps: null,
  fps: null,
  bytes: null,
  packetsLost: null,
  packetLossPct: null,
  rttMs: null,
  jitterMs: null,
  width: null,
  height: null,
  iceType: 'unknown',
  localCandidateType: null,
  remoteCandidateType: null,
  qualityLimitationReason: null,
  frames: null,
};
