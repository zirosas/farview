/**
 * Shared authentication vocabulary.
 *
 * The UI never talks to a native provider SDK directly — it uses the Auth
 * context, which delegates to `auth.service.ts`. Platform SDKs live behind
 * `providers/` so future providers (Sign in with Apple on iOS) slot in
 * without touching the UI or Supabase session management.
 */

/** Sign-in providers. `apple` is reserved for the future iOS flow. */
export type AuthProvider = 'google' | 'apple';

/** Normalized authentication error categories surfaced by the auth service. */
export type AuthErrorCode =
  | 'cancelled'
  | 'play-services'
  | 'no-credentials'
  | 'network'
  | 'configuration'
  | 'provider'
  | 'supabase'
  | 'unknown';

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly provider?: AuthProvider;
  readonly cause?: unknown;

  constructor(
    code: AuthErrorCode,
    message: string,
    options?: { provider?: AuthProvider; cause?: unknown },
  ) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.provider = options?.provider;
    this.cause = options?.cause;
  }
}

/** User dismissed the native account picker — a normal, silent outcome. */
export function isAuthCancellation(error: unknown): boolean {
  return error instanceof AuthError && error.code === 'cancelled';
}

/** Credentials a native provider hands to the auth service. */
export interface ProviderCredentials {
  provider: AuthProvider;
  /** Google-issued OpenID Connect ID token (JWT). */
  idToken: string;
  /** Original nonce value — must be passed to Supabase with the ID token. */
  nonce: string;
}
