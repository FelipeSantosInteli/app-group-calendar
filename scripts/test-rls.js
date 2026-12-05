// Teste de isolamento entre grupos (US-14).
//
// Cria dois usuários temporários (A e B), cada um no seu grupo, e verifica que
// B NÃO consegue ler, criar, editar, apagar nem restaurar eventos do grupo de A:
//   1) direto no banco (supabase-js com o JWT de B → RLS do Postgres)
//   2) pelas rotas da API (/api/...), se o servidor estiver rodando em APP_URL
// Ao final, remove os usuários e grupos criados.
//
// Requer no .env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Uso: npm run test:rls   (opcional: APP_URL=http://localhost:3000)

import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const APP_URL = process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Defina SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY no .env.');
  process.exit(1);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opts);

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? '  ✔' : '  ✘'} ${name}${!ok && detail ? `  →  ${detail}` : ''}`);
}

const stamp = Date.now();
const password = `Teste-${stamp}!`;
const created = { users: [], groups: [] };

async function makeUser(label) {
  const email = `rls-test-${stamp}-${label}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `Teste ${label.toUpperCase()}` },
  });
  if (error) throw error;
  created.users.push(data.user.id);

  const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
  const { data: s, error: e2 } = await anon.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  const token = s.session.access_token;
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    ...opts,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  return { id: data.user.id, token, db };
}

async function apiCall(token, method, path, body) {
  const res = await fetch(`${APP_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function serverIsUp() {
  try {
    const res = await fetch(`${APP_URL}/api/config`);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  console.log('\nPreparando usuários e grupos de teste…');
  const A = await makeUser('a');
  const B = await makeUser('b');

  const { data: gA, error: eA } = await A.db.rpc('create_group', { p_name: `RLS A ${stamp}` });
  if (eA) throw eA;
  const { data: gB, error: eB } = await B.db.rpc('create_group', { p_name: `RLS B ${stamp}` });
  if (eB) throw eB;
  created.groups.push(gA.id, gB.id);

  const { data: evA, error: eEv } = await A.db
    .from('events')
    .insert({ group_id: gA.id, title: 'Evento secreto do A', event_date: '2026-12-24', start_time: '20:00' })
    .select()
    .single();
  if (eEv) throw eEv;

  console.log('\n1) Banco de dados (RLS com o JWT do usuário B)');

  const own = await A.db.from('events').select('id').eq('id', evA.id);
  check('A (membro) lê o próprio evento', own.data?.length === 1, JSON.stringify(own.error));

  const read1 = await B.db.from('events').select('*').eq('id', evA.id);
  check('B não lê o evento de A por id', !read1.error && read1.data.length === 0, JSON.stringify(read1));

  const read2 = await B.db.from('events').select('*').eq('group_id', gA.id);
  check('B não lista os eventos do grupo A', !read2.error && read2.data.length === 0, JSON.stringify(read2));

  const upd = await B.db.from('events').update({ title: 'hackeado' }).eq('id', evA.id).select();
  check('B não edita o evento de A', !upd.error && upd.data.length === 0, JSON.stringify(upd));

  const del = await B.db.from('events').update({ deleted_at: new Date().toISOString() }).eq('id', evA.id).select();
  check('B não apaga (lógico) o evento de A', !del.error && del.data.length === 0, JSON.stringify(del));

  const hardDel = await B.db.from('events').delete().eq('id', evA.id).select();
  check('B não apaga (físico) o evento de A', Boolean(hardDel.error) || hardDel.data.length === 0, JSON.stringify(hardDel));

  const ownHardDel = await A.db.from('events').delete().eq('id', evA.id);
  check('Nem o próprio membro faz DELETE físico (só exclusão lógica)', Boolean(ownHardDel.error), 'delete foi aceito');

  const chown = await A.db.from('events').update({ group_id: gB.id }).eq('id', evA.id);
  check('Não é possível mover o evento para outro grupo (coluna bloqueada)', Boolean(chown.error), 'update de group_id aceito');

  const anonDb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);
  const anonRead = await anonDb.from('events').select('id').eq('id', evA.id);
  check('Usuário não logado não lê eventos', Boolean(anonRead.error) || anonRead.data.length === 0, JSON.stringify(anonRead));

  const ins = await B.db
    .from('events')
    .insert({ group_id: gA.id, title: 'intruso', event_date: '2026-12-24', start_time: '10:00' });
  check('B não cria evento no grupo A', Boolean(ins.error), 'insert foi aceito');

  const grp = await B.db.from('groups').select('*').eq('id', gA.id);
  check('B não vê o grupo A (nem o código de convite)', !grp.error && grp.data.length === 0, JSON.stringify(grp));

  const mem = await B.db.from('group_members').select('*').eq('group_id', gA.id);
  check('B não vê os membros do grupo A', !mem.error && mem.data.length === 0, JSON.stringify(mem));

  const prof = await B.db.from('profiles').select('*').eq('id', A.id);
  check('B não vê o perfil de A (sem grupo em comum)', !prof.error && prof.data.length === 0, JSON.stringify(prof));

  const regen = await B.db.rpc('regenerate_invite', { p_group_id: gA.id });
  check('B não gera convite para o grupo A', Boolean(regen.error), 'rpc foi aceita');

  const bad = await B.db.rpc('join_group_by_code', { p_code: 'codigo-invalido' });
  check('Código de convite inválido retorna erro', bad.error?.code === 'P0002', JSON.stringify(bad.error));

  const still = await A.db.from('events').select('title, deleted_at').eq('id', evA.id).single();
  check('Evento de A continua intacto', still.data?.title === 'Evento secreto do A' && !still.data?.deleted_at);

  if (await serverIsUp()) {
    console.log(`\n2) API (${APP_URL}) com o token do usuário B`);
    const t = B.token;
    let r = await apiCall(t, 'GET', `/api/events/${evA.id}`);
    check('GET /api/events/:id → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'PATCH', `/api/events/${evA.id}`, {
      title: 'hackeado',
      event_date: '2026-12-24',
      start_time: '20:00',
    });
    check('PATCH /api/events/:id → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'DELETE', `/api/events/${evA.id}`);
    check('DELETE /api/events/:id → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'POST', `/api/events/${evA.id}/restore`);
    check('POST /api/events/:id/restore → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'GET', `/api/events?group_id=${gA.id}&from=2000-01-01&upcoming=1`);
    check('GET /api/events?group_id=A → lista vazia', r.status === 200 && r.body.events?.length === 0, JSON.stringify(r));
    r = await apiCall(t, 'POST', '/api/events', {
      group_id: gA.id,
      title: 'intruso',
      event_date: '2026-12-24',
      start_time: '10:00',
    });
    check('POST /api/events no grupo A → 403', r.status === 403, JSON.stringify(r));
    r = await apiCall(t, 'GET', `/api/groups/${gA.id}/members`);
    check('GET /api/groups/A/members → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'GET', `/api/groups/${gA.id}/invite`);
    check('GET /api/groups/A/invite → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall(t, 'POST', '/api/groups/join', { code: 'naoexiste123' });
    check('POST /api/groups/join com código inválido → 404', r.status === 404, JSON.stringify(r));
    r = await apiCall('token-invalido', 'GET', `/api/events?group_id=${gA.id}&from=2000-01-01&upcoming=1`);
    check('Requisição sem sessão válida → 401', r.status === 401, JSON.stringify(r));
  } else {
    console.log(`\n2) API: servidor não encontrado em ${APP_URL} (rode "npm run dev" em outro terminal). Pulando.`);
  }

  console.log('\n3) Entrando no grupo com convite válido');
  const joined = await B.db.rpc('join_group_by_code', { p_code: gA.invite_code });
  check('B entra no grupo A com o código', !joined.error && joined.data?.id === gA.id, JSON.stringify(joined.error));
  const after = await B.db.from('events').select('id').eq('id', evA.id);
  check('Agora B (membro) vê o evento do grupo A', after.data?.length === 1, JSON.stringify(after));
}

async function cleanup() {
  if (created.groups.length) await admin.from('groups').delete().in('id', created.groups);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
}

try {
  await main();
} catch (err) {
  failed++;
  console.error('\nErro durante o teste:', err);
} finally {
  await cleanup().catch((e) => console.error('Falha na limpeza:', e));
  console.log(`\nResultado: ${passed} ok, ${failed} falha(s).\n`);
  process.exit(failed ? 1 : 0);
}
