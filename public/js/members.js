// Membros do grupo (US-03) e convites (US-02).
import { Groups } from './api.js';
import { plural } from './format.js';
import { $, avatarHtml, confirmDialog, esc, setBusy, showFieldErrors, toast } from './ui.js';

export const inviteUrl = (code) => `${location.origin}/?convite=${encodeURIComponent(code)}`;

/**
 * Liga um formulário "Entrar em um grupo" (campo `code`) à API.
 * Usado na tela de membros e no onboarding.
 */
export function bindJoinForm(form, onJoined) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = form.elements.code.value.trim();
    if (!code) {
      showFieldErrors(form, { code: 'Informe o código do convite.' });
      form.elements.code.focus();
      return;
    }
    showFieldErrors(form, {});
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Entrando…');
    try {
      const group = await Groups.join(code);
      form.reset();
      onJoined(group);
    } catch (err) {
      showFieldErrors(form, { code: err.fields?.code || err.message });
      form.elements.code.focus();
    } finally {
      setBusy(btn, false);
    }
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback para navegadores sem Clipboard API / contexto inseguro.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root
 * @param {() => object|null} deps.getGroup
 * @param {(group: object) => void} deps.onJoined
 */
export function createMembersView({ root, getGroup, onJoined }) {
  let code = null;
  let loadSeq = 0;

  root.innerHTML = `
    <div class="view-header">
      <h1 class="view-title">Membros do grupo</h1>
    </div>
    <div class="members-layout">
      <div class="members-col">
        <ul class="member-list" id="member-list" aria-label="Membros"></ul>
        <p class="view-error" id="members-error" role="alert" hidden></p>
      </div>
      <aside class="members-side">
        <section class="card glass" aria-labelledby="invite-title">
          <h2 class="card-title" id="invite-title">Convidar pessoas</h2>
          <div class="field">
            <label for="invite-link">Link de convite</label>
            <input id="invite-link" type="text" readonly value="Carregando…">
          </div>
          <p class="hint">Ou compartilhe o código: <code class="invite-code" id="invite-code">…</code></p>
          <div class="card-actions">
            <button type="button" class="btn" id="copy-invite">Copiar link</button>
            <button type="button" class="btn" id="regen-invite">Gerar novo link</button>
          </div>
        </section>

        <form class="card glass" id="members-join-form" novalidate aria-labelledby="join-title">
          <h2 class="card-title" id="join-title">Entrar em um grupo</h2>
          <div class="field">
            <label for="join-code">Código do convite</label>
            <input id="join-code" name="code" type="text" placeholder="Cole o código ou o link" autocomplete="off" autocapitalize="off" spellcheck="false">
            <p class="field-error" id="join-err-code" data-error-for="code" hidden></p>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Entrar no grupo</button>
        </form>
      </aside>
    </div>`;

  const listEl = $('#member-list', root);
  const errorEl = $('#members-error', root);
  const linkInput = $('#invite-link', root);
  const codeEl = $('#invite-code', root);
  const copyBtn = $('#copy-invite', root);
  const regenBtn = $('#regen-invite', root);

  function renderInvite() {
    linkInput.value = code ? inviteUrl(code) : '';
    codeEl.textContent = code || '—';
  }

  function renderMembers(members) {
    listEl.innerHTML = members
      .map(
        (m) => `
        <li class="member-row glass">
          ${avatarHtml(m.name, m.id, 'lg')}
          <div class="member-info">
            <p class="member-name">${esc(m.name)}${m.is_me ? ' <span class="muted">(você)</span>' : ''}</p>
            <p class="member-meta">${m.role === 'admin' ? 'Admin' : 'Membro'} · ${plural(
              m.events_created,
              'evento criado',
              'eventos criados',
            )}</p>
          </div>
        </li>`,
      )
      .join('');
  }

  async function load() {
    const group = getGroup();
    if (!group) return;
    const seq = ++loadSeq;
    errorEl.hidden = true;
    root.classList.add('is-loading');
    try {
      const [members, inviteCode] = await Promise.all([Groups.members(group.id), Groups.invite(group.id)]);
      if (seq !== loadSeq) return;
      code = inviteCode;
      renderMembers(members);
      renderInvite();
    } catch (err) {
      if (seq !== loadSeq) return;
      errorEl.textContent = `Não foi possível carregar os membros: ${err.message}`;
      errorEl.hidden = false;
    } finally {
      if (seq === loadSeq) root.classList.remove('is-loading');
    }
  }

  linkInput.addEventListener('focus', () => linkInput.select());

  copyBtn.addEventListener('click', async () => {
    if (!code) return;
    const ok = await copyText(inviteUrl(code));
    toast(ok ? 'Link copiado! Envie para quem você quer convidar.' : 'Não foi possível copiar. Copie manualmente.', {
      type: ok ? 'success' : 'error',
    });
  });

  regenBtn.addEventListener('click', async () => {
    const group = getGroup();
    if (!group) return;
    const ok = await confirmDialog({
      title: 'Gerar novo link?',
      message: 'O link e o código atuais deixarão de funcionar. Quem já é membro continua no grupo.',
      confirmLabel: 'Gerar novo link',
    });
    if (!ok) return;
    setBusy(regenBtn, true, 'Gerando…');
    try {
      code = await Groups.regenerateInvite(group.id);
      renderInvite();
      toast('Novo link de convite gerado.', { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      setBusy(regenBtn, false);
    }
  });

  bindJoinForm($('#members-join-form', root), onJoined);

  return {
    load,
    focusJoin: () => $('#join-code', root).focus(),
  };
}
