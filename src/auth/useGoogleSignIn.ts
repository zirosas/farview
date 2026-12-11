import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { useSettings } from '../settings';
import { useAuth } from './AuthProvider';
import { isAuthCancellation } from './auth.types';
import { postSignInDestination } from './landing';
import { authErrorMessage } from './messages';

/**
 * Runs native Google sign-in and routes to the requested destination.
 *
 * Google is the only sign-in method, so screens that need a session can call
 * this directly instead of detouring through the `/auth/sign-in` screen. That
 * route stays available for deep links that must return to a specific `next`
 * path after signing in.
 *
 * Navigation waits for the auth context to publish the new session. Navigating
 * straight after `signInWithGoogle()` races React's state update: the viewer
 * guard can still see the old `session === null` and bounce back to the sign-in
 * screen.
 */
export function useGoogleSignIn(next?: string | null) {
  const router = useRouter();
  const { session, signInWithGoogle } = useAuth();
  const { settings } = useSettings();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [destination, setDestination] = useState<string | null>(null);

  const signIn = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      setDestination(postSignInDestination(settings.mode, next));
    } catch (caught) {
      // Closing the account picker is a normal outcome, not an error.
      if (!isAuthCancellation(caught)) setError(authErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }, [next, settings.mode, signInWithGoogle]);

  useEffect(() => {
    if (!session || !destination) return;
    setDestination(null);
    router.replace(destination as never);
  }, [destination, router, session]);

  return { signIn, busy, error };
}
