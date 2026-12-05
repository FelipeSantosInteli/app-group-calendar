import { HttpError, getBearerToken } from './http.js';
import { createUserClient } from './supabase.js';

/**
 * Exige um usuário autenticado. Retorna o usuário e um cliente Supabase
 * que executa as consultas com o JWT dele (RLS aplicado).
 */
export async function requireUser(req) {
  const token = getBearerToken(req);
  if (!token) throw new HttpError(401, 'Faça login para continuar.');

  const supabase = createUserClient(token);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Sessão expirada. Entre novamente.');

  return { user: data.user, supabase, token };
}

/** Formato de sessão devolvido ao navegador. */
export function toSessionPayload(session, profileName) {
  const user = session.user;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    user: {
      id: user.id,
      email: user.email,
      name: profileName || user.user_metadata?.name || user.email,
    },
  };
}
