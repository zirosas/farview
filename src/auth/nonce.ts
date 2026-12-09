import * as Crypto from 'expo-crypto';

/**
 * Replay-protection nonces for native provider sign-in.
 *
 * Per authentication attempt:
 *   1. `raw`    — cryptographically secure random value.
 *   2. `digest` — SHA-256 hex digest of `raw`.
 *
 * The digest is handed to the native Google SDK (it embeds it as the `nonce`
 * claim of the returned ID token); the raw value is passed to Supabase's
 * `signInWithIdToken()`, which hashes it and compares against that claim.
 * A fresh pair must be generated for every attempt — never reuse a nonce.
 */

const NONCE_BYTES = 32;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

export interface NoncePair {
  /** Original random value. Only ever sent to Supabase. */
  raw: string;
  /** SHA-256 hex digest of `raw`. Only ever sent to the native Google SDK. */
  digest: string;
}

export async function createNonce(): Promise<NoncePair> {
  const bytes = await Crypto.getRandomBytesAsync(NONCE_BYTES);
  const raw = toHex(bytes);
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    raw,
    { encoding: Crypto.CryptoEncoding.HEX },
  );
  return { raw, digest };
}

/** True when `value` looks like a SHA-256 hex digest (what Google embeds). */
export function isSha256HexDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}
