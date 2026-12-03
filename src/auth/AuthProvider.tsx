import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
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

import { useSettings } from '../settings';
import { supabase, SUPABASE_CONFIGURED } from './supabase';

/**
 * Supabase email/password and Google authentication with persisted,
 * auto-refreshed sessions and deep-link handling.
 */

interface AuthContextValue {
  ready: boolean;
  configured: boolean;
  session: Session | null;
  user: User | null;
  signUp: (
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<{ needsVerification: boolean }>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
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

  const signUp = useCallback(
    async (email: string, password: string, displayName?: string) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: Linking.createURL('auth/callback'),
          data: displayName ? { full_name: displayName } : undefined,
        },
      });
      if (error) throw error;
      return { needsVerification: !data.session };
    },
    [],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: Linking.createURL('auth/callback'),
        skipBrowserRedirect: true,
      },
    });
    if (error) throw error;
    if (!data.url) throw new Error('Could not start Google sign-in.');
    await Linking.openURL(data.url);
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut().catch(() => undefined);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: Linking.createURL('auth/recovery-callback'),
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  }, []);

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
    await supabase.auth.signOut().catch(() => undefined);
  }, [getAccessToken, settings.signalingUrl]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      configured: SUPABASE_CONFIGURED,
      session,
      user: session?.user ?? null,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
      resetPassword,
      updatePassword,
      deleteAccount,
      getAccessToken,
    }),
    [
      ready,
      session,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
      resetPassword,
      updatePassword,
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

/**
 * Handles the return leg of Supabase email links and Google OAuth:
 *   farview://auth/callback?code=...        (signup + OAuth, PKCE)
 *   farview://auth/callback#access_token=.. (implicit fallback)
 */
export function AuthLinkHandler() {
  const router = useRouter();

  useEffect(() => {
    const client = supabase;
    if (!client) return;

    const handle = async (url: string | null) => {
      if (!url || !url.includes('auth/')) return;
      try {
        const parsed = Linking.parse(url);
        const query = parsed.queryParams ?? {};
        const oauthError =
          typeof query.error_description === 'string'
            ? query.error_description
            : typeof query.error === 'string'
              ? query.error
              : null;
        if (oauthError) {
          router.replace({
            pathname: '/auth/sign-in',
            params: { oauthError },
          } as never);
          return;
        }
        const code = typeof query.code === 'string' ? query.code : null;

        if (code) {
          const { error } = await client.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else {
          const fragment = url.includes('#') ? url.split('#')[1] ?? '' : '';
          const params = new URLSearchParams(fragment);
          const accessToken = params.get('access_token');
          const refreshToken = params.get('refresh_token');
          if (accessToken && refreshToken) {
            const { error } = await client.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (error) throw error;
          }
        }

        const isRecovery =
          url.includes('recovery') ||
          parsed.path?.includes('recovery') ||
          (typeof query.type === 'string' && query.type === 'recovery');
        router.replace(
          isRecovery
            ? ('/auth/update-password' as never)
            : ('/auth/callback' as never),
        );
      } catch {
        router.replace('/auth/sign-in' as never);
      }
    };

    void Linking.getInitialURL().then(handle);
    const subscription = Linking.addEventListener('url', (event) =>
      void handle(event.url),
    );
    return () => subscription.remove();
  }, [router]);

  return null;
}
