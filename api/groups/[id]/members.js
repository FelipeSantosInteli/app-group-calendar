import { HttpError, getQuery, route, send, toHttpError } from '../../_lib/http.js';
import { requireUser } from '../../_lib/auth.js';
import { isUuid } from '../../_lib/validation.js';

// GET /api/groups/:id/members → membros do grupo com papel e nº de eventos (US-03).
export default route({
  GET: async (req, res) => {
    const { id } = getQuery(req);
    if (!isUuid(id)) throw new HttpError(404, 'Grupo não encontrado.');
    const { user, supabase } = await requireUser(req);

    const [membersRes, eventsRes] = await Promise.all([
      supabase
        .from('group_members')
        .select('role, joined_at, user_id, profile:profiles ( id, name )')
        .eq('group_id', id),
      supabase.from('events').select('created_by').eq('group_id', id).is('deleted_at', null),
    ]);
    if (membersRes.error) throw toHttpError(membersRes.error);
    if (eventsRes.error) throw toHttpError(eventsRes.error);

    // O RLS esconde a lista inteira de quem não é membro.
    if (membersRes.data.length === 0) throw new HttpError(404, 'Grupo não encontrado.');

    const counts = new Map();
    for (const ev of eventsRes.data) counts.set(ev.created_by, (counts.get(ev.created_by) || 0) + 1);

    const members = membersRes.data
      .map((m) => ({
        id: m.user_id,
        name: m.profile?.name || 'Membro',
        role: m.role,
        joined_at: m.joined_at,
        events_created: counts.get(m.user_id) || 0,
        is_me: m.user_id === user.id,
      }))
      .sort((a, b) => Number(b.is_me) - Number(a.is_me) || a.name.localeCompare(b.name, 'pt-BR'));

    send(res, 200, { members });
  },
});
