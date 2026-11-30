import type { StatusTone } from '../components/StatusPill';
import type { SignalingStatus } from '../signaling/client';
import type { SessionPhase } from '../types';

export function signalingView(status: SignalingStatus): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'online':
      return { label: 'Signaling online', tone: 'ok' };
    case 'connecting':
      return { label: 'Connecting', tone: 'warn' };
    case 'authenticating':
      return { label: 'Authenticating', tone: 'warn' };
    case 'reconnecting':
      return { label: 'Reconnecting', tone: 'warn' };
    case 'error':
      return { label: 'Signaling error', tone: 'bad' };
    case 'closed':
      return { label: 'Closed', tone: 'neutral' };
    default:
      return { label: 'Idle', tone: 'neutral' };
  }
}

export function phaseView(phase: SessionPhase): {
  label: string;
  tone: StatusTone;
} {
  switch (phase) {
    case 'live':
      return { label: 'Live', tone: 'live' };
    case 'acquiring':
      return { label: 'Starting camera', tone: 'warn' };
    case 'connecting':
      return { label: 'Connecting', tone: 'warn' };
    case 'reconnecting':
      return { label: 'Reconnecting', tone: 'warn' };
    case 'failed':
      return { label: 'Failed', tone: 'bad' };
    default:
      return { label: 'Standby', tone: 'neutral' };
  }
}
