import { HttpError, getQuery, readJson, route, send } from '../_lib/http.js';
import { createAnonClient, createUserClient } from '../_lib/supabase.js';
import { requireUser, toSessionPayload } from '../_lib/auth.js';
import { validateCredentials } from '../_lib/validation.js';

// US-01: cadastro, login, logout, renovação de sessão e usuário atual.
//   POST /api/auth/signup   { name, email, password }
//   POST /api/auth/login    { email, password }
//   POST /api/auth/refresh  { refresh_token }
//   POST /api/auth/logout
//   GET  /api/auth/me

const WEAK_PASSWORD_REASONS = {
  length: 'ter mais caracteres',
  characters: 'misturar letras maiúsculas, minúsculas, números e símbolos',
  pwned: 'não ser uma senha conhecida em vazamentos',
};

function authErrorToHttp(error) {
  const msg = (error?.message || '').toLowerCase();
  const code = error?.code || '';
  // Aparece nos logs da Vercel (Deployments → Logs) para diagnóstico.
  console.error('[auth] erro do Supabase:', { code, status: error?.status, message: error?.message });

  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return new HttpError(401, 'E-mail ou senha incorretos.');
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return new HttpError(403, 'Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.');
  }
  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) {
    return new HttpError(409, 'Já existe uma conta com este e-mail.', { fields: { email: 'E-mail já cadastrado.' } });
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    const reasons = (error?.weak_password?.reasons || error?.reasons || [])
      .map((r) => WEAK_PASSWORD_REASONS[r])
      .filter(Boolean);
    const detail = reasons.length ? `A senha precisa ${reasons.join(' e ')}.` : 'Escolha uma senha mais forte.';
    return new HttpError(400, `Senha fraca. ${detail}`, { fields: { password: detail } });
  }
  if (code === 'email_address_invalid' || msg.includes('is invalid')) {
    return new HttpError(400, 'Este e-mail não é aceito. Use um endereço de e-mail real.', {
      fields: { email: 'E-mail não aceito.' },
    });
  }
  if (code === 'email_address_not_authorized' || msg.includes('not authorized')) {
    // SMTP padrão do Supabase só envia e-mails para membros do time do projeto.
    return new HttpError(
      400,
      'O servidor de e-mail do Supabase não pode enviar a confirmação para este endereço. ' +
        'Desative "Confirm email" no Supabase ou configure um SMTP próprio.',
    );
  }
  if (code === 'signup_disabled' || code === 'email_provider_disabled' || msg.includes('signups not allowed')) {
    return new HttpError(403, 'Cadastro com e-mail está desativado no Supabase (Authentication → Sign In / Providers).');
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || msg.includes('rate limit')) {
    return new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
  }
  if (msg.includes('refresh token')) return new HttpError(401, 'Sessão expirada. Entre novamente.');
  return new HttpError(
    error?.status >= 400 && error?.status < 500 ? error.status : 400,
    `Não foi possível concluir: ${error?.message || 'erro desconhecido'}${code ? ` (${code})` : ''}.`,
  );
}

async function signup(req, res) {
  const body = await readJson(req);
  const { valid, errors, value } = validateCredentials(body, true);
  if (!valid) throw new HttpError(400, 'Verifique os campos destacados.', { fields: errors });

  const origin = req.headers.origin || `https://${req.headers.host}`;
  const supabase = createAnonClient();
  const { data, error } = await supabase.auth.signUp({
    email: value.email,
    password: value.password,
    options: { data: { name: value.name }, emailRedirectTo: `${origin}/login` },
  });
  if (error) throw authErrorToHttp(error);

  // Com "Confirm email" ativo no Supabase não há sessão até o e-mail ser confirmado.
  if (!data.session) {
    return send(res, 201, {
      needsConfirmation: true,
      message: 'Conta criada! Enviamos um link de confirmação para o seu e-mail.',
    });
  }
  send(res, 201, toSessionPayload(data.session, value.name));
}

async function login(req, res) {
  const body = await readJson(req);
  const { valid, errors, value } = validateCredentials(body, false);
  if (!valid) throw new HttpError(400, 'Verifique os campos destacados.', { fields: errors });

  const supabase = createAnonClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: value.email,
    password: value.password,
  });
  if (error) throw authErrorToHttp(error);

  const profileName = await fetchProfileName(data.session.access_token, data.user.id);
  send(res, 200, toSessionPayload(data.session, profileName));
}

async function refresh(req, res) {
  const { refresh_token: refreshToken } = await readJson(req);
  if (!refreshToken || typeof refreshToken !== 'string') {
    throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  }
  const supabase = createAnonClient();
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  send(res, 200, toSessionPayload(data.session));
}

async function logout(req, res) {
  try {
    const { supabase, token } = await requireUser(req);
    await supabase.auth.admin.signOut(token, 'local');
  } catch {
    // Logout é idempotente: mesmo com sessão inválida o navegador limpa os tokens.
  }
  send(res, 200, { ok: true });
}

async function me(req, res) {
  const { user, supabase } = await requireUser(req);
  const { data: profile } = await supabase
    .from('profiles')
    .select('name')
    .eq('id', user.id)
    .maybeSingle();
  send(res, 200, {
    id: user.id,
    email: user.email,
    name: profile?.name || user.user_metadata?.name || user.email,
  });
}

async function fetchProfileName(accessToken, userId) {
  const { data } = await createUserClient(accessToken)
    .from('profiles')
    .select('name')
    .eq('id', userId)
    .maybeSingle();
  return data?.name;
}

const POST_ACTIONS = { signup, login, refresh, logout };

export default route({
  POST: async (req, res) => {
    const action = POST_ACTIONS[getQuery(req).action];
    if (!action) throw new HttpError(404, 'Rota não encontrada.');
    await action(req, res);
  },
  GET: async (req, res) => {
    if (getQuery(req).action !== 'me') throw new HttpError(404, 'Rota não encontrada.');
    await me(req, res);
  },
});
