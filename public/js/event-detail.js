// Modal de detalhes do evento (US-08).
import { formatDateTime, formatLongDate, formatTimeRange } from './format.js';
import { $, esc, openModal } from './ui.js';

const ICONS = {
  clock: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  user: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  edit: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
};

function bodyHtml(ev) {
  const edited =
    ev.updated_at && ev.editor?.name
      ? `<p class="detail-line detail-muted">${ICONS.edit}<span>Editado por ${esc(ev.editor.name)} em ${esc(
          formatDateTime(ev.updated_at),
        )}</span></p>`
      : '';

  return `
    <h2 class="modal-title detail-title" id="detail-title">${esc(ev.title)}</h2>
    <div class="detail-lines">
      <p class="detail-line">${ICONS.clock}<span>${esc(formatLongDate(ev.event_date))} · ${esc(
        formatTimeRange(ev.start_time, ev.end_time),
      )}</span></p>
      <p class="detail-line">${ICONS.pin}<span>${
        ev.location ? `Local: ${esc(ev.location)}` : '<span class="muted">Local não informado</span>'
      }</span></p>
      <p class="detail-line detail-muted">${ICONS.user}<span>Criado por ${esc(ev.creator?.name || 'membro removido')}</span></p>
      ${edited}
    </div>
    <h3 class="detail-label">Descrição</h3>
    <div class="detail-description glass-inset">${
      ev.description ? esc(ev.description) : '<span class="muted">Sem descrição.</span>'
    }</div>
    <div class="modal-actions modal-actions-split">
      <button type="button" class="btn btn-danger" data-action="delete">Apagar</button>
      <span class="spacer"></span>
      <button type="button" class="btn" data-close>Fechar</button>
      <button type="button" class="btn btn-primary" data-action="edit">Editar</button>
    </div>`;
}

/**
 * Abre os detalhes de um evento. Qualquer membro do grupo pode editar e
 * apagar, então os botões aparecem sempre.
 * @returns {{ id: string, update(ev: object): void, close(): void, isOpen: boolean }}
 */
export function openEventDetail(event, { onEdit, onDelete, onClose }) {
  let current = event;
  const modal = openModal({
    className: 'modal-detail',
    labelledBy: 'detail-title',
    content: `<div class="detail" id="detail-content">${bodyHtml(current)}</div>`,
    onClose,
  });

  modal.el.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'edit') onEdit(current, handle);
    if (action === 'delete') onDelete(current, handle);
  });

  const handle = {
    id: event.id,
    get isOpen() {
      return modal.isOpen;
    },
    update(ev) {
      current = ev;
      $('#detail-content', modal.el).innerHTML = bodyHtml(ev);
    },
    close: modal.close,
  };
  return handle;
}
