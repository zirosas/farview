import {
  GoogleOneTapSignIn,
  isErrorWithCode,
  isNoSavedCredentialFoundResponse,
  isSuccessResponse,
  statusCodes,
} from 'react-native-nitro-google-signin';

import { GOOGLE_IOS_CLIENT_ID, GOOGLE_WEB_CLIENT_ID } from '../../config';
import { createNonce } from '../nonce';
import { AuthError, type ProviderCredentials } from '../auth.types';

/**
 * Native Google Sign-In on Android (Credential Manager).
 *
 * The "Continue with Google" button maps to `presentExplicitSignIn()`, which
 * always shows the Google account chooser (all device accounts + add account).
 * That keeps the flow predictable and makes account switching trivial.
 *
 * A fresh nonce pair is generated for every attempt: the SHA-256 digest goes
 * to Google (embedded in the returned ID token), the raw value is returned to
 * the auth service for `supabase.auth.signInWithIdToken()`.
 */

const GOOGLE_PROVIDER = 'google' as const;

/** Clear the native Google credential state (used on logout). */
export async function clearGoogleSession(): Promise<void> {
  try {
    await GoogleOneTapSignIn.signOut();
  } catch {
    // The Supabase session is already gone; a stale native credential state
    // must never block logout.
  }
}

export async function requestGoogleCredentials(): Promise<ProviderCredentials> {
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new AuthError(
      'configuration',
      'Google sign-in is not configured in this build.',
      { provider: GOOGLE_PROVIDER },
    );
  }

  const { raw, digest } = await createNonce();

  try {
    // Re-configured per attempt so each request carries a fresh nonce.
    // `iosClientId` is ignored on Android and readies the future iOS flow.
    GoogleOneTapSignIn.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      iosClientId: GOOGLE_IOS_CLIENT_ID || null,
      nonce: digest,
    });

    await GoogleOneTapSignIn.checkPlayServices();

    const response = await GoogleOneTapSignIn.presentExplicitSignIn();

    if (isSuccessResponse(response)) {
      const idToken = response.data?.idToken ?? '';
      if (!idToken) {
        throw new AuthError(
          'no-credentials',
          'Google did not return a sign-in credential. Try again.',
          { provider: GOOGLE_PROVIDER },
        );
      }
      return { provider: GOOGLE_PROVIDER, idToken, nonce: raw };
    }

    // `noSavedCredentialFound` means the credential request completed without
    // an account. Surface it instead of treating it like a user cancellation:
    // silently returning leaves the login button looking like a no-op.
    if (isNoSavedCredentialFoundResponse(response)) {
      throw new AuthError(
        'no-credentials',
        'Google returned no account for this app. Check that the Android OAuth client matches this build (package name and signing certificate SHA-1).',
        { provider: GOOGLE_PROVIDER },
      );
    }

    // `cancelled` means the picker produced nothing usable. Credential Manager
    // also reports the same response when the OAuth client (package/SHA-1) is
    // misconfigured, which is logged by the native module as
    // `GoogleSignInController`; keep the UI silent for a real dismissal.
    throw new AuthError('cancelled', 'Google sign-in was cancelled.', {
      provider: GOOGLE_PROVIDER,
    });
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw normalizeGoogleError(error);
  }

  function normalizeGoogleError(error: unknown): AuthError {
    if (isErrorWithCode(error)) {
      switch (error.code) {
        case statusCodes.SIGN_IN_CANCELLED:
          return new AuthError('cancelled', 'Google sign-in was cancelled.', {
            provider: GOOGLE_PROVIDER,
            cause: error,
          });
        case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
          return new AuthError(
            'play-services',
            'Google Play Services is unavailable or outdated. Update it and try again.',
            { provider: GOOGLE_PROVIDER, cause: error },
          );
        case statusCodes.IN_PROGRESS:
          return new AuthError(
            'provider',
            'Google sign-in is already running. Wait a moment and try again.',
            { provider: GOOGLE_PROVIDER, cause: error },
          );
        case statusCodes.DEVELOPER_ERROR:
          return new AuthError(
            'configuration',
            'Google sign-in is misconfigured for this app. Check the OAuth client setup.',
            { provider: GOOGLE_PROVIDER, cause: error },
          );
        case statusCodes.ONE_TAP_START_FAILED:
          return new AuthError(
            'provider',
            'Google sign-in could not start. Try again.',
            { provider: GOOGLE_PROVIDER, cause: error },
          );
        default:
          break;
      }
    }
    return new AuthError(
      'provider',
      'Google sign-in failed. Try again.',
      { provider: GOOGLE_PROVIDER, cause: error },
    );
  }
}
