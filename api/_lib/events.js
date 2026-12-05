// Formato padrão de um evento devolvido pela API.
export const EVENT_SELECT = `
  id, group_id, title, description, location,
  event_date, start_time, end_time,
  created_by, created_at, updated_by, updated_at, deleted_at,
  creator:profiles!events_created_by_fkey ( id, name ),
  editor:profiles!events_updated_by_fkey ( id, name )
`.replace(/\s+/g, ' ').trim();

const hhmm = (t) => (typeof t === 'string' ? t.slice(0, 5) : t ?? null);

export function toEvent(row) {
  if (!row) return row;
  return {
    ...row,
    start_time: hhmm(row.start_time),
    end_time: hhmm(row.end_time),
    creator: row.creator ?? null,
    editor: row.editor ?? null,
  };
}
