const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function load(sourcePath, mocks) {
  const source = fs.readFileSync(path.join(root, sourcePath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (id) => {
      if (!(id in mocks)) throw new Error(`Unmocked import: ${id}`);
      return mocks[id];
    },
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout,
    clearTimeout,
    Date,
  }, { filename: sourcePath });
  return exports;
}

function nodes(tree, predicate, found = []) {
  if (!tree || typeof tree !== 'object') return found;
  if (predicate(tree)) found.push(tree);
  for (const child of [tree.props?.children].flat(Infinity)) nodes(child, predicate, found);
  return found;
}

test('dashboard lists every paired camera and shows the active video', () => {
  const navigation = [];
  const updates = [];
  const settings = { signalingUrl: 'https://example.test', cameraDeviceId: '' };
  const stream = { toURL: () => 'stream://active' };
  const controller = {
    activeCameraId: 'cam-first', cameraOnline: true, phase: 'live',
    signaling: 'online', remoteStream: stream,
    connect() {}, disconnect() {},
  };
  const paired = [
    { pairingId: 'one', cameraId: 'cam-first', name: 'Front door', online: true },
    { pairingId: 'two', cameraId: 'cam-second', name: 'Garden', online: true },
  ];
  const jsx = (type, props) => ({ type, props: props || {} });
  const mocks = new Proxy({
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useEffect() {}, useState: (initial) => [initial, () => {}] },
    'expo-router': { useRouter: () => ({ push: (route) => navigation.push(['push', route]), replace: (route) => navigation.push(['replace', route]) }) },
    'react-native': {
      Pressable: 'Pressable', StyleSheet: { create: (v) => v }, Text: 'Text',
      View: 'View', ScrollView: 'ScrollView', Image: 'Image',
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native-webrtc': { RTCView: 'RTCView' },
    '../../assets/favicon.png': {},
    '../../src/components/Button': { Button: 'Button' },
    '../../src/components/Icon': { Icon: 'Icon' },
    '../../src/components/StatusPill': { StatusPill: 'StatusPill' },
    '../../src/components/ui': { Card: 'Card', ListRow: 'ListRow', SectionHeader: 'SectionHeader', StateBlock: 'StateBlock', IconTile: 'IconTile' },
    '../../src/auth/AuthProvider': { useAuth: () => ({ session: {} }) },
    '../../src/state/devices': { useDevices: () => ({ cameras: paired }) },
    '../../src/state/viewer': { useViewer: () => ({ controller, events: [], lastSeenAt: null }) },
    '../../src/settings': { useSettings: () => ({ settings, update: (patch) => updates.push(patch) }) },
    '../../src/theme': { useTheme: () => ({ colors: new Proxy({}, { get: () => '#000' }) }), radius: { lg: 12, md: 8 }, spacing: new Proxy({}, { get: () => 8 }) },
    '../../src/utils/uiState': {
      formatLastSeen: () => null,
      sessionState: () => ({ label: 'Live', tone: 'live', icon: 'eye' }),
      signalingState: () => ({ label: 'Online', tone: 'ok', icon: 'wifi' }),
    },
  }, { get(target, id) { return target[id] ?? {}; } });
  const Home = load('app/(viewer)/home.tsx', mocks).default;
  const tree = Home();
  const texts = nodes(tree, (node) => node.type === 'Text')
    .map((node) => node.props.children).flat(Infinity);
  assert.ok(texts.includes('Front door'), 'first camera name missing');
  assert.ok(texts.includes('Garden'), 'second camera name missing');
  assert.equal(nodes(tree, (node) => node.type === 'RTCView' && node.props.streamURL === 'stream://active').length, 1);

  controller.activeCameraId = null;
  controller.remoteStream = null;
  controller.phase = 'idle';
  const idleTree = Home();
  const idleTexts = nodes(idleTree, (node) => node.type === 'Text')
    .map((node) => node.props.children).flat(Infinity);
  assert.ok(idleTexts.includes('Front door'), 'paired camera disappears when disarmed');
  assert.ok(idleTexts.includes('Garden'), 'second camera disappears when disarmed');
  assert.equal(nodes(idleTree, (node) => node.type === 'RTCView').length, 0);

  const useAsCamera = nodes(idleTree, (node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Use this phone as a camera')[0];
  assert.ok(useAsCamera, 'Viewer home has no visible way to use this phone as a camera');
  useAsCamera.props.onPress();
  assert.equal(updates.at(-1).mode, 'camera');
  assert.deepEqual(navigation.at(-1), ['replace', '/camera-pair']);

  settings.cameraDeviceId = 'registered-camera';
  useAsCamera.props.onPress();
  assert.deepEqual(navigation.at(-1), ['replace', '/camera']);
});

test('viewer keeps ICE received before the SDP offer', async () => {
  let peer;
  class Peer {
    constructor() { this.candidates = []; peer = this; }
    async setRemoteDescription() {}
    async addIceCandidate(candidate) { this.candidates.push(candidate); }
    async createAnswer() { return { sdp: 'answer' }; }
    async setLocalDescription() {}
    close() {}
  }
  const { ViewerSession } = load('src/webrtc/viewerSession.ts', {
    'react-native-webrtc': { RTCPeerConnection: Peer, MediaStream: class {} },
    '../config': { TIMING: { iceDisconnectGraceMs: 8000, iceFailureGraceMs: 50 } },
  });
  const session = new ViewerSession({
    ice: { iceServers: [], iceTransportPolicy: 'all' },
    sendSignal() {}, onRemoteStream() {}, onPeerConnection() {},
    onPhase() {}, onConnected() {}, log() {},
  });
  session.handleSignal({ kind: 'ice', candidate: { candidate: 'early' } });
  session.handleSignal({ kind: 'offer', sdp: 'offer' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(peer.candidates.length, 1, 'early candidate was discarded');
  assert.equal(peer.candidates[0].candidate, 'early');
});

test('signaling accepts a realistic Supabase access token in viewer hello', () => {
  const { parseClientMessage } = load('shared/protocol.ts', {});
  const token = `eyJhbGciOiJIUzI1NiJ9.${'a'.repeat(900)}.signature`;
  const hello = {
    type: 'hello', protocol: 1, role: 'viewer',
    cameraId: 'cam-z5brwqtp71', clientId: 'view-mock-1', token,
  };
  assert.ok(parseClientMessage(JSON.stringify(hello)), 'viewer hello was rejected as malformed');
});

function renderLive(controller, cameraParam = 'cam-live') {
  const jsx = (type, props) => ({ type, props: props || {} });
  const settings = { signalingUrl: 'https://example.test', cameraId: 'cam-live' };
  const stats = {
    bitrateKbps: 900, fps: 15, bytes: 10_000, packetsLost: 0,
    packetLossPct: 0, rttMs: 20, jitterMs: 1, width: 1280, height: 720,
    iceType: 'direct', localCandidateType: 'host', remoteCandidateType: 'host',
    qualityLimitationReason: null, frames: 100,
  };
  const mocks = new Proxy({
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useEffect() {},
      useRef: () => ({ current: null }),
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    },
    'expo-router': {
      useRouter: () => ({ back() {}, replace() {}, push() {} }),
      useLocalSearchParams: () => ({ camera: cameraParam }),
    },
    'expo-screen-orientation': {
      lockAsync: () => Promise.resolve(),
      OrientationLock: { LANDSCAPE: 'landscape', PORTRAIT_UP: 'portrait' },
    },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native': {
      Pressable: 'Pressable', ScrollView: 'ScrollView', Share: {},
      StyleSheet: { create: (v) => v, absoluteFill: { position: 'absolute' } },
      Text: 'Text', View: 'View',
    },
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    },
    'react-native-webrtc': { RTCView: 'RTCView' },
    '../../src/components/Button': { Button: 'Button' },
    '../../src/components/Icon': { Icon: 'Icon' },
    '../../src/components/StatusPill': { StatusPill: 'StatusPill' },
    '../../src/components/ui': { Card: 'Card', IconTile: 'IconTile' },
    '../../src/components/DebugPanel': { DebugPanel: 'DebugPanel' },
    '../../src/auth/AuthProvider': { useAuth: () => ({ session: {} }) },
    '../../src/hooks/useRtcStats': { useRtcStats: () => stats },
    '../../src/state/devices': { useDevices: () => ({ cameras: [], devices: [] }) },
    '../../src/state/viewer': { useViewer: () => ({ controller, lastSeenAt: null }) },
    '../../src/settings': { useSettings: () => ({ settings, update() {} }) },
    '../../src/theme': {
      useTheme: () => ({ colors: new Proxy({}, { get: () => '#000' }), dark: false }),
      radius: { lg: 12, md: 8, sm: 4, pill: 99 },
      spacing: new Proxy({}, { get: () => 8 }),
    },
    '../../src/config': { VIDEO: { height: 720, frameRate: 15 } },
    '../../src/utils/format': new Proxy({}, { get: () => () => '' }),
    '../../src/utils/signalingUrl': { displaySignalingUrl: () => 'example.test' },
    '../../src/utils/uiState': {
      formatLastSeen: () => null,
      sessionState: () => ({ label: 'Live', tone: 'live', icon: 'eye', pulse: true }),
      signalingState: () => ({ label: 'Online', tone: 'ok', icon: 'wifi' }),
    },
  }, { get(target, id) { return target[id] ?? {}; } });
  return load('app/(viewer)/live.tsx', mocks).default();
}

function liveController(overrides = {}) {
  return {
    activeCameraId: 'cam-live', cameraOnline: true, phase: 'live',
    signaling: 'online', signalingDetail: undefined, phaseDetail: undefined,
    remoteStream: null, pc: null, connectedAt: Date.now(), entries: [],
    connect() {}, disconnect() {}, retry() {}, clearLogs() {},
    ...overrides,
  };
}

test('live screen renders the received stream for the target camera', () => {
  const stream = { toURL: () => 'stream://live' };
  const tree = renderLive(liveController({ remoteStream: stream }));
  assert.equal(
    nodes(tree, (node) => node.type === 'RTCView' && node.props.streamURL === 'stream://live').length,
    1,
    'the live screen did not render the received MediaStream',
  );
});

test('live screen never shows a stale stream from another camera', () => {
  const stream = { toURL: () => 'stream://stale' };
  const tree = renderLive(
    liveController({ remoteStream: stream, activeCameraId: 'cam-other' }),
    'cam-live',
  );
  assert.equal(nodes(tree, (node) => node.type === 'RTCView').length, 0);

  const disconnected = renderLive(liveController({ remoteStream: null }));
  assert.equal(nodes(disconnected, (node) => node.type === 'RTCView').length, 0);
  const texts = nodes(disconnected, (node) => node.type === 'Text')
    .map((node) => node.props.children).flat(Infinity);
  assert.ok(texts.includes('Connecting'), 'no explanation shown while waiting for video');
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function viewerPeerClass(onCreate) {
  return class Peer {
    constructor(config) {
      this.config = config;
      this.candidates = [];
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      onCreate(this);
    }
    async setRemoteDescription() {}
    async addIceCandidate(candidate) { this.candidates.push(candidate); }
    async createAnswer() { return { sdp: 'answer' }; }
    async setLocalDescription() {
      this.connectionState = 'connected';
      this.iceConnectionState = 'connected';
    }
    close() {}
  };
}

function viewerHarness(options = {}) {
  const peers = [];
  const phases = [];
  const sent = [];
  const Peer = viewerPeerClass((peer) => peers.push(peer));
  const { ViewerSession } = load('src/webrtc/viewerSession.ts', {
    'react-native-webrtc': { RTCPeerConnection: Peer, MediaStream: class {} },
    '../config': { TIMING: { iceDisconnectGraceMs: 8000, iceFailureGraceMs: 30 } },
  });
  const session = new ViewerSession({
    ice: {
      iceServers: [{ urls: 'turn:old.example', username: 'old', credential: 'old' }],
      iceTransportPolicy: 'all',
    },
    resolveIce: options.resolveIce,
    sendSignal: (data) => sent.push(data),
    onRemoteStream() {},
    onPeerConnection() {},
    onPhase: (phase) => phases.push(phase),
    onConnected() {},
    log() {},
  });
  return { session, peers, phases, sent };
}

test('viewer refreshes TURN credentials for every new camera offer', async () => {
  let refreshes = 0;
  const { session, peers, sent } = viewerHarness({
    resolveIce: async () => {
      refreshes += 1;
      return {
        iceServers: [
          { urls: `turn:new-${refreshes}.example`, username: 'u', credential: 'c' },
        ],
        iceTransportPolicy: 'all',
      };
    },
  });

  session.handleSignal({ kind: 'offer', sdp: 'offer-1' });
  await sleep(0);
  session.handleSignal({ kind: 'offer', sdp: 'offer-2' });
  await sleep(0);

  assert.equal(refreshes, 2, 'ICE was not re-resolved on the new offer');
  assert.equal(peers.length, 2);
  assert.equal(peers[0].config.iceServers[0].urls, 'turn:new-1.example');
  assert.equal(
    peers[1].config.iceServers[0].urls,
    'turn:new-2.example',
    'the rebuilt PeerConnection reused stale ICE credentials',
  );
  assert.equal(sent.filter((item) => item.kind === 'answer').length, 2);
});

test('viewer keeps working when ICE refresh fails', async () => {
  const { session, peers, sent } = viewerHarness({
    resolveIce: async () => {
      throw new Error('TURN unavailable');
    },
  });

  session.handleSignal({ kind: 'offer', sdp: 'offer-1' });
  await sleep(0);

  assert.equal(peers.length, 1);
  assert.equal(peers[0].config.iceServers[0].urls, 'turn:old.example');
  assert.equal(sent.filter((item) => item.kind === 'answer').length, 1);
});

test('viewer waits out a transient ICE failure instead of failing the session', async () => {
  const { session, peers, phases } = viewerHarness();

  session.handleSignal({ kind: 'offer', sdp: 'offer-1' });
  await sleep(0);
  const peer = peers[0];

  peer.connectionState = 'failed';
  peer.iceConnectionState = 'failed';
  peer.oniceconnectionstatechange();
  await sleep(10);
  assert.ok(!phases.includes('failed'), 'transient ICE failure failed immediately');

  peer.connectionState = 'connected';
  peer.iceConnectionState = 'connected';
  peer.oniceconnectionstatechange();
  await sleep(40);
  assert.ok(!phases.includes('failed'), 'recovered ICE failure still failed the session');
});

test('viewer reports a sustained ICE failure after the grace period', async () => {
  const { session, peers, phases } = viewerHarness();

  session.handleSignal({ kind: 'offer', sdp: 'offer-1' });
  await sleep(0);
  const peer = peers[0];

  peer.connectionState = 'failed';
  peer.iceConnectionState = 'failed';
  peer.oniceconnectionstatechange();
  await sleep(50);

  assert.ok(phases.includes('failed'), 'sustained ICE failure was never surfaced');
});

test('camera rides out a transient ICE failure before restarting', async () => {
  const peers = [];
  const phases = [];
  const track = { kind: 'video', getSettings: () => ({}), stop() {} };
  class Stream {
    getTracks() { return [track]; }
    getVideoTracks() { return [track]; }
  }
  class Peer {
    constructor(config) {
      this.config = config;
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      peers.push(this);
    }
    addTrack() {}
    getSenders() { return []; }
    async createOffer() { return { sdp: 'offer' }; }
    async setLocalDescription() {}
    async addIceCandidate() {}
    close() {}
  }
  const { CameraSession } = load('src/webrtc/cameraSession.ts', {
    'react-native-webrtc': {
      mediaDevices: { getUserMedia: async () => new Stream() },
      RTCPeerConnection: Peer,
    },
    '../config': {
      TIMING: {
        iceDisconnectGraceMs: 8000,
        iceFailureGraceMs: 30,
        sessionRestartDelayMs: 10,
        sessionRestartMaxDelayMs: 20,
      },
      VIDEO: { width: 640, height: 480, frameRate: 15, maxBitrate: 500_000 },
    },
  });
  const session = new CameraSession('view-1', {
    ice: { iceServers: [], iceTransportPolicy: 'all' },
    sendSignal() {},
    onLocalStream() {},
    onPeerConnection() {},
    onPhase: (phase) => phases.push(phase),
    onConnected() {},
    log() {},
  });

  await session.start();
  const peer = peers[0];
  peer.connectionState = 'failed';
  peer.iceConnectionState = 'failed';
  peer.oniceconnectionstatechange();
  await sleep(10);
  assert.ok(!phases.includes('reconnecting'), 'transient ICE failure restarted immediately');

  peer.connectionState = 'connected';
  peer.iceConnectionState = 'connected';
  peer.oniceconnectionstatechange();
  await sleep(40);
  assert.ok(!phases.includes('reconnecting'), 'recovered failure still restarted the camera');
  assert.equal(peers.length, 1);
});

test('camera restarts after a sustained ICE failure', async () => {
  const peers = [];
  const phases = [];
  const track = { kind: 'video', getSettings: () => ({}), stop() {} };
  class Stream {
    getTracks() { return [track]; }
    getVideoTracks() { return [track]; }
  }
  class Peer {
    constructor(config) {
      this.config = config;
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      peers.push(this);
    }
    addTrack() {}
    getSenders() { return []; }
    async createOffer() { return { sdp: 'offer' }; }
    async setLocalDescription() {}
    async addIceCandidate() {}
    close() {}
  }
  const { CameraSession } = load('src/webrtc/cameraSession.ts', {
    'react-native-webrtc': {
      mediaDevices: { getUserMedia: async () => new Stream() },
      RTCPeerConnection: Peer,
    },
    '../config': {
      TIMING: {
        iceDisconnectGraceMs: 8000,
        iceFailureGraceMs: 30,
        sessionRestartDelayMs: 10,
        sessionRestartMaxDelayMs: 20,
      },
      VIDEO: { width: 640, height: 480, frameRate: 15, maxBitrate: 500_000 },
    },
  });
  const session = new CameraSession('view-1', {
    ice: { iceServers: [], iceTransportPolicy: 'all' },
    sendSignal() {},
    onLocalStream() {},
    onPeerConnection() {},
    onPhase: (phase) => phases.push(phase),
    onConnected() {},
    log() {},
  });

  await session.start();
  const peer = peers[0];
  peer.connectionState = 'failed';
  peer.iceConnectionState = 'failed';
  peer.oniceconnectionstatechange();
  await sleep(50);

  assert.ok(phases.includes('reconnecting'), 'sustained failure never restarted the camera');
  await sleep(40);
  assert.equal(peers.length, 2, 'camera session was not rebuilt after the failure');
});

test('credential revocation stops camera capture and the viewer peer connection', async () => {
  for (const role of ['camera', 'viewer']) {
    let client;
    let stopped = 0;
    const effects = [];
    const cleanups = [];
    const react = {
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      useRef: (current) => ({ current }),
      useCallback: (callback) => callback,
      useEffect: (effect) => effects.push(effect),
    };
    class SignalClient {
      constructor(options) { this.options = options; client = this; }
      connect() {}
      disconnect() { this.options.onStatus('closed'); }
      send() {}
    }
    class Session {
      constructor(viewerId) { this.viewerId = viewerId; }
      async start() {}
      stop() { stopped += 1; }
    }
    const mocks = {
      react,
      'react-native-webrtc': { permissions: { query: async () => 'granted' } },
      '../signaling/client': { SignalingClient: SignalClient },
      '../config': { TIMING: { turnRefreshMs: 60000 } },
      '../utils/id': { createClientId: () => 'test-client' },
      '../webrtc/ice': { buildIceConfig: () => ({}), describeIceConfig: () => '' },
      '../webrtc/turn': { resolveIceConfig: async () => ({ ice: {}, summary: '' }) },
      '../webrtc/cameraSession': { CameraSession: Session },
      '../webrtc/viewerSession': { ViewerSession: Session },
      './useLogger': { useLogger: () => ({ entries: [], log() {}, clear() {} }) },
    };
    const file = role === 'camera' ? 'useCameraController' : 'useViewerController';
    const module = load(`src/hooks/${file}.ts`, mocks);
    const settings = { signalingUrl: 'https://example.test', deviceId: 'dev-testing123' };
    const controller = module[file](settings, role === 'camera'
      ? { cameraId: 'cam-testing123', deviceId: 'dev-testing123', getToken: async () => 'device-token' }
      : async () => 'user-token');
    for (const effect of effects) {
      const cleanup = effect();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
    if (role === 'camera') {
      client.options.onMessage({ type: 'viewer-joined', viewerId: 'viewer-test' });
    } else {
      controller.connect('cam-testing123');
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(client, `${role} did not connect`);
    client.options.onStatus('reconnecting', 'temporary network loss');
    assert.equal(stopped, 0, `${role} stopped on a temporary connection loss`);
    client.options.onStatus('error', 'credentials revoked');
    assert.equal(stopped, 1, `${role} kept streaming after credential revocation`);
    for (const cleanup of cleanups) cleanup();
  }
});
