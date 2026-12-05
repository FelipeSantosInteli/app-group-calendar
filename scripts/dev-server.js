// Servidor de desenvolvimento local que imita a Vercel:
//  - arquivos estáticos de /public (com cleanUrls: /login → login.html)
//  - funções de /api, incluindo rotas dinâmicas como api/events/[id].js
//
// Uso: npm run dev   (lê o .env automaticamente)

import { createServer } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC_DIR = join(ROOT, 'public');
const API_DIR = join(ROOT, 'api');
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// ---------- Rotas da API ----------

async function listFunctions(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFunctions(full)));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function toRoute(file) {
  const segments = relative(API_DIR, file).replace(/\.js$/, '').split(sep);
  if (segments.at(-1) === 'index') segments.pop();
  const parts = segments.map((s) => {
    const m = /^\[(\w+)\]$/.exec(s);
    return m ? { param: m[1] } : { literal: s };
  });
  return { file, parts, dynamicCount: parts.filter((p) => p.param).length };
}

const routes = (await listFunctions(API_DIR))
  .map(toRoute)
  // Rotas estáticas têm prioridade sobre dinâmicas (ex.: /groups/join antes de /groups/[id]).
  .sort((a, b) => a.dynamicCount - b.dynamicCount || b.parts.length - a.parts.length);

function matchRoute(pathname) {
  const segments = pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  for (const r of routes) {
    if (r.parts.length !== segments.length) continue;
    const params = {};
    const ok = r.parts.every((p, i) => {
      if (p.literal) return p.literal === segments[i];
      params[p.param] = segments[i];
      return true;
    });
    if (ok) return { route: r, params };
  }
  return null;
}

const moduleCache = new Map();
async function loadHandler(file) {
  if (!moduleCache.has(file)) moduleCache.set(file, import(pathToFileURL(file).href));
  return (await moduleCache.get(file)).default;
}

async function handleApi(req, res, url) {
  const match = matchRoute(url.pathname);
  if (!match) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Rota não encontrada.' }));
  }
  req.query = { ...Object.fromEntries(url.searchParams), ...match.params };
  const handler = await loadHandler(match.route.file);
  await handler(req, res);
}

// ---------- Arquivos estáticos ----------

async function tryFile(path) {
  try {
    const s = await stat(path);
    return s.isFile() ? path : null;
  } catch {
    return null;
  }
}

async function handleStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const base = resolve(PUBLIC_DIR, '.' + pathname);
  if (!base.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  const file = (await tryFile(base)) || (extname(base) ? null : await tryFile(base + '.html'));
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Não encontrado');
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(await readFile(file));
}

// ---------- Servidor ----------

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const started = Date.now();
  try {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else await handleStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Erro interno.' }));
  } finally {
    if (url.pathname.startsWith('/api')) {
      console.log(`${req.method} ${url.pathname} → ${res.statusCode} (${Date.now() - started}ms)`);
    }
  }
});

server.listen(PORT, () => {
  console.log(`\n  Calendário de Grupo rodando em http://localhost:${PORT}\n`);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
    console.warn('  ⚠  SUPABASE_URL / SUPABASE_ANON_KEY não definidos. Copie .env.example para .env.\n');
  }
});
