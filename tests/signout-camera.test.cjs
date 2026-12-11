// Sign-out camera cleanup: the device token must not outlive a sign-out.
// Covers src/pairing/forget.ts, which deletes the server registration first
// and always clears local camera credentials.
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
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(
    compiled,
    {
      exports,
      require: (id) => {
        if (!(id in mocks)) throw new Error(`Unmocked import: ${id}`);
        return mocks[id];
      },
      Promise,
      Object,
      Array,
      Error,
      String,
      Boolean,
    },
    { filename: sourcePath },
  );
  return exports;
}

function setup(overrides = {}) {
  const calls = {
    removed: [],
    cleared: 0,
    configs: [],
  };
  const stored = {
    cameraId: 'cam-abc',
    deviceId: 'device-1',
    token: 'fvd_device-1.secret',
    secret: 'pairing-secret',
    ...overrides.stored,
  };
  const mocks = {
    './api': {
      createPairingClient(config) {
        calls.configs.push(config);
        return {
          async removeDevice(deviceId) {
            calls.removed.push(deviceId);
            if (overrides.removeError) throw overrides.removeError;
          },
        };
      },
    },
    './device': {
      async peekCameraCredentials() {
        return stored;
      },
      async clearCameraCredentials() {
        calls.cleared += 1;
      },
    },
  };
  const module = load('src/pairing/forget.ts', mocks);
  return { module, calls };
}

test('sign-out removes the camera from the account and clears local credentials', async () => {
  const { module, calls } = setup();
  const result = await module.forgetCameraRegistration({
    signalingUrl: 'https://signal.test/',
    getAccessToken: async () => 'access-token',
  });

  assert.deepEqual(calls.removed, ['device-1']);
  assert.equal(calls.configs[0].signalingUrl, 'https://signal.test/');
  assert.equal(calls.configs[0].token, 'access-token');
  assert.equal(calls.configs[0].cameraToken, 'fvd_device-1.secret');
  assert.equal(calls.configs[0].cameraSecret, 'pairing-secret');
  assert.equal(calls.cleared, 1);
  assert.equal(result.hadRegistration, true);
  assert.equal(result.removed, true);
  assert.equal(result.error, null);
});

test('an unregistered phone clears locally without calling the API', async () => {
  const { module, calls } = setup({
    stored: { cameraId: 'cam-abc', deviceId: null, token: null, secret: 'pairing-secret' },
  });
  const result = await module.forgetCameraRegistration({
    signalingUrl: 'https://signal.test',
    getAccessToken: async () => 'access-token',
  });

  assert.equal(calls.configs.length, 0);
  assert.equal(calls.removed.length, 0);
  assert.equal(calls.cleared, 1);
  assert.equal(result.hadRegistration, false);
  assert.equal(result.removed, true);
});

test('a failed server deletion still clears the local device token', async () => {
  const { module, calls } = setup({ removeError: new Error('offline') });
  const result = await module.forgetCameraRegistration({
    signalingUrl: 'https://signal.test',
    getAccessToken: async () => 'access-token',
  });

  assert.equal(calls.cleared, 1);
  assert.equal(result.removed, false);
  assert.equal(result.error, 'offline');
});

test('a settings-cached registration is removed when SecureStore is empty', async () => {
  const { module, calls } = setup({
    stored: { cameraId: null, deviceId: null, token: null, secret: null },
  });
  const result = await module.forgetCameraRegistration({
    signalingUrl: 'https://signal.test',
    getAccessToken: async () => 'access-token',
    knownDeviceId: ' device-9 ',
  });

  assert.deepEqual(calls.removed, ['device-9']);
  assert.equal(calls.cleared, 1);
  assert.equal(result.hadRegistration, true);
  assert.equal(result.removed, true);
});

test('a missing access token is reported but local credentials are cleared', async () => {
  const { module, calls } = setup();
  const result = await module.forgetCameraRegistration({
    signalingUrl: 'https://signal.test',
    getAccessToken: async () => null,
  });

  assert.equal(calls.removed.length, 0);
  assert.equal(calls.cleared, 1);
  assert.equal(result.removed, false);
  assert.equal(result.error, 'You must be signed in.');
});
