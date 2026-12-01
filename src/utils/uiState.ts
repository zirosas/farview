import type { StatusTone } from '../components/StatusPill';
import type { IconName } from '../components/Icon';
import type { SignalingStatus } from '../signaling/client';
import type { SessionPhase } from '../types';

/**
 * Unified UI-state mapping. Every connection / monitoring state resolves to a
 * label, tone (colour) and outline icon so states are identified by icon and
 * text as well as colour.
 */

export interface UiState {
  label: string;
  tone: StatusTone;
  icon: IconName;
  pulse?: boolean;
}

export function signalingState(status: SignalingStatus): UiState {
  switch (status) {
    case 'online':
      return { label: 'Online', tone: 'ok', icon: 'wifi' };
    case 'connecting':
    case 'authenticating':
      return { label: 'Connecting', tone: 'warn', icon: 'wifi' };
    case 'reconnecting':
      return { label: 'Reconnecting', tone: 'warn', icon: 'refresh' };
    case 'error':
      return { label: 'Connection error', tone: 'bad', icon: 'wifiOff' };
    case 'closed':
      return { label: 'Offline', tone: 'neutral', icon: 'wifiOff' };
    default:
      return { label: 'Idle', tone: 'neutral', icon: 'wifi' };
  }
}

export function sessionState(phase: SessionPhase): UiState {
  switch (phase) {
    case 'live':
      return { label: 'Live', tone: 'live', icon: 'eye', pulse: true };
    case 'acquiring':
      return { label: 'Starting camera', tone: 'warn', icon: 'camera' };
    case 'connecting':
      return { label: 'Connecting', tone: 'warn', icon: 'refresh' };
    case 'reconnecting':
      return { label: 'Reconnecting', tone: 'warn', icon: 'refresh' };
    case 'failed':
      return { label: 'Stream failed', tone: 'bad', icon: 'alert' };
    default:
      return { label: 'Standby', tone: 'neutral', icon: 'power' };
  }
}

/** Battery state → tone + icon (no colour-only signalling). */
export function batteryState(
  level: number | null,
  charging: boolean | null,
): { icon: IconName; tone: StatusTone; label: string } {
  if (level === null) {
    return { icon: 'battery', tone: 'neutral', label: 'Battery —' };
  }
  const pct = Math.round(level * 100);
  if (charging) {
    return { icon: 'bolt', tone: 'primary', label: `Charging ${pct}%` };
  }
  if (pct <= 20) {
    return { icon: 'battery', tone: 'bad', label: `Low battery ${pct}%` };
  }
  return { icon: 'battery', tone: 'ok', label: `${pct}%` };
}

/** "Last seen" formatting for offline cameras. */
export function formatLastSeen(
  lastSeenAt: number | null,
  now: number,
): string | null {
  if (lastSeenAt === null) return null;
  const elapsed = now - lastSeenAt;
  if (elapsed < 60_000) return 'Last seen moments ago';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Last seen ${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days} d ago`;
}
