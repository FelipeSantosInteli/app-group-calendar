import { HttpError, readJson, route, send, toHttpError } from '../_lib/http.js';
import { requireUser } from '../_lib/auth.js';

// POST /api/groups/join { code } → entra no grupo pelo código de convite (US-02).
// Aceita tanto o código puro quanto o link completo de convite.
function extractCode(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return (url.searchParams.get('convite') || '').trim().toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

export default route({
  POST: async (req, res) => {
    const { supabase } = await requireUser(req);
    const body = await readJson(req);
    const code = extractCode(body.code);
    if (!code) {
      throw new HttpError(400, 'Informe o código do convite.', { fields: { code: 'Informe o código do convite.' } });
    }
    if (!/^[a-z0-9]{4,64}$/.test(code)) {
      throw new HttpError(404, 'Código de convite inválido.', { fields: { code: 'Código de convite inválido.' } });
    }

    const { data, error } = await supabase.rpc('join_group_by_code', { p_code: code });
    if (error) {
      const httpErr = toHttpError(error);
      if (httpErr.status === 404) httpErr.extra = { fields: { code: httpErr.message } };
      throw httpErr;
    }
    send(res, 200, { group: data });
  },
});
