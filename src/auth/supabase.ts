import * as SecureStore from 'expo-secure-store';
import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

import { SUPABASE_ANON_KEY, SUPABASE_CONFIGURED, SUPABASE_URL } from '../config';

/**
 * Supabase client. Session tokens live in the OS keychain via SecureStore,
 * never in AsyncStorage. SecureStore values are capped (about 2 KB), so the
 * adapter chunks larger values transparently.
 */

const CHUNK_SIZE = 1800;

async function removeKey(key: string): Promise<void> {
  const count = Number((await SecureStore.getItemAsync(`${key}.n`)) ?? '0');
  if (count > 0) {
    for (let i = 0; i < count; i += 1) {
      await SecureStore.deleteItemAsync(`${key}.${i}`);
    }
    await SecureStore.deleteItemAsync(`${key}.n`);
  }
  await SecureStore.deleteItemAsync(key);
}

export const secureStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    try {
      const count = Number((await SecureStore.getItemAsync(`${key}.n`)) ?? '0');
      if (!Number.isFinite(count) || count <= 0) {
        return await SecureStore.getItemAsync(key);
      }
      let value = '';
      for (let i = 0; i < count; i += 1) {
        const part = await SecureStore.getItemAsync(`${key}.${i}`);
        if (part === null) return null;
        value += part;
      }
      return value;
    } catch {
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    try {
      await removeKey(key);
      if (value.length <= CHUNK_SIZE) {
        await SecureStore.setItemAsync(key, value);
        return;
      }
      const chunks: string[] = [];
      for (let offset = 0; offset < value.length; offset += CHUNK_SIZE) {
        chunks.push(value.slice(offset, offset + CHUNK_SIZE));
      }
      for (let i = 0; i < chunks.length; i += 1) {
        await SecureStore.setItemAsync(`${key}.${i}`, chunks[i]!);
      }
      await SecureStore.setItemAsync(`${key}.n`, String(chunks.length));
    } catch {
      // Storage failure: the session still works for this app run.
    }
  },

  async removeItem(key: string): Promise<void> {
    try {
      await removeKey(key);
    } catch {
      // Ignore.
    }
  },
};

export const supabase = SUPABASE_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: secureStorageAdapter,
        storageKey: 'farview.auth.v1',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    })
  : null;

export { SUPABASE_CONFIGURED };
