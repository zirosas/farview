import {
  mediaDevices,
  RTCPeerConnection,
  type MediaStream,
} from 'react-native-webrtc';

import type { IceCandidatePayload, SignalPayload } from '../../shared/protocol';
import { TIMING, VIDEO } from '../config';
import type { LogLevel, SessionPhase } from '../types';
import type { IceConfig } from './ice';

export interface CameraSessionOptions {
  ice: IceConfig;
  /**
   * Optional provider for fresh ICE/TURN credentials. Called whenever the
   * session is rebuilt so credential expiry cannot break a long-lived camera.
   */
  resolveIce?: () => Promise<IceConfig>;
  video?: {
    width: number;
    height: number;
    frameRate: number;
    maxBitrate: number;
  };
  sendSignal: (data: SignalPayload) => void;
  onLocalStream: (stream: MediaStream | null) => void;
  onPeerConnection: (pc: RTCPeerConnection | null) => void;
  onPhase: (phase: SessionPhase, detail?: string) => void;
  onConnected: (elapsedMs: number) => void;
  log: (level: LogLevel, message: string) => void;
}

/**
 * Camera side of the WebRTC session.
 *
 * The camera is always the offerer. Media capture only starts when the server
 * reports a viewer, and every track is stopped as soon as the viewer leaves,
 * the connection fails, or the session is disposed.
 */
export class CameraSession {
  readonly viewerId: string;

  private readonly options: CameraSessionOptions;
  private readonly video: NonNullable<CameraSessionOptions['video']>;

  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private generation = 0;
  private disposed = false;
  private remoteDescriptionSet = false;
  private pendingIce: IceCandidatePayload[] = [];
  private localIce: IceCandidatePayload[] = [];
  private offerSent = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private failureTimer: ReturnType<typeof setTimeout> | null = null;
  private restartAttempt = 0;
  private ice: IceConfig;
  private startedAt = 0;
  private phase: SessionPhase = 'idle';

  constructor(viewerId: string, options: CameraSessionOptions) {
    this.viewerId = viewerId;
    this.options = options;
    this.video = options.video ?? VIDEO;
    this.ice = options.ice;
  }

  async start(): Promise<void> {
    if (this.disposed) return;
    await this.begin();
  }

  handleSignal(data: SignalPayload): void {
    if (this.disposed) return;
    if (data.kind === 'answer') {
      void this.handleAnswer(data.sdp);
      return;
    }
    if (data.kind === 'ice') {
      void this.handleIce(data.candidate);
      return;
    }
    this.options.log('warn', 'Camera received an unexpected offer');
  }

  /** Restart after a viewer request or an ICE failure. */
  restart(reason: string): void {
    if (this.disposed || this.restartTimer) return;
    this.scheduleRestart(reason);
  }

  stop(reason: string): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.clearTimers();
    this.teardown();
    this.setPhase('idle', reason);
    this.options.log('info', `Camera session stopped: ${reason}`);
  }

  // -------------------------------------------------------------------------

  private async begin(): Promise<void> {
    const generation = ++this.generation;
    this.startedAt = Date.now();
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.localIce = [];
    this.offerSent = false;
    this.setPhase('acquiring');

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

    this.options.log(
      'info',
      `Requesting camera ${this.video.width}x${this.video.height}@${this.video.frameRate} (audio off)`,
    );

    let stream: MediaStream;
    try {
      stream = await mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'environment',
          width: { ideal: this.video.width, max: this.video.width },
          height: { ideal: this.video.height, max: this.video.height },
          frameRate: { ideal: this.video.frameRate, max: this.video.frameRate },
        },
      });
    } catch (error) {
      if (generation !== this.generation || this.disposed) return;
      const message = describe(error);
      this.setPhase('failed', message);
      this.options.log('error', `getUserMedia failed: ${message}`);
      return;
    }

    if (generation !== this.generation || this.disposed) {
      stopStream(stream);
      return;
    }

    const track = stream.getVideoTracks()[0];
    if (!track) {
      stopStream(stream);
      this.setPhase('failed', 'camera returned no video track');
      this.options.log('error', 'Camera returned no video track');
      return;
    }

    this.stream = stream;
    this.options.onLocalStream(stream);

    const settings = track.getSettings();
    this.options.log(
      'info',
      `Camera actual: ${settings.width ?? '?'}x${settings.height ?? '?'} @ ${settings.frameRate ?? '?'} fps`,
    );

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({
        iceServers: this.ice.iceServers,
        iceTransportPolicy: this.ice.iceTransportPolicy,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
    } catch (error) {
      stopStream(stream);
      this.stream = null;
      this.options.onLocalStream(null);
      this.setPhase('failed', describe(error));
      this.options.log(
        'error',
        `RTCPeerConnection failed: ${describe(error)}`,
      );
      return;
    }

    this.pc = pc;
    this.options.onPeerConnection(pc);
    this.wire(pc, generation);

    for (const mediaTrack of stream.getTracks()) {
      pc.addTrack(mediaTrack, stream);
    }

    await this.applyBitrate(pc);

    if (generation !== this.generation || this.disposed) return;

    try {
      const offer = await pc.createOffer({});
      if (generation !== this.generation || this.disposed) return;
      await pc.setLocalDescription(offer);
      if (generation !== this.generation || this.disposed) return;
      // Send the offer before its ICE candidates so the viewer never applies
      // a new candidate to the previous PeerConnection during a restart.
      this.options.sendSignal({ kind: 'offer', sdp: offer.sdp ?? '' });
      this.offerSent = true;
      this.flushLocalIce();
      this.setPhase('connecting', 'offer sent');
      this.options.log('info', 'SDP offer sent');
    } catch (error) {
      if (generation !== this.generation || this.disposed) return;
      this.options.log('error', `Offer failed: ${describe(error)}`);
      this.scheduleRestart('offer failed');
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
      // Hold candidates until the offer has been sent.
      if (!this.offerSent) {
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
        this.restartAttempt = 0;
        const elapsed = this.startedAt > 0 ? Date.now() - this.startedAt : 0;
        this.options.onConnected(elapsed);
        this.setPhase('live');
      } else if (state === 'connecting') {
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

  private async handleAnswer(sdp: string): Promise<void> {
    const pc = this.pc;
    if (!pc) {
      this.options.log('warn', 'Answer received without a peer connection');
      return;
    }
    if (pc.signalingState !== 'have-local-offer') {
      this.options.log(
        'warn',
        `Ignoring answer in signaling state ${pc.signalingState}`,
      );
      return;
    }

    try {
      await pc.setRemoteDescription({ type: 'answer', sdp });
      this.remoteDescriptionSet = true;
      await this.flushIce();
      this.options.log('info', 'SDP answer applied');
    } catch (error) {
      this.options.log('error', `setRemoteDescription failed: ${describe(error)}`);
      this.scheduleRestart('answer failed');
    }
  }

  private async handleIce(candidate: IceCandidatePayload): Promise<void> {
    if (!this.pc) return;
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

  private async applyBitrate(pc: RTCPeerConnection): Promise<void> {
    const sender = pc
      .getSenders()
      .find((candidate) => candidate.track?.kind === 'video');
    if (!sender) return;

    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings || parameters.encodings.length === 0) {
        parameters.encodings = [
          {
            active: true,
            maxBitrate: this.video.maxBitrate,
            maxFramerate: this.video.frameRate,
          },
        ];
      } else {
        for (const encoding of parameters.encodings) {
          encoding.active = true;
          encoding.maxBitrate = this.video.maxBitrate;
          encoding.maxFramerate = this.video.frameRate;
        }
      }
      parameters.degradationPreference = 'balanced';
      await sender.setParameters(parameters);
      this.options.log(
        'info',
        `Sender capped at ${Math.round(this.video.maxBitrate / 1000)} kbps / ${this.video.frameRate} fps`,
      );
    } catch (error) {
      this.options.log(
        'warn',
        `Could not apply bitrate cap: ${describe(error)}`,
      );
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
        this.scheduleRestart('connection stuck in disconnected');
      }
    }, TIMING.iceDisconnectGraceMs);
  }

  /**
   * ICE can report 'failed' transiently while a relay candidate is still
   * being checked (common on cellular). Wait a short grace period before
   * rebuilding the session, otherwise a brief blip turns into a restart
   * loop where the viewer keeps falling back to Connecting.
   */
  private armFailureCheck(pc: RTCPeerConnection, reason: string): void {
    if (this.failureTimer || this.disposed) return;
    this.failureTimer = setTimeout(() => {
      this.failureTimer = null;
      if (this.pc !== pc || this.disposed) return;
      if (isHealthy(pc)) return;
      this.scheduleRestart(reason);
    }, TIMING.iceFailureGraceMs);
  }

  private scheduleRestart(reason: string): void {
    if (this.disposed || this.restartTimer) return;

    this.setPhase('reconnecting', reason);
    this.options.log('warn', `Restarting camera session: ${reason}`);
    this.clearTimers();
    this.teardown();

    // Back off after repeated failures so a flapping radio does not rebuild
    // the camera pipeline every second.
    const delay = Math.min(
      TIMING.sessionRestartDelayMs * 2 ** this.restartAttempt,
      TIMING.sessionRestartMaxDelayMs,
    );
    this.restartAttempt += 1;

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.disposed) void this.begin();
    }, delay);
  }

  private teardown(): void {
    this.remoteDescriptionSet = false;
    this.pendingIce = [];
    this.localIce = [];
    this.offerSent = false;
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

    if (this.stream) {
      stopStream(this.stream);
      this.stream = null;
      this.options.onLocalStream(null);
    }
  }

  private clearTimers(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.clearDisconnectTimer();
    this.clearFailureTimer();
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

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore.
    }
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
