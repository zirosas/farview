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
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private phase: SessionPhase = 'idle';

  constructor(options: ViewerSessionOptions) {
    this.options = options;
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
    // ICE can arrive before the offer: the camera starts gathering as soon as
    // it sets its local description, before it sends the offer over signaling.
    const earlyIce = this.pc ? [] : this.pendingIce;
    this.teardown();
    const generation = ++this.generation;
    this.remoteDescriptionSet = false;
    this.pendingIce = earlyIce;
    this.startedAt = Date.now();
    this.setPhase('connecting', 'offer received');
    this.options.log('info', 'SDP offer received');

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({
        iceServers: this.options.ice.iceServers,
        iceTransportPolicy: this.options.ice.iceTransportPolicy,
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

      this.options.sendSignal({
        kind: 'answer',
        sdp: answer.sdp ?? '',
      });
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
      this.options.sendSignal({
        kind: 'ice',
        candidate: {
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? null,
          sdpMLineIndex: candidate.sdpMLineIndex ?? null,
        },
      });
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
        const elapsed = this.startedAt > 0 ? Date.now() - this.startedAt : 0;
        this.options.onConnected(elapsed);
        this.setPhase('live');
      } else if (state === 'connecting') {
        this.setPhase('connecting');
      } else if (state === 'disconnected') {
        this.armDisconnectCheck(pc);
      } else if (state === 'failed') {
        this.setPhase('failed', 'connection failed');
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc || generation !== this.generation) return;
      const state = pc.iceConnectionState;
      this.options.log('debug', `ICE connection: ${state}`);
      if (state === 'failed') {
        this.setPhase('failed', 'ICE failed');
      }
    };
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

  private teardown(): void {
    this.remoteDescriptionSet = false;
    this.pendingIce = [];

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

  private setPhase(phase: SessionPhase, detail?: string): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.options.onPhase(phase, detail);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
