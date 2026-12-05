import { HttpError, getQuery, route, send, toHttpError } from '../../_lib/http.js';
import { requireUser } from '../../_lib/auth.js';
import { isUuid } from '../../_lib/validation.js';
import { EVENT_SELECT, toEvent } from '../../_lib/events.js';

// POST /api/events/:id/restore → desfaz a exclusão lógica (US-13).
export default route({
  POST: async (req, res) => {
    const { id } = getQuery(req);
    if (!isUuid(id)) throw new HttpError(404, 'Evento não encontrado.');
    const { supabase } = await requireUser(req);

    const { data, error } = await supabase
      .from('events')
      .update({ deleted_at: null })
      .eq('id', id)
      .not('deleted_at', 'is', null)
      .select(EVENT_SELECT)
      .maybeSingle();
    if (error) throw toHttpError(error, 'Evento não encontrado.');
    if (!data) throw new HttpError(404, 'Evento não encontrado ou já restaurado.');
    send(res, 200, { event: toEvent(data) });
  },
});
