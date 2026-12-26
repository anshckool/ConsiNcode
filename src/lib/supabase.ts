import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

declare global {
  interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL?: string;
    readonly VITE_SUPABASE_ANON_KEY?: string;
    readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

function getRuntimeProcessEnv(key: string): string | undefined {
  const maybeProcess = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return maybeProcess?.env?.[key];
}

// Direct dot-notation access is required for Vite compile-time static replacement.
const hasImportMetaEnv =
  typeof import.meta !== 'undefined' && typeof import.meta.env !== 'undefined';

const rawSupabaseUrl =
  (hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_URL : undefined) ??
  getRuntimeProcessEnv('VITE_SUPABASE_URL') ??
  getRuntimeProcessEnv('NEXT_PUBLIC_SUPABASE_URL');

const rawSupabaseAnonKey =
  (hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ??
  (hasImportMetaEnv ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY : undefined) ??
  getRuntimeProcessEnv('VITE_SUPABASE_ANON_KEY') ??
  getRuntimeProcessEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  getRuntimeProcessEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY') ??
  getRuntimeProcessEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');

const supabaseUrl = rawSupabaseUrl?.trim() ?? '';
const supabaseAnonKey = rawSupabaseAnonKey?.trim() ?? '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const SUPABASE_CONFIG_ERROR = isSupabaseConfigured
  ? null
  : 'Missing Supabase public environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY).';

/**
 * Shared browser Supabase client initialized with persistent sessions,
 * automatic JWT refresh, and OAuth redirect URL session detection.
 */
export const supabase: SupabaseClient<Database> = createClient<Database>(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);
