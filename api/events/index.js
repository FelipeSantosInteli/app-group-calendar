import { HttpError, getQuery, readJson, route, send, toHttpError } from '../_lib/http.js';
import { requireUser } from '../_lib/auth.js';
import { isUuid, isValidDate, validateEvent } from '../_lib/validation.js';
import { EVENT_SELECT, toEvent } from '../_lib/events.js';

// GET  /api/events?group_id=&from=YYYY-MM-DD&to=YYYY-MM-DD  → eventos do período (US-06)
// GET  /api/events?group_id=&upcoming=1&from=YYYY-MM-DD    → próximos eventos (US-07)
// POST /api/events { group_id, title, event_date, start_time, end_time?, location?, description? } (US-04/05)
export default route({
  GET: async (req, res) => {
    const q = getQuery(req);
    if (!isUuid(q.group_id)) throw new HttpError(400, 'Parâmetro group_id inválido.');
    if (!isValidDate(q.from)) throw new HttpError(400, 'Parâmetro "from" deve ser uma data YYYY-MM-DD.');

    const { supabase } = await requireUser(req);
    let query = supabase
      .from('events')
      .select(EVENT_SELECT)
      .eq('group_id', q.group_id)
      .is('deleted_at', null)
      .gte('event_date', q.from)
      .order('event_date', { ascending: true })
      .order('start_time', { ascending: true })
      .order('created_at', { ascending: true });

    if (q.upcoming === '1' || q.upcoming === 'true') {
      query = query.limit(Math.min(Number(q.limit) || 100, 500));
    } else {
      if (!isValidDate(q.to)) throw new HttpError(400, 'Parâmetro "to" deve ser uma data YYYY-MM-DD.');
      if (q.to < q.from) throw new HttpError(400, '"to" deve ser maior ou igual a "from".');
      query = query.lte('event_date', q.to);
    }

    const { data, error } = await query;
    if (error) throw toHttpError(error);
    send(res, 200, { events: data.map(toEvent) });
  },

  POST: async (req, res) => {
    const body = await readJson(req);
    const { valid, errors, value } = validateEvent(body);
    if (!valid) throw new HttpError(400, 'Verifique os campos destacados.', { fields: errors });
    if (!isUuid(body.group_id)) throw new HttpError(400, 'Grupo inválido.');

    const { supabase } = await requireUser(req);
    const { data, error } = await supabase
      .from('events')
      .insert({ ...value, group_id: body.group_id })
      .select(EVENT_SELECT)
      .single();
    if (error) throw toHttpError(error);
    send(res, 201, { event: toEvent(data) });
  },
});
