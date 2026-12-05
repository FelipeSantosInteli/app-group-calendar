import { createClient } from '@supabase/supabase-js';
import { HttpError } from './http.js';

export function getSupabaseEnv() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new HttpError(
      500,
      'Servidor sem configuração do Supabase. Defina SUPABASE_URL e SUPABASE_ANON_KEY.',
    );
  }
  return { url, anonKey };
}

const AUTH_OPTIONS = {
  persistSession: false,
  autoRefreshToken: false,
  detectSessionInUrl: false,
};

/** Cliente anônimo: usado só para cadastro, login e refresh de sessão. */
export function createAnonClient() {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, { auth: AUTH_OPTIONS });
}

/**
 * Cliente que age em nome do usuário: todas as consultas passam pelo RLS
 * com o JWT dele. O backend nunca usa a service role.
 */
export function createUserClient(accessToken) {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, {
    auth: AUTH_OPTIONS,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
