import type { Session } from '@supabase/supabase-js';

import type { AuthProvider } from './auth.types';
import { AuthError } from './auth.types';
import { supabase } from './supabase';
import {
  clearGoogleSession,
  requestGoogleCredentials,
} from './providers/google';

/**
 * Authentication service.
 *
 * The single seam between native provider SDKs (`providers/`) and Supabase
 * Auth. UI components call these methods through the auth context; they never
 * touch the native Google SDK or Supabase directly.
 *
 * Responsibilities:
 *  - run native provider flows and collect ID tokens,
 *  - exchange them with `supabase.auth.signInWithIdToken()`,
 *  - clear provider and Supabase state on logout,
 *  - normalize every failure into an `AuthError`.
 *
 * Session persistence, refresh and restoration stay with the existing
 * Supabase client (`supabase.ts`) and `AuthProvider`.
 */

const SUPABASE_CONFIG_MESSAGE =
  'This build is missing its Supabase configuration.';

export async function signInWithProvider(
  provider: AuthProvider,
): Promise<Session | null> {
  if (!supabase) {
    throw new AuthError('configuration', SUPABASE_CONFIG_MESSAGE);
  }

  const credentials = await requestProviderCredentials(provider);

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: credentials.provider,
    token: credentials.idToken,
    nonce: credentials.nonce,
  });
  if (error) {
    throw new AuthError(
      'supabase',
      'Could not sign you in with your Google account. Try again.',
      { provider: credentials.provider, cause: error },
    );
  }
  return data?.session ?? null;
}

async function requestProviderCredentials(
  provider: AuthProvider,
): Promise<{ provider: AuthProvider; idToken: string; nonce: string }> {
  switch (provider) {
    case 'google':
      return requestGoogleCredentials();
    case 'apple':
      throw new AuthError(
        'configuration',
        'This provider is not available yet.',
        { provider },
      );
  }
}

/**
 * Sign out of both authentication providers (optionally just this phone):
 *  - Supabase session (persists in the OS keychain via the storage adapter),
 *  - native Google credential state, so the next sign-in always shows the
 *    account chooser (account switching).
 */
export async function signOutFromAllProviders(scope: 'local' | 'global' = 'global'): Promise<void> {
  await clearGoogleSession();
  if (supabase) {
    await supabase.auth.signOut({ scope }).catch(() => undefined);
  }
}
