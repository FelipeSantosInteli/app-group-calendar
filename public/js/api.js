// Cliente HTTP do app: guarda a sessão, envia o token, renova quando expira
// e redireciona para o login quando não há sessão válida (US-01).

const SESSION_KEY = 'gc.session';
const LOGIN_PATH = '/login';
const REFRESH_MARGIN_S = 60;

export class ApiError extends Error {
  constructor(status, message, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

// ---------- Sessão ----------

const tokenListeners = new Set();

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
  } catch {
    return null;
  }
}

export function setSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  tokenListeners.forEach((fn) => fn(session.access_token));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

/** Notifica quando o access token muda (usado pelo Realtime). */
export function onTokenChange(fn) {
  tokenListeners.add(fn);
  return () => tokenListeners.delete(fn);
}

export function redirectToLogin() {
  clearSession();
  if (location.pathname !== LOGIN_PATH) location.replace(LOGIN_PATH);
}

/** Garante que existe sessão; caso contrário, vai para a tela de login. */
export function requireSession() {
  const session = getSession();
  if (!session?.access_token) {
    redirectToLogin();
    return null;
  }
  return session;
}

let refreshing = null;

async function refreshSession() {
  const current = getSession();
  if (!current?.refresh_token) throw new ApiError(401, 'Sessão expirada.');
  // Evita várias renovações simultâneas.
  refreshing ??= rawRequest('/api/auth/refresh', {
    method: 'POST',
    body: { refresh_token: current.refresh_token },
  })
    .then((session) => {
      setSession({ ...session, user: { ...current.user, ...session.user, name: current.user?.name } });
      return session;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Retorna um access token válido, renovando se estiver perto de expirar. */
export async function getAccessToken() {
  let session = getSession();
  if (!session) return null;
  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - now < REFRESH_MARGIN_S) {
    try {
      await refreshSession();
      session = getSession();
    } catch {
      redirectToLogin();
      return null;
    }
  }
  return session.access_token;
}

// ---------- Requisições ----------

async function rawRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Sem conexão com o servidor. Verifique sua internet.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Erro inesperado.', data.fields || {});
  return data;
}

/**
 * Chamada autenticada à API. Em caso de 401 tenta renovar a sessão uma vez;
 * se não der, volta para o login.
 */
export async function api(path, options = {}) {
  const token = await getAccessToken();
  if (!token) {
    redirectToLogin();
    throw new ApiError(401, 'Faça login para continuar.');
  }
  try {
    return await rawRequest(path, { ...options, token });
  } catch (err) {
    if (err.status !== 401) throw err;
    try {
      const session = await refreshSession();
      return await rawRequest(path, { ...options, token: session.access_token });
    } catch (retryErr) {
      if (retryErr.status === 401 || retryErr.status === undefined) redirectToLogin();
      throw retryErr;
    }
  }
}

/** Chamada sem autenticação (login, cadastro, config). */
export const publicApi = (path, options) => rawRequest(path, options);

// ---------- Atalhos por recurso ----------

const qs = (params) => new URLSearchParams(params).toString();

export const Auth = {
  login: (email, password) => publicApi('/api/auth/login', { method: 'POST', body: { email, password } }),
  signup: (name, email, password) =>
    publicApi('/api/auth/signup', { method: 'POST', body: { name, email, password } }),
  me: () => api('/api/auth/me'),
  async logout() {
    const token = getSession()?.access_token;
    try {
      await rawRequest('/api/auth/logout', { method: 'POST', token });
    } finally {
      redirectToLogin();
    }
  },
};

export const Groups = {
  list: () => api('/api/groups').then((r) => r.groups),
  create: (name) => api('/api/groups', { method: 'POST', body: { name } }).then((r) => r.group),
  join: (code) => api('/api/groups/join', { method: 'POST', body: { code } }).then((r) => r.group),
  members: (id) => api(`/api/groups/${id}/members`).then((r) => r.members),
  invite: (id) => api(`/api/groups/${id}/invite`).then((r) => r.code),
  regenerateInvite: (id) => api(`/api/groups/${id}/invite`, { method: 'POST' }).then((r) => r.code),
};

export const Events = {
  range: (groupId, from, to) => api(`/api/events?${qs({ group_id: groupId, from, to })}`).then((r) => r.events),
  upcoming: (groupId, from) =>
    api(`/api/events?${qs({ group_id: groupId, from, upcoming: 1 })}`).then((r) => r.events),
  get: (id) => api(`/api/events/${id}`).then((r) => r.event),
  create: (data) => api('/api/events', { method: 'POST', body: data }).then((r) => r.event),
  update: (id, data) => api(`/api/events/${id}`, { method: 'PATCH', body: data }).then((r) => r.event),
  remove: (id) => api(`/api/events/${id}`, { method: 'DELETE' }).then((r) => r.event),
  restore: (id) => api(`/api/events/${id}/restore`, { method: 'POST' }).then((r) => r.event),
};

let configPromise = null;
export const getConfig = () => (configPromise ??= publicApi('/api/config'));
