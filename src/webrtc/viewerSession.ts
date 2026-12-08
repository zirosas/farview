import {
  MediaStream,
  RTCPeerConnection,
  type MediaStreamTrack,
} from 'react-native-webrtc';

import type { IceCandidatePayload, SignalPayload } from '../../shared/protocol';
import { TIMING } from '../config';
import type { LogLevel, SessionPhase } from '../types';
import type { IceConfig } from './ice';

export interface ViewerSessionOptions {
  ice: IceConfig;
  /**
   * Optional provider for fresh ICE/TURN credentials. It is called before a
   * PeerConnection is rebuilt so expiring or previously unavailable TURN
   * credentials do not trap the viewer in a reconnect loop.
   */
  resolveIce?: () => Promise<IceConfig>;
  sendSignal: (data: SignalPayload) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onPeerConnection: (pc: RTCPeerConnection | null) => void;
  onPhase: (phase: SessionPhase, detail?: string) => void;
  onConnected: (elapsedMs: number) => void;
  log: (level: LogLevel, message: string) => void;
}

/**
 * Viewer side of the WebRTC session.
 *
 * The viewer never captures media. It answers the camera's offer and replaces
 * its peer connection whenever a fresh offer arrives (which is what happens
 * after the camera restarts its session).
 */
export class ViewerSession {
  private readonly options: ViewerSessionOptions;

  private pc: RTCPeerConnection | null = null;
  private remoteStream: MediaStream | null = null;
  private generation = 0;
  private disposed = false;
  private remoteDescriptionSet = false;
  private pendingIce: IceCandidatePayload[] = [];
  private localIce: IceCandidatePayload[] = [];
  private answerSent = false;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private failureTimer: ReturnType<typeof setTimeout> | null = null;
  private ice: IceConfig;
  private startedAt = 0;
  private phase: SessionPhase = 'idle';

  constructor(options: ViewerSessionOptions) {
    this.options = options;
    this.ice = options.ice;
  }

  handleSignal(data: SignalPayload): void {
    if (this.disposed) return;
    if (data.kind === 'offer') {
      void this.handleOffer(data.sdp);
      return;
    }
    if (data.kind === 'ice') {
      void this.handleIce(data.candidate);
      return;
    }
    // Answers are only relevant to the offerer.
  }

  stop(reason: string): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.clearDisconnectTimer();
    this.teardown();
    this.setPhase('idle', reason);
    this.options.log('info', `Viewer session stopped: ${reason}`);
  }

  // -------------------------------------------------------------------------

  private async handleOffer(sdp: string): Promise<void> {
    // ICE can arrive before the offer on a first connection: the camera may
    // start gathering before its offer reaches us. Keep those candidates.
    // Once a session already exists, any candidate received before a new
    // offer belongs to the old generation, so drop it instead of leaking it
    // into the previous PeerConnection.
    const earlyIce = this.pc ? [] : this.pendingIce;
    const generation = ++this.generation;
    this.teardown();
    this.remoteDescriptionSet = false;
    this.pendingIce = earlyIce;
    this.localIce = [];
    this.answerSent = false;
    this.startedAt = Date.now();
    this.setPhase('connecting', 'offer received');
    this.options.log('info', 'SDP offer received');

    // A rebuilt session may be the first chance to fetch TURN credentials
    // after they expired (or the Worker finally answered). Until this
    // resolves, incoming ICE is buffered by handleIce below.
    if (this.options.resolveIce) {
      try {
        const next = await this.options.resolveIce();
        if (generation !== this.generation || this.disposed) return;
        this.ice = next;
      } catch (error) {
        if (generation !== this.generation || this.disposed) return;
        this.options.log('warn', `ICE refresh failed: ${describe(error)}`);
      }
    }

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({
        iceServers: this.ice.iceServers,
        iceTransportPolicy: this.ice.iceTransportPolicy,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
    } catch (error) {
      this.options.log(
        'error',
        `RTCPeerConnection failed: ${describe(error)}`,
      );
      this.setPhase('failed', describe(error));
      return;
    }

    this.pc = pc;
    this.options.onPeerConnection(pc);
    this.wire(pc, generation);

    pc.ontrack = (event) => {
      if (this.pc !== pc || generation !== this.generation) return;
      const trackEvent = event as unknown as {
        streams?: MediaStream[];
        track: MediaStreamTrack;
      };
      const stream =
        trackEvent.streams?.[0] ?? new MediaStream([trackEvent.track]);
      this.remoteStream = stream;
      this.options.onRemoteStream(stream);
      this.options.log(
        'info',
        `Remote track received: ${trackEvent.track.kind}`,
      );
    };

    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      if (generation !== this.generation || this.disposed) return;

      this.remoteDescriptionSet = true;
      await this.flushIce();
      if (generation !== this.generation || this.disposed) return;

      const answer = await pc.createAnswer();
      if (generation !== this.generation || this.disposed) return;

      await pc.setLocalDescription(answer);
      if (generation !== this.generation || this.disposed) return;

      // Send the SDP before its ICE candidates. That ordering keeps the
      // camera from applying our candidates to a stale offer and means a
      // candidate can never leak into the previous PeerConnection.
      this.options.sendSignal({
        kind: 'answer',
        sdp: answer.sdp ?? '',
      });
      this.answerSent = true;
      this.flushLocalIce();
      this.options.log('info', 'SDP answer sent');
    } catch (error) {
      if (generation !== this.generation || this.disposed) return;
      this.options.log('error', `Answer failed: ${describe(error)}`);
      this.setPhase('failed', describe(error));
    }
  }

  private wire(pc: RTCPeerConnection, generation: number): void {
    pc.onicecandidate = (event) => {
      if (this.pc !== pc || generation !== this.generation) return;
      const candidate = (
        event as unknown as {
          candidate: {
            candidate: string;
            sdpMid?: string | null;
            sdpMLineIndex?: number | null;
          } | null;
        }
      ).candidate;
      if (!candidate) return;
      const payload: IceCandidatePayload = {
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex: candidate.sdpMLineIndex ?? null,
      };
      // Hold candidates until the answer has been sent.
      if (!this.answerSent) {
        this.localIce.push(payload);
        return;
      }
      this.sendIce(payload);
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc || generation !== this.generation) return;
      const state = pc.connectionState;
      this.options.log(
        state === 'failed' ? 'error' : 'info',
        `PeerConnection: ${state}`,
      );

      if (state === 'connected') {
        this.clearDisconnectTimer();
        this.clearFailureTimer();
        const elapsed = this.startedAt > 0 ? Date.now() - this.startedAt : 0;
        this.options.onConnected(elapsed);
        this.setPhase('live');
      } else if (state === 'connecting') {
        // A renegotiation can report 'connecting' again; keep showing Live
        // while media is still flowing.
        if (this.phase !== 'live') this.setPhase('connecting');
      } else if (state === 'disconnected') {
        this.armDisconnectCheck(pc);
      } else if (state === 'failed') {
        this.armFailureCheck(pc, 'connection failed');
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc || generation !== this.generation) return;
      const state = pc.iceConnectionState;
      this.options.log('debug', `ICE connection: ${state}`);
      if (state === 'failed') {
        this.armFailureCheck(pc, 'ICE failed');
      } else if (state === 'connected' || state === 'completed') {
        this.clearFailureTimer();
      }
    };
  }

  private sendIce(candidate: IceCandidatePayload): void {
    this.options.sendSignal({ kind: 'ice', candidate });
  }

  private flushLocalIce(): void {
    const queued = this.localIce;
    this.localIce = [];
    for (const candidate of queued) this.sendIce(candidate);
  }

  private async handleIce(candidate: IceCandidatePayload): Promise<void> {
    if (!this.pc) {
      this.pendingIce.push(candidate);
      return;
    }
    if (!this.remoteDescriptionSet) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch (error) {
      this.options.log('warn', `addIceCandidate failed: ${describe(error)}`);
    }
  }

  private async flushIce(): Promise<void> {
    const pc = this.pc;
    if (!pc) return;
    const queued = this.pendingIce;
    this.pendingIce = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        this.options.log(
          'warn',
          `Buffered addIceCandidate failed: ${describe(error)}`,
        );
      }
    }
  }

  private armDisconnectCheck(pc: RTCPeerConnection): void {
    if (this.disconnectTimer) return;
    this.disconnectTimer = setTimeout(() => {
      this.disconnectTimer = null;
      if (
        this.pc === pc &&
        pc.connectionState === 'disconnected' &&
        !this.disposed
      ) {
        this.setPhase('failed', 'connection stuck in disconnected');
      }
    }, TIMING.iceDisconnectGraceMs);
  }

  /**
   * ICE can report 'failed' while a relay candidate is still being checked,
   * especially after a cellular handover. Wait a short grace period and only
   * surface the failure if the connection has not recovered.
   */
  private armFailureCheck(pc: RTCPeerConnection, reason: string): void {
    if (this.failureTimer || this.disposed) return;
    this.failureTimer = setTimeout(() => {
      this.failureTimer = null;
      if (this.pc !== pc || this.disposed) return;
      if (isHealthy(pc)) return;
      this.setPhase('failed', reason);
    }, TIMING.iceFailureGraceMs);
  }

  private teardown(): void {
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.localIce = [];
    this.answerSent = false;
    this.clearDisconnectTimer();
    this.clearFailureTimer();

    if (this.pc) {
      const pc = this.pc;
      this.pc = null;
      try {
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      } catch {
        // Already closed.
      }
      this.options.onPeerConnection(null);
    }

    if (this.remoteStream) {
      this.remoteStream = null;
      this.options.onRemoteStream(null);
    }
  }

  private clearDisconnectTimer(): void {
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  private clearFailureTimer(): void {
    if (this.failureTimer) {
      clearTimeout(this.failureTimer);
      this.failureTimer = null;
    }
  }

  private setPhase(phase: SessionPhase, detail?: string): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.options.onPhase(phase, detail);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isHealthy(pc: RTCPeerConnection): boolean {
  const connection = pc.connectionState;
  const ice = pc.iceConnectionState;
  if (connection === 'connected' || ice === 'connected' || ice === 'completed') {
    return true;
  }
  return (
    connection !== 'failed' &&
    connection !== 'disconnected' &&
    ice !== 'failed' &&
    ice !== 'disconnected'
  );
}
