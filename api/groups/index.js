import { HttpError, readJson, route, send, toHttpError } from '../_lib/http.js';
import { requireUser } from '../_lib/auth.js';
import { validateGroupName } from '../_lib/validation.js';

// GET  /api/groups         → grupos dos quais o usuário faz parte
// POST /api/groups {name}  → cria um grupo (o criador vira admin)
export default route({
  GET: async (req, res) => {
    const { user, supabase } = await requireUser(req);
    const { data, error } = await supabase
      .from('group_members')
      .select('role, joined_at, group:groups ( id, name, invite_code, created_at )')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true });
    if (error) throw toHttpError(error);

    const groups = data
      .filter((row) => row.group)
      .map((row) => ({ ...row.group, role: row.role, joined_at: row.joined_at }));
    send(res, 200, { groups });
  },

  POST: async (req, res) => {
    const { supabase } = await requireUser(req);
    const body = await readJson(req);
    const { valid, error: msg, value } = validateGroupName(body.name);
    if (!valid) throw new HttpError(400, msg, { fields: { name: msg } });

    const { data, error } = await supabase.rpc('create_group', { p_name: value });
    if (error) throw toHttpError(error);
    send(res, 201, { group: { ...data, role: 'admin' } });
  },
});
