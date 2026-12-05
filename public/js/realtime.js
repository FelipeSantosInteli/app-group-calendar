// Atualização em tempo real com Supabase Realtime (US-09).
// O navegador assina mudanças na tabela `events` do grupo atual usando o JWT
// do usuário, então o RLS também vale aqui: só chegam eventos do próprio grupo.

const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

let client = null;
let channel = null;
let getToken = async () => null;

/**
 * @param {object} opts
 * @param {string} opts.url       SUPABASE_URL
 * @param {string} opts.anonKey   SUPABASE_ANON_KEY
 * @param {() => Promise<string|null>} opts.accessToken  token atual do usuário
 */
export async function initRealtime({ url, anonKey, accessToken }) {
  const { createClient } = await import(SUPABASE_ESM);
  getToken = accessToken;
  client = createClient(url, anonKey, {
    // Sem gerenciamento de sessão aqui: quem cuida dos tokens é o api.js.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  await setRealtimeToken(await getToken());
}

/** Atualiza o JWT usado pelo canal (chamado quando a sessão é renovada). */
export async function setRealtimeToken(token) {
  if (client && token) await client.realtime.setAuth(token);
}

/**
 * Assina as mudanças de eventos de um grupo, trocando a assinatura anterior.
 * @param {string} groupId
 * @param {(payload: {eventType: string, new: object, old: object}) => void} onChange
 * @param {(status: string) => void} [onStatus]
 */
export async function subscribeToGroup(groupId, onChange, onStatus) {
  if (!client) return;
  if (channel) {
    await client.removeChannel(channel);
    channel = null;
  }
  await setRealtimeToken(await getToken());

  channel = client
    .channel(`events:${groupId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'events', filter: `group_id=eq.${groupId}` },
      onChange,
    )
    .subscribe((status, err) => {
      if (err) console.warn('[realtime]', status, err);
      onStatus?.(status);
    });
}

export async function unsubscribe() {
  if (client && channel) await client.removeChannel(channel);
  channel = null;
}
