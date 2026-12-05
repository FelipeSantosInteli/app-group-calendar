import { HttpError, getQuery, route, send, toHttpError } from '../../_lib/http.js';
import { requireUser } from '../../_lib/auth.js';
import { isUuid } from '../../_lib/validation.js';

// GET  /api/groups/:id/invite → código de convite atual
// POST /api/groups/:id/invite → gera um novo código (o anterior deixa de valer)
function groupId(req) {
  const { id } = getQuery(req);
  if (!isUuid(id)) throw new HttpError(404, 'Grupo não encontrado.');
  return id;
}

export default route({
  GET: async (req, res) => {
    const id = groupId(req);
    const { supabase } = await requireUser(req);
    const { data, error } = await supabase.from('groups').select('invite_code').eq('id', id).maybeSingle();
    if (error) throw toHttpError(error);
    if (!data) throw new HttpError(404, 'Grupo não encontrado.');
    send(res, 200, { code: data.invite_code });
  },

  POST: async (req, res) => {
    const id = groupId(req);
    const { supabase } = await requireUser(req);
    const { data, error } = await supabase.rpc('regenerate_invite', { p_group_id: id });
    if (error) throw toHttpError(error, 'Grupo não encontrado.');
    send(res, 200, { code: data });
  },
});
