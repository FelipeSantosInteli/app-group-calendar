// Ponto de entrada do app: estado global, grupo atual, navegação entre
// visões (Mês / Lista / Membros), fluxo de eventos e tempo real.
import { Auth, Events, Groups, getAccessToken, getConfig, getSession, onTokenChange, requireSession } from './api.js';
import { createCalendarView } from './calendar.js';
import { createListView } from './list.js';
import { createMembersView, bindJoinForm } from './members.js';
import { openEventDetail } from './event-detail.js';
import { openEventForm } from './event-form.js';
import { initRealtime, setRealtimeToken, subscribeToGroup } from './realtime.js';
import { formatDayTitle, formatTimeRange, hueFrom, initials } from './format.js';
import { validateGroupName } from './shared/validation.js';
import { $, $$, confirmDialog, esc, isMobile, openModal, setBusy, showFieldErrors, toast } from './ui.js';

const PENDING_INVITE_KEY = 'gc.pendingInvite';
const LAST_GROUP_KEY = 'gc.lastGroup';
const VIEWS = ['mes', 'lista', 'membros'];
const UNDO_MS = 6000;

const state = {
  user: null,
  groups: [],
  group: null,
  view: null,
  detail: null, // modal de detalhe aberto (para atualizar via realtime)
  realtimeReady: false,
};

/** Eventos que este navegador está apagando (para não mostrar "apagado por outro membro"). */
const deletingIds = new Set();

// ---------------------------------------------------------------------
// Visões
// ---------------------------------------------------------------------

const views = {
  mes: createCalendarView({
    root: $('#view-mes'),
    getGroupId: () => state.group?.id,
    onOpenEvent: openEvent,
    onCreateAt: (iso) => openCreateForm(iso),
    onShowDay: showDay,
  }),
  lista: createListView({
    root: $('#view-lista'),
    getGroupId: () => state.group?.id,
    onOpenEvent: openEvent,
    onCreate: () => openCreateForm(),
  }),
  membros: createMembersView({
    root: $('#view-membros'),
    getGroup: () => state.group,
    onJoined: handleJoined,
  }),
};

function defaultView() {
  // US-15: em telas pequenas a lista é a visão padrão.
  return isMobile() ? 'lista' : 'mes';
}

function viewFromHash() {
  const name = location.hash.replace('#', '');
  return VIEWS.includes(name) ? name : null;
}

function showSection(id) {
  $$('#main > .view').forEach((s) => {
    s.hidden = s.id !== id;
  });
}

function showView(name) {
  if (!state.group) return;
  state.view = name;
  showSection(`view-${name}`);

  const tabs = $('#tabs');
  $$('.tab', tabs).forEach((tab, i) => {
    const active = tab.dataset.view === name;
    if (active) {
      tab.setAttribute('aria-current', 'page');
      tabs.style.setProperty('--active', i);
    } else tab.removeAttribute('aria-current');
  });

  views[name].load();
}

function refreshActiveView() {
  if (state.group && state.view) views[state.view].load();
}

// Debounce para rajadas de mudanças em tempo real.
let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshActiveView, 250);
}

window.addEventListener('hashchange', () => showView(viewFromHash() || defaultView()));

// ---------------------------------------------------------------------
// Grupos
// ---------------------------------------------------------------------

function selectGroup(group) {
  state.group = group;
  localStorage.setItem(LAST_GROUP_KEY, group.id);
  $('#group-name').textContent = group.name;
  document.title = `${group.name} · Calendário de Grupo`;
  $('#tabs').hidden = false;
  $('#new-event-btn').hidden = false;
  renderGroupMenu();
  connectRealtime();

  const target = viewFromHash() || defaultView();
  if (location.hash !== `#${target}`) history.replaceState(null, '', `#${target}`);
  showView(target);
}

function showOnboarding() {
  state.group = null;
  state.view = null;
  $('#group-name').textContent = 'Calendário de Grupo';
  $('#tabs').hidden = true;
  $('#new-event-btn').hidden = true;
  renderGroupMenu();
  showSection('view-onboarding');
}

function handleJoined(group) {
  if (!state.groups.some((g) => g.id === group.id)) state.groups.push({ ...group, role: 'member' });
  const known = state.groups.find((g) => g.id === group.id);
  history.replaceState(null, '', `#${defaultView()}`);
  selectGroup(known);
  toast(`Você entrou no grupo “${group.name}”.`, { type: 'success' });
}

function handleCreated(group) {
  state.groups.push(group);
  history.replaceState(null, '', '#membros');
  selectGroup(group);
  toast(`Grupo “${group.name}” criado! Convide pessoas com o link abaixo.`, { type: 'success', duration: 6000 });
}

async function createGroup(name) {
  const group = await Groups.create(name);
  handleCreated(group);
}

function bindCreateGroupForm(form, onDone) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { valid, error, value } = validateGroupName(form.elements.name.value);
    showFieldErrors(form, valid ? {} : { name: error });
    if (!valid) return form.elements.name.focus();

    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Criando…');
    try {
      await createGroup(value);
      form.reset();
      onDone?.();
    } catch (err) {
      showFieldErrors(form, { name: err.fields?.name || err.message });
    } finally {
      setBusy(btn, false);
    }
  });
}

function openCreateGroupModal() {
  const modal = openModal({
    className: 'modal-sm',
    labelledBy: 'new-group-title',
    content: `
      <form class="form" id="new-group-form" novalidate>
        <h2 class="modal-title" id="new-group-title">Criar grupo</h2>
        <div class="field">
          <label for="new-group-name">Nome do grupo</label>
          <input id="new-group-name" name="name" type="text" maxlength="60" autocomplete="off" placeholder="Ex.: Família">
          <p class="field-error" id="new-group-err" data-error-for="name" hidden></p>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary">Criar grupo</button>
        </div>
      </form>`,
  });
  const form = $('#new-group-form', modal.el);
  bindCreateGroupForm(form, () => modal.close());
  form.elements.name.focus();
}

// ---------------------------------------------------------------------
// Menus do cabeçalho
// ---------------------------------------------------------------------

const CHECK = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

function renderGroupMenu() {
  const menu = $('#group-menu');
  const items = state.groups
    .map(
      (g) => `
      <button type="button" class="menu-item" role="menuitemradio" aria-checked="${g.id === state.group?.id}" data-group-id="${g.id}">
        <span class="menu-check">${g.id === state.group?.id ? CHECK : ''}</span>
        <span class="menu-label">${esc(g.name)}</span>
      </button>`,
    )
    .join('');
  menu.innerHTML = `
    ${items ? `<p class="menu-heading">Seus grupos</p>${items}<hr class="menu-sep">` : ''}
    <button type="button" class="menu-item" role="menuitem" data-menu="create-group"><span class="menu-check">+</span><span class="menu-label">Criar grupo</span></button>
    ${
      state.groups.length
        ? '<button type="button" class="menu-item" role="menuitem" data-menu="join-group"><span class="menu-check">#</span><span class="menu-label">Entrar com código</span></button>'
        : ''
    }`;
}

function renderUserMenu() {
  const user = state.user || getSession()?.user || {};
  const avatar = $('#user-avatar');
  avatar.textContent = initials(user.name || user.email || '?');
  avatar.style.setProperty('--hue', hueFrom(user.id || ''));
  $('#user-menu').innerHTML = `
    <div class="menu-user">
      <p class="menu-user-name">${esc(user.name || '')}</p>
      <p class="menu-user-email">${esc(user.email || '')}</p>
    </div>
    <hr class="menu-sep">
    <button type="button" class="menu-item" role="menuitem" data-menu="logout"><span class="menu-check">↩</span><span class="menu-label">Sair</span></button>`;
}

function setupMenu(button, menu) {
  const close = () => {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    $$('.menu').forEach((m) => (m.hidden = true));
    $$('[aria-haspopup="menu"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('.menu-item')?.focus();
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      close();
      button.focus();
    }
  });
  menu.addEventListener('click', async (e) => {
    const item = e.target.closest('.menu-item');
    if (!item) return;
    close();
    if (item.dataset.groupId) {
      const group = state.groups.find((g) => g.id === item.dataset.groupId);
      if (group && group.id !== state.group?.id) selectGroup(group);
    } else if (item.dataset.menu === 'create-group') openCreateGroupModal();
    else if (item.dataset.menu === 'join-group') {
      location.hash = '#membros';
      setTimeout(() => views.membros.focusJoin(), 50);
    } else if (item.dataset.menu === 'logout') {
      await Auth.logout();
    }
  });
}

// ---------------------------------------------------------------------
// Eventos: abrir, criar, editar, apagar, desfazer
// ---------------------------------------------------------------------

function openEvent(ev) {
  state.detail?.close();
  state.detail = openEventDetail(ev, {
    onEdit: (current, detail) => {
      openEventForm({
        mode: 'edit',
        groupId: state.group.id,
        event: current,
        onSaved: (saved) => {
          if (detail.isOpen) detail.update(saved);
          refreshActiveView();
        },
      });
    },
    onDelete: (current, detail) => deleteEvent(current, detail),
    onClose: () => {
      state.detail = null;
    },
  });
  // Busca a versão mais recente em segundo plano.
  Events.get(ev.id)
    .then((fresh) => {
      if (state.detail?.id === ev.id && state.detail.isOpen) state.detail.update(fresh);
    })
    .catch(() => {});
}

function openCreateForm(date) {
  if (!state.group) return;
  openEventForm({
    mode: 'create',
    groupId: state.group.id,
    defaults: { event_date: date || (state.view === 'mes' ? views.mes.defaultDate() : undefined) },
    onSaved: refreshActiveView,
  });
}

// US-12 e US-13: confirmar, apagar (lógico) e permitir desfazer.
async function deleteEvent(ev, detail) {
  const ok = await confirmDialog({
    title: 'Apagar evento?',
    message: `“${ev.title}” será removido do calendário de todos os membros.`,
    confirmLabel: 'Apagar',
    danger: true,
  });
  if (!ok) return;

  deletingIds.add(ev.id);
  try {
    await Events.remove(ev.id);
  } catch (err) {
    deletingIds.delete(ev.id);
    toast(err.message, { type: 'error' });
    return;
  }
  detail?.close();
  refreshActiveView();
  setTimeout(() => deletingIds.delete(ev.id), 5000);

  toast('Evento apagado', {
    actionLabel: 'Desfazer',
    duration: UNDO_MS,
    onAction: async () => {
      try {
        await Events.restore(ev.id);
        toast('Evento restaurado.', { type: 'success' });
        refreshActiveView();
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    },
  });
}

// Lista de eventos de um dia (toque no dia no celular ou "+N").
function showDay(iso, events) {
  const items = events.length
    ? `<ul class="day-list">${events
        .map(
          (ev) => `
        <li><button type="button" class="day-list-item" data-event-id="${ev.id}">
          <span class="day-list-time">${esc(formatTimeRange(ev.start_time, ev.end_time))}</span>
          <span class="day-list-title">${esc(ev.title)}</span>
          ${ev.location ? `<span class="day-list-loc">${esc(ev.location)}</span>` : ''}
        </button></li>`,
        )
        .join('')}</ul>`
    : '<p class="muted day-empty">Nenhum evento neste dia.</p>';

  const modal = openModal({
    className: 'modal-sm',
    labelledBy: 'day-title',
    content: `
      <h2 class="modal-title" id="day-title">${esc(formatDayTitle(iso))}</h2>
      ${items}
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Fechar</button>
        <button type="button" class="btn btn-primary" data-create-on-day>Novo evento neste dia</button>
      </div>`,
  });
  modal.el.addEventListener('click', (e) => {
    const item = e.target.closest('[data-event-id]');
    if (item) {
      const ev = events.find((x) => x.id === item.dataset.eventId);
      modal.close();
      if (ev) openEvent(ev);
    } else if (e.target.closest('[data-create-on-day]')) {
      modal.close();
      openCreateForm(iso);
    }
  });
}

// ---------------------------------------------------------------------
// Tempo real (US-09)
// ---------------------------------------------------------------------

async function handleRealtimeChange(payload) {
  const row = payload.new || {};
  const id = row.id || payload.old?.id;
  scheduleRefresh();

  // Mantém o modal de detalhes sincronizado.
  const detail = state.detail;
  if (!detail || !detail.isOpen || detail.id !== id) return;
  if (row.deleted_at) {
    detail.close();
    if (!deletingIds.has(id)) toast('Este evento foi apagado por outro membro.');
    return;
  }
  try {
    detail.update(await Events.get(id));
  } catch {
    /* ignorado: a próxima atualização resolve */
  }
}

async function connectRealtime() {
  if (!state.group) return;
  try {
    if (!state.realtimeReady) {
      const config = await getConfig();
      await initRealtime({
        url: config.supabaseUrl,
        anonKey: config.supabaseAnonKey,
        accessToken: getAccessToken,
      });
      onTokenChange((token) => setRealtimeToken(token));
      state.realtimeReady = true;
    }
    await subscribeToGroup(state.group.id, handleRealtimeChange, (status) => {
      document.body.dataset.realtime = status === 'SUBSCRIBED' ? 'on' : 'off';
    });
  } catch (err) {
    console.warn('[realtime] indisponível, usando atualização ao voltar para a aba.', err);
  }
}

// Fallback: ao voltar para a aba, atualiza a visão atual.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshActiveView();
});

// ---------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------

async function joinPendingInvite() {
  const code = sessionStorage.getItem(PENDING_INVITE_KEY);
  if (!code) return null;
  sessionStorage.removeItem(PENDING_INVITE_KEY);
  // Remove ?convite= da barra de endereço.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  try {
    const group = await Groups.join(code);
    toast(`Você entrou no grupo “${group.name}”.`, { type: 'success' });
    return group;
  } catch (err) {
    toast(err.status === 404 ? 'Código de convite inválido ou expirado.' : err.message, { type: 'error', duration: 6000 });
    return null;
  }
}

async function init() {
  if (!requireSession()) return;

  renderUserMenu();
  setupMenu($('#group-switcher'), $('#group-menu'));
  setupMenu($('#user-btn'), $('#user-menu'));
  $('#new-event-btn').addEventListener('click', () => openCreateForm());
  bindCreateGroupForm($('#onb-create-form'));
  bindJoinForm($('#onb-join-form'), handleJoined);

  try {
    state.user = await Auth.me();
    renderUserMenu();

    const joined = await joinPendingInvite();
    state.groups = await Groups.list();

    if (state.groups.length === 0) return showOnboarding();

    const lastId = joined?.id || localStorage.getItem(LAST_GROUP_KEY);
    const group = state.groups.find((g) => g.id === lastId) || state.groups[0];
    selectGroup(group);
  } catch (err) {
    if (err.status === 401) return; // api.js já redirecionou para o login
    showSection('view-onboarding');
    toast(`Não foi possível carregar seus grupos: ${err.message}`, { type: 'error', duration: 8000 });
  }
}

init();
