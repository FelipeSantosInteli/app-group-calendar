// Lista dos próximos eventos em ordem cronológica (US-07).
import { Events } from './api.js';
import { MONTHS_SHORT, formatTimeRange, parseISODate, todayISO, weekdayShort } from './format.js';
import { $, esc } from './ui.js';

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root
 * @param {() => string|null} deps.getGroupId
 * @param {(event: object) => void} deps.onOpenEvent
 * @param {() => void} deps.onCreate
 */
export function createListView({ root, getGroupId, onOpenEvent, onCreate }) {
  let events = [];
  let loadSeq = 0;

  root.innerHTML = `
    <div class="view-header">
      <h1 class="view-title">Próximos eventos</h1>
    </div>
    <ol class="event-list" id="event-list" aria-label="Próximos eventos"></ol>
    <p class="view-error" id="list-error" role="alert" hidden></p>
    <div class="empty-state glass" id="list-empty" hidden>
      <svg class="empty-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
      <p>Nenhum evento por enquanto. Crie o primeiro!</p>
      <button type="button" class="btn btn-primary" data-create>Novo evento</button>
    </div>`;

  const list = $('#event-list', root);
  const empty = $('#list-empty', root);
  const errorEl = $('#list-error', root);

  function itemHtml(ev) {
    const d = parseISODate(ev.event_date);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    const meta = [
      `${weekdayShort(ev.event_date)}${sameYear ? '' : ` · ${d.getFullYear()}`}`,
      formatTimeRange(ev.start_time, ev.end_time),
      ev.location,
    ]
      .filter(Boolean)
      .join(' · ');

    return `
      <li class="event-row glass" data-event-id="${ev.id}">
        <div class="date-badge" aria-hidden="true">
          <span class="date-day">${String(d.getDate()).padStart(2, '0')}</span>
          <span class="date-month">${MONTHS_SHORT[d.getMonth()]}</span>
        </div>
        <div class="event-row-body">
          <h2 class="event-row-title">${esc(ev.title)}</h2>
          <p class="event-row-meta">${esc(meta)}</p>
          ${ev.creator?.name ? `<p class="event-row-creator">Criado por ${esc(ev.creator.name)}</p>` : ''}
        </div>
        <button type="button" class="btn btn-sm event-row-btn" data-open="${ev.id}"
          aria-label="${esc(`Ver detalhes de ${ev.title}`)}">
          <span class="btn-label">Ver detalhes</span>
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </li>`;
  }

  function render() {
    list.innerHTML = events.map(itemHtml).join('');
    empty.hidden = events.length > 0;
    list.hidden = events.length === 0;
  }

  async function load() {
    const groupId = getGroupId();
    if (!groupId) return;
    const seq = ++loadSeq;
    errorEl.hidden = true;
    root.classList.add('is-loading');
    try {
      const data = await Events.upcoming(groupId, todayISO());
      if (seq !== loadSeq) return;
      events = data;
      render();
    } catch (err) {
      if (seq !== loadSeq) return;
      errorEl.textContent = `Não foi possível carregar os eventos: ${err.message}`;
      errorEl.hidden = false;
    } finally {
      if (seq === loadSeq) root.classList.remove('is-loading');
    }
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-create]')) return onCreate();
    const row = e.target.closest('[data-event-id]');
    if (!row) return;
    const ev = events.find((x) => x.id === row.dataset.eventId);
    if (ev) onOpenEvent(ev);
  });

  return { load };
}
