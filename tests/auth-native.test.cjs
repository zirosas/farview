// Native authentication tests: nonce generation, Google provider error
// normalization and the Supabase ID token exchange in auth.service.ts.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
      Number,
      Boolean,
      RegExp,
      Date,
    },
    { filename: sourcePath },
  );
  return exports;
}

// --- Shared (real) modules -------------------------------------------------

const sha256hex = (value) =>
  crypto.createHash('sha256').update(value).digest('hex');

const authTypes = load('src/auth/auth.types.ts', {});
const expoCryptoMock = {
  CryptoDigestAlgorithm: { SHA_256: 'SHA-256' },
  CryptoEncoding: { HEX: 'hex' },
  getRandomBytesAsync: async (count) =>
    new Uint8Array(crypto.randomBytes(count)),
  digestStringAsync: async (_algo, value, _options) => sha256hex(value),
};
const nonce = load('src/auth/nonce.ts', { 'expo-crypto': expoCryptoMock });

const statusCodes = {
  ONE_TAP_START_FAILED: 'ONE_TAP_START_FAILED',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  IN_PROGRESS: 'IN_PROGRESS',
  SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  DEVELOPER_ERROR: 'DEVELOPER_ERROR',
};

// --- nonce -----------------------------------------------------------------

test('nonce digest is the SHA-256 hex of the raw value', async () => {
  const pair = await nonce.createNonce();
  assert.equal(pair.raw.length, 64);
  assert.match(pair.raw, /^[0-9a-f]{64}$/);
  assert.equal(pair.digest, sha256hex(pair.raw));
  assert.match(pair.digest, /^[0-9a-f]{64}$/);
});

test('nonce pairs are unique per attempt (never reused)', async () => {
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) {
    const pair = await nonce.createNonce();
    assert.ok(!seen.has(pair.raw));
    assert.ok(!seen.has(pair.digest));
    seen.add(pair.raw);
    seen.add(pair.digest);
  }
});

test('isSha256HexDigest accepts digests and rejects other shapes', () => {
  assert.equal(nonce.isSha256HexDigest('a'.repeat(64)), true);
  assert.equal(nonce.isSha256HexDigest('A'.repeat(64)), false); // uppercase
  assert.equal(nonce.isSha256HexDigest('short'), false);
  assert.equal(nonce.isSha256HexDigest(null), false);
});

// --- Google provider -------------------------------------------------------

function makeGoogleSdkMock(overrides = {}) {
  const calls = {
    configure: [],
    checkPlayServices: 0,
    presentExplicitSignIn: 0,
    signOut: 0,
  };
  const behavior = {
    response: { type: 'success', data: { idToken: 'google-id-token' } },
    playServicesError: null,
    explicitError: null,
    ...overrides,
  };
  const sdk = {
    calls,
    GoogleOneTapSignIn: {
      configure: (params) => calls.configure.push(params),
      checkPlayServices: async () => {
        calls.checkPlayServices += 1;
        if (behavior.playServicesError) throw behavior.playServicesError;
      },
      presentExplicitSignIn: async () => {
        calls.presentExplicitSignIn += 1;
        if (behavior.explicitError) throw behavior.explicitError;
        return behavior.response;
      },
      signOut: async () => {
        calls.signOut += 1;
      },
    },
    isSuccessResponse: (response) =>
      response?.type === 'success' && response?.data != null,
    isNoSavedCredentialFoundResponse: (response) =>
      response?.type === 'noSavedCredentialFound',
    isErrorWithCode: (error) => Boolean(error && typeof error.code === 'string'),
    statusCodes,
  };
  return sdk;
}

function loadGoogleProvider({ webClientId, noncePair, googleSdk, iosClientId = '' }) {
  return load('src/auth/providers/google.ts', {
    'react-native-nitro-google-signin': googleSdk,
    '../../config': {
      GOOGLE_WEB_CLIENT_ID: webClientId,
      GOOGLE_IOS_CLIENT_ID: iosClientId,
    },
    '../nonce': { createNonce: async () => noncePair },
    '../auth.types': authTypes,
  });
}

const NONCE_PAIR = {
  raw: 'raw-nonce-value',
  digest: 'd'.repeat(64),
};

test('google provider returns id token with the raw nonce', async () => {
  const sdk = makeGoogleSdkMock();
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  const credentials = await provider.requestGoogleCredentials();

  assert.deepEqual(JSON.parse(JSON.stringify(credentials)), {
    provider: 'google',
    idToken: 'google-id-token',
    nonce: 'raw-nonce-value',
  });
  // The digest — never the raw value — goes to the native SDK.
  assert.deepEqual(
    JSON.parse(JSON.stringify(sdk.calls.configure)),
    [
      {
        webClientId: 'web-id.apps.googleusercontent.com',
        iosClientId: null,
        nonce: 'd'.repeat(64),
      },
    ],
  );
});

test('google provider re-configures per attempt so nonces are never reused', async () => {
  const sdk = makeGoogleSdkMock();
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });
  await provider.requestGoogleCredentials();
  await provider.requestGoogleCredentials();
  assert.equal(sdk.calls.configure.length, 2);
});

test('google provider forwards the iOS client ID when configured', async () => {
  const sdk = makeGoogleSdkMock();
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    iosClientId: 'ios-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });
  await provider.requestGoogleCredentials();
  assert.equal(sdk.calls.configure[0]?.iosClientId, 'ios-id.apps.googleusercontent.com');
});

test('google provider normalizes user cancellation', async () => {
  const sdk = makeGoogleSdkMock({
    response: { type: 'cancelled', data: null },
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.ok(error instanceof authTypes.AuthError);
    assert.equal(error.code, 'cancelled');
    assert.equal(authTypes.isAuthCancellation(error), true);
    return true;
  });
});

test('google provider surfaces a missing account instead of a silent cancel', async () => {
  const sdk = makeGoogleSdkMock({
    response: { type: 'noSavedCredentialFound', data: null },
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.ok(error instanceof authTypes.AuthError);
    assert.equal(error.code, 'no-credentials');
    assert.match(error.message, /SHA-1/);
    return true;
  });
});

test('google provider rejects a missing ID token', async () => {
  const sdk = makeGoogleSdkMock({
    response: { type: 'success', data: { idToken: '' } },
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.equal(error.code, 'no-credentials');
    return true;
  });
});

test('google provider maps Play Services failures', async () => {
  const sdk = makeGoogleSdkMock({
    playServicesError: Object.assign(
      new Error('Play services not available'),
      { code: statusCodes.PLAY_SERVICES_NOT_AVAILABLE },
    ),
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.equal(error.code, 'play-services');
    return true;
  });
});

test('google provider maps DEVELOPER_ERROR to configuration', async () => {
  const sdk = makeGoogleSdkMock({
    explicitError: Object.assign(new Error('bad oauth client'), {
      code: statusCodes.DEVELOPER_ERROR,
    }),
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.equal(error.code, 'configuration');
    return true;
  });
});

test('google provider maps thrown SIGN_IN_CANCELLED to cancellation', async () => {
  const sdk = makeGoogleSdkMock({
    explicitError: Object.assign(new Error('cancelled'), {
      code: statusCodes.SIGN_IN_CANCELLED,
    }),
  });
  const provider = loadGoogleProvider({
    webClientId: 'web-id.apps.googleusercontent.com',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.equal(error.code, 'cancelled');
    return true;
  });
});

test('google provider reports missing web client configuration', async () => {
  const sdk = makeGoogleSdkMock();
  const provider = loadGoogleProvider({
    webClientId: '',
    noncePair: NONCE_PAIR,
    googleSdk: sdk,
  });

  await assert.rejects(provider.requestGoogleCredentials(), (error) => {
    assert.equal(error.code, 'configuration');
    return true;
  });
  assert.equal(sdk.calls.configure.length, 0);
});

// --- auth.service ----------------------------------------------------------

function makeSupabaseMock(result = { error: null, data: { session: { access_token: 'access-token' } } }) {
  const calls = { signInWithIdToken: [], signOut: 0, signOutScopes: [] };
  return {
    calls,
    supabase: {
      auth: {
        signInWithIdToken: async (params) => {
          calls.signInWithIdToken.push(params);
          return result;
        },
        signOut: async (options) => {
          calls.signOutScopes.push(options.scope);
          calls.signOut += 1;
        },
      },
    },
  };
}

function loadService({ googleCredentials, googleError, supabaseClient }) {
  return load('src/auth/auth.service.ts', {
    './supabase': { supabase: supabaseClient },
    './providers/google': {
      requestGoogleCredentials: async () => {
        if (googleError) throw googleError;
        return googleCredentials;
      },
      clearGoogleSession: async () => {},
    },
    './auth.types': authTypes,
  });
}

test('service exchanges the Google ID token with Supabase using the raw nonce', async () => {
  const { calls, supabase } = makeSupabaseMock();
  const service = loadService({
    googleCredentials: {
      provider: 'google',
      idToken: 'google-id-token',
      nonce: 'raw-nonce-value',
    },
    supabaseClient: supabase,
  });

  const session = await service.signInWithProvider('google');

  assert.equal(session.access_token, 'access-token');

  assert.deepEqual(
    JSON.parse(JSON.stringify(calls.signInWithIdToken)),
    [
      {
        provider: 'google',
        token: 'google-id-token',
        nonce: 'raw-nonce-value',
      },
    ],
  );
});

test('service wraps Supabase failures without leaking tokens', async () => {
  const { supabase } = makeSupabaseMock({
    error: new Error('Invalid ID token audience'),
  });
  const service = loadService({
    googleCredentials: {
      provider: 'google',
      idToken: 'google-id-token',
      nonce: 'raw-nonce-value',
    },
    supabaseClient: supabase,
  });

  await assert.rejects(service.signInWithProvider('google'), (error) => {
    assert.ok(error instanceof authTypes.AuthError);
    assert.equal(error.code, 'supabase');
    assert.doesNotMatch(error.message, /google-id-token/);
    return true;
  });
});

test('service reports a missing Supabase configuration', async () => {
  const service = loadService({
    googleCredentials: null,
    supabaseClient: null,
  });

  await assert.rejects(service.signInWithProvider('google'), (error) => {
    assert.equal(error.code, 'configuration');
    return true;
  });
});

test('service propagates provider cancellation without calling Supabase', async () => {
  const { calls, supabase } = makeSupabaseMock();
  const service = loadService({
    googleError: new authTypes.AuthError('cancelled', 'Google sign-in was cancelled.', {
      provider: 'google',
    }),
    supabaseClient: supabase,
  });

  await assert.rejects(service.signInWithProvider('google'), (error) => {
    assert.equal(error.code, 'cancelled');
    return true;
  });
  assert.equal(calls.signInWithIdToken.length, 0);
});

test('service sign-out clears the Supabase session', async () => {
  const { calls, supabase } = makeSupabaseMock();
  const service = loadService({
    googleCredentials: null,
    supabaseClient: supabase,
  });

  await service.signOutFromAllProviders();
  assert.equal(calls.signOut, 1);
});

test('service sign-out works without a configured Supabase client', async () => {
  const service = loadService({
    googleCredentials: null,
    supabaseClient: null,
  });
  await service.signOutFromAllProviders();
});

test('camera account switching signs out only this phone, preserving the viewer session', async () => {
  const { calls, supabase } = makeSupabaseMock();
  const service = loadService({ googleCredentials: null, supabaseClient: supabase });
  await service.signOutFromAllProviders('local');
  assert.deepEqual(calls.signOutScopes, ['local']);
});
