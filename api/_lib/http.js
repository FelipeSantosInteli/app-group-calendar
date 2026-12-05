// Utilitários HTTP independentes de framework: funcionam nas Vercel Functions
// (Node) e no servidor local scripts/dev-server.js.

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body === undefined ? '' : JSON.stringify(body));
}

const MAX_BODY = 100 * 1024;

export async function readJson(req) {
  // Na Vercel, req.body é um getter que já faz o parse do JSON (e lança
  // erro se o JSON for inválido).
  let preParsed;
  try {
    preParsed = req.body;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
  if (preParsed !== undefined && preParsed !== null) {
    if (typeof preParsed === 'object' && !Buffer.isBuffer(preParsed)) return preParsed;
    return parseJson(Buffer.isBuffer(preParsed) ? preParsed.toString('utf8') : String(preParsed));
  }

  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Requisição muito grande.');
    chunks.push(chunk);
  }
  return parseJson(Buffer.concat(chunks).toString('utf8'));
}

function parseJson(text) {
  if (!text) return {};
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : {};
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

/** Parâmetros de query + parâmetros de rota ([id]). */
export function getQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const url = new URL(req.url, 'http://localhost');
  return Object.fromEntries(url.searchParams);
}

export function getBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

/**
 * Converte erros do Supabase/PostgREST/Postgres em HttpError com mensagens
 * em português.
 */
export function toHttpError(error, notFoundMessage = 'Não encontrado.') {
  if (!error) return new HttpError(500, 'Erro desconhecido.');
  if (error instanceof HttpError) return error;

  const code = error.code || '';
  const msg = error.message || '';

  if (code === 'PGRST116') return new HttpError(404, notFoundMessage);
  if (code === 'PGRST301' || code === 'PGRST303' || /jwt/i.test(msg)) {
    return new HttpError(401, 'Sessão expirada. Entre novamente.');
  }
  if (code === 'P0002' || msg.includes('INVALID_INVITE')) {
    return new HttpError(404, 'Código de convite inválido.');
  }
  if (code === '42501' || msg.includes('NOT_MEMBER') || /row-level security/i.test(msg)) {
    return new HttpError(403, 'Você não tem permissão para acessar este grupo.');
  }
  if (code === '28000' || msg.includes('NOT_AUTHENTICATED')) {
    return new HttpError(401, 'Faça login para continuar.');
  }
  if (msg.includes('INVALID_GROUP_NAME')) return new HttpError(400, 'Informe o nome do grupo.');
  if (code === '22P02') return new HttpError(404, notFoundMessage);
  if (code === '23514' || code === '22007' || code === '22008' || code === '23502') {
    return new HttpError(400, 'Dados inválidos.');
  }

  console.error('[api] erro inesperado:', error);
  return new HttpError(500, 'Erro interno. Tente novamente.');
}

/**
 * Cria um handler com despacho por método HTTP e tratamento de erros.
 *   export default route({ GET: async (req, res) => {...}, POST: ... })
 */
export function route(methods) {
  return async function handler(req, res) {
    const fn = methods[req.method];
    if (!fn) {
      res.setHeader('Allow', Object.keys(methods).join(', '));
      return send(res, 405, { error: 'Método não permitido.' });
    }
    try {
      await fn(req, res);
    } catch (err) {
      const httpErr = toHttpError(err);
      send(res, httpErr.status, { error: httpErr.message, ...httpErr.extra });
    }
  };
}
