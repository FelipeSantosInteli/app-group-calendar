import { route, send } from './_lib/http.js';
import { getSupabaseEnv } from './_lib/supabase.js';

// GET /api/config → dados públicos necessários ao navegador (Realtime).
export default route({
  GET: async (_req, res) => {
    const { url, anonKey } = getSupabaseEnv();
    send(res, 200, { supabaseUrl: url, supabaseAnonKey: anonKey });
  },
});
