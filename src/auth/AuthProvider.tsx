import type { Session, User } from '@supabase/supabase-js';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { clearCameraCredentials } from '../pairing/device';
import { forgetCameraRegistration } from '../pairing/forget';
import { useSettings } from '../settings';
import {
  signInWithProvider,
  signOutFromAllProviders,
} from './auth.service';
import { supabase, SUPABASE_CONFIGURED } from './supabase';

/**
 * Supabase authentication with persisted, auto-refreshed sessions. Native
 * provider sign-in (Google) is delegated to `auth.service.ts`; this component
 * owns session state only. Email/password auth was removed — Google is the
 * only sign-in method.
 */

interface AuthContextValue {
  ready: boolean;
  configured: boolean;
  session: Session | null;
  user: User | null;
  signInWithGoogle: () => Promise<void>;
  signOut: (scope?: 'local' | 'global') => Promise<void>;
  deleteAccount: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { settings, update } = useSettings();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!SUPABASE_CONFIGURED);
  const refreshInFlight = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) setSession(data.session);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (mounted) setSession(nextSession);
      },
    );

    const appState = AppState.addEventListener('change', (state) => {
      if (!supabase) return;
      if (state === 'active') {
        supabase.auth.startAutoRefresh();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
      appState.remove();
    };
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!supabase) return null;
    if (refreshInFlight.current) return refreshInFlight.current;

    const task = (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const current = data.session;
        if (!current) return null;
        const expiresAt = (current.expires_at ?? 0) * 1000;
        if (expiresAt && expiresAt - Date.now() < 60_000) {
          const { data: refreshed } = await supabase.auth.refreshSession();
          return refreshed.session?.access_token ?? current.access_token;
        }
        return current.access_token;
      } catch {
        return null;
      } finally {
        refreshInFlight.current = null;
      }
    })();

    refreshInFlight.current = task;
    return task;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    // Native Google Sign-In + Supabase ID token exchange. Apply the returned
    // session immediately: navigation happens right after this resolves, and
    // the viewer guard must never see a signed-in user as signed out.
    const nextSession = await signInWithProvider('google');
    if (nextSession) setSession(nextSession);
  }, []);

  const signOut = useCallback(async (scope: 'local' | 'global' = 'global') => {
    // Sign-out is the security boundary for this phone's camera identity:
    // remove the camera from the account and stop it before the session is
    // gone. Local credentials are cleared even if the server is unreachable,
    // so the device token can never outlive the sign-out.
    await forgetCameraRegistration({
      signalingUrl: settings.signalingUrl,
      getAccessToken,
      knownDeviceId: settings.cameraDeviceId,
    }).catch(() => undefined);
    update({ mode: '', cameraId: '', cameraDeviceId: '' });
    await signOutFromAllProviders(scope);
  }, [getAccessToken, settings.signalingUrl, update]);

  const deleteAccount = useCallback(async () => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const token = await getAccessToken();
    if (!token) throw new Error('You must be signed in.');

    const base = settings.signalingUrl.trim().replace(/\/+$/, '');
    if (!base) throw new Error('The signaling server URL is not configured.');

    const response = await fetch(`${base}/account`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Could not delete the account (HTTP ${response.status}).`);
    }
    // The account deletion cascades device rows; drop the local token too so
    // this phone cannot keep presenting removed camera credentials.
    await clearCameraCredentials();
    await signOutFromAllProviders();
  }, [getAccessToken, settings.signalingUrl]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      configured: SUPABASE_CONFIGURED,
      session,
      user: session?.user ?? null,
      signInWithGoogle,
      signOut,
      deleteAccount,
      getAccessToken,
    }),
    [
      ready,
      session,
      signInWithGoogle,
      signOut,
      deleteAccount,
      getAccessToken,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
