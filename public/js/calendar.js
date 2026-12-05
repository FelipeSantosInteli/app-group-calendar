// Visão mensal do calendário (US-06).
import { Events } from './api.js';
import { WEEKDAYS_SHORT, MONTHS, formatMonthYear, toISODate, todayISO } from './format.js';
import { $, esc, isMobile } from './ui.js';

const MAX_CHIPS = 3; // até 3 eventos visíveis; acima disso, 2 + "+N"

const ICON_PREV = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>';
const ICON_NEXT = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root
 * @param {() => string|null} deps.getGroupId
 * @param {(event: object) => void} deps.onOpenEvent
 * @param {(isoDate: string) => void} deps.onCreateAt
 * @param {(isoDate: string, events: object[]) => void} deps.onShowDay
 */
export function createCalendarView({ root, getGroupId, onOpenEvent, onCreateAt, onShowDay }) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();
  let byDate = new Map();
  let loadSeq = 0;

  root.innerHTML = `
    <div class="view-header">
      <div class="month-nav">
        <button type="button" class="btn btn-icon" data-nav="-1" aria-label="Mês anterior">${ICON_PREV}</button>
        <h1 class="view-title month-title" id="month-title" aria-live="polite"></h1>
        <button type="button" class="btn btn-icon" data-nav="1" aria-label="Próximo mês">${ICON_NEXT}</button>
      </div>
      <button type="button" class="btn" data-nav="today">Hoje</button>
    </div>
    <div class="calendar glass">
      <div class="calendar-weekdays" aria-hidden="true">
        ${WEEKDAYS_SHORT.map((d) => `<div>${d}</div>`).join('')}
      </div>
      <div class="calendar-grid" id="calendar-grid"></div>
      <p class="view-error" id="calendar-error" role="alert" hidden></p>
    </div>`;

  const grid = $('#calendar-grid', root);
  const title = $('#month-title', root);
  const errorEl = $('#calendar-error', root);

  function gridRange() {
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const weeks = Math.ceil((first.getDay() + daysInMonth) / 7);
    const start = new Date(year, month, 1 - first.getDay());
    const end = new Date(start);
    end.setDate(start.getDate() + weeks * 7 - 1);
    return { start, end, weeks };
  }

  function dayCell(date, today) {
    const iso = toISODate(date);
    const events = byDate.get(iso) || [];
    const outside = date.getMonth() !== month;
    const isToday = iso === today;
    const count = events.length;

    const visible = count > MAX_CHIPS ? events.slice(0, MAX_CHIPS - 1) : events;
    const hidden = count - visible.length;
    const dayLabel = `${date.getDate()} de ${MONTHS[date.getMonth()].toLowerCase()}`;
    const countLabel = count === 0 ? 'sem eventos' : `${count} ${count === 1 ? 'evento' : 'eventos'}`;

    return `
      <div class="day${outside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}${count ? ' has-events' : ''}" data-date="${iso}">
        <button type="button" class="day-number" data-show-day="${iso}"
          aria-label="${esc(`${dayLabel}${isToday ? ' (hoje)' : ''}, ${countLabel}`)}">${date.getDate()}</button>
        <ul class="day-events">
          ${visible
            .map(
              (ev) => `
            <li><button type="button" class="event-chip" data-event-id="${ev.id}"
              title="${esc(`${ev.start_time} · ${ev.title}${ev.creator?.name ? ` · criado por ${ev.creator.name}` : ''}`)}">
              <span class="chip-time">${esc(ev.start_time)}</span>
              <span class="chip-title">${esc(ev.title)}</span>
            </button></li>`,
            )
            .join('')}
          ${hidden > 0 ? `<li><button type="button" class="more-chip" data-show-day="${iso}">+${hidden}</button></li>` : ''}
        </ul>
        ${
          count
            ? `<span class="day-dots" aria-hidden="true">${'<i></i>'.repeat(Math.min(count, 3))}${count > 3 ? `<b>+${count - 3}</b>` : ''}</span>`
            : ''
        }
      </div>`;
  }

  function render() {
    const { start, weeks } = gridRange();
    const today = todayISO();
    title.textContent = formatMonthYear(year, month);
    grid.style.setProperty('--weeks', weeks);

    const cells = [];
    const cursor = new Date(start);
    for (let i = 0; i < weeks * 7; i++) {
      cells.push(dayCell(cursor, today));
      cursor.setDate(cursor.getDate() + 1);
    }
    grid.innerHTML = cells.join('');
  }

  async function load() {
    const groupId = getGroupId();
    if (!groupId) return;
    const seq = ++loadSeq;
    const { start, end } = gridRange();
    errorEl.hidden = true;
    root.classList.add('is-loading');
    try {
      const events = await Events.range(groupId, toISODate(start), toISODate(end));
      if (seq !== loadSeq) return; // resposta de um mês que não está mais na tela
      byDate = new Map();
      for (const ev of events) {
        if (!byDate.has(ev.event_date)) byDate.set(ev.event_date, []);
        byDate.get(ev.event_date).push(ev);
      }
      render();
    } catch (err) {
      if (seq !== loadSeq) return;
      errorEl.textContent = `Não foi possível carregar os eventos: ${err.message}`;
      errorEl.hidden = false;
    } finally {
      if (seq === loadSeq) root.classList.remove('is-loading');
    }
  }

  function changeMonth(delta) {
    const d = new Date(year, month + delta, 1);
    year = d.getFullYear();
    month = d.getMonth();
    byDate = new Map();
    render();
    load();
  }

  function goToday() {
    const t = new Date();
    if (t.getFullYear() === year && t.getMonth() === month) return load();
    year = t.getFullYear();
    month = t.getMonth();
    byDate = new Map();
    render();
    load();
  }

  const findEvent = (id) => {
    for (const list of byDate.values()) {
      const ev = list.find((e) => e.id === id);
      if (ev) return ev;
    }
    return null;
  };

  root.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      if (nav.dataset.nav === 'today') goToday();
      else changeMonth(Number(nav.dataset.nav));
      return;
    }

    const chip = e.target.closest('[data-event-id]');
    if (chip) {
      const ev = findEvent(chip.dataset.eventId);
      if (ev) onOpenEvent(ev);
      return;
    }

    const showDay = e.target.closest('[data-show-day]');
    if (showDay) {
      const iso = showDay.dataset.showDay;
      onShowDay(iso, byDate.get(iso) || []);
      return;
    }

    // Clique na área vazia do dia: no celular abre a lista do dia;
    // no desktop abre o formulário de novo evento com a data preenchida.
    const cell = e.target.closest('.day');
    if (cell) {
      const iso = cell.dataset.date;
      if (isMobile()) onShowDay(iso, byDate.get(iso) || []);
      else onCreateAt(iso);
    }
  });

  render();

  return {
    load,
    /** Data a usar como padrão no formulário: hoje se estiver no mês visível, senão o dia 1. */
    defaultDate() {
      const t = new Date();
      return t.getFullYear() === year && t.getMonth() === month ? todayISO() : toISODate(new Date(year, month, 1));
    },
    eventsOn: (iso) => byDate.get(iso) || [],
  };
}
