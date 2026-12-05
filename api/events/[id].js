import { HttpError, getQuery, readJson, route, send, toHttpError } from '../_lib/http.js';
import { requireUser } from '../_lib/auth.js';
import { isUuid, validateEvent } from '../_lib/validation.js';
import { EVENT_SELECT, toEvent } from '../_lib/events.js';

// GET    /api/events/:id → detalhes (US-08)
// PATCH  /api/events/:id → edita; mesmas validações da criação (US-10)
// DELETE /api/events/:id → exclusão lógica: preenche deleted_at (US-12)
//
// O RLS garante que só membros do grupo do evento enxergam/alteram a linha:
// para quem é de outro grupo, o evento simplesmente "não existe" (404).
const NOT_FOUND = 'Evento não encontrado. Ele pode ter sido apagado.';

function eventId(req) {
  const { id } = getQuery(req);
  if (!isUuid(id)) throw new HttpError(404, NOT_FOUND);
  return id;
}

export default route({
  GET: async (req, res) => {
    const id = eventId(req);
    const { supabase } = await requireUser(req);
    const { data, error } = await supabase
      .from('events')
      .select(EVENT_SELECT)
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) throw toHttpError(error, NOT_FOUND);
    if (!data) throw new HttpError(404, NOT_FOUND);
    send(res, 200, { event: toEvent(data) });
  },

  PATCH: async (req, res) => {
    const id = eventId(req);
    const body = await readJson(req);
    const { valid, errors, value } = validateEvent(body);
    if (!valid) throw new HttpError(400, 'Verifique os campos destacados.', { fields: errors });

    const { supabase } = await requireUser(req);
    const { data, error } = await supabase
      .from('events')
      .update(value)
      .eq('id', id)
      .is('deleted_at', null)
      .select(EVENT_SELECT)
      .maybeSingle();
    if (error) throw toHttpError(error, NOT_FOUND);
    if (!data) throw new HttpError(404, NOT_FOUND);
    send(res, 200, { event: toEvent(data) });
  },

  DELETE: async (req, res) => {
    const id = eventId(req);
    const { supabase } = await requireUser(req);
    const { data, error } = await supabase
      .from('events')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
      .is('deleted_at', null)
      .select('id, deleted_at')
      .maybeSingle();
    if (error) throw toHttpError(error, NOT_FOUND);
    if (!data) throw new HttpError(404, NOT_FOUND);
    send(res, 200, { event: data });
  },
});
