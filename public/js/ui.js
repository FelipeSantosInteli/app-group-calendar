// Componentes de interface reutilizáveis: modal (<dialog>), confirmação,
// toast com ação ("Desfazer") e helpers de DOM.

import { hueFrom, initials } from './format.js';

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa texto para uso seguro em templates HTML. */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Cria um elemento a partir de uma string HTML (um único nó raiz). */
export function html(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  return tpl.content.firstElementChild;
}

export const isMobile = () => window.matchMedia('(max-width: 767px)').matches;

// ---------- Modal ----------

/**
 * Abre um modal de vidro.
 * @param {object} opts
 * @param {string} opts.content  HTML interno do modal
 * @param {string} [opts.className]
 * @param {string} [opts.labelledBy] id do título
 * @param {() => (boolean|Promise<boolean>)} [opts.beforeClose]
 *        Chamado ao tentar fechar (Esc, clique fora, botão [data-close]).
 *        Retorne false para impedir o fechamento.
 * @param {() => void} [opts.onClose]
 */
export function openModal({ content, className = '', labelledBy, beforeClose, onClose } = {}) {
  const dialog = html(`
    <dialog class="modal glass ${esc(className)}" ${labelledBy ? `aria-labelledby="${esc(labelledBy)}"` : ''}>
      <div class="modal-grabber" aria-hidden="true"></div>
      <div class="modal-body">${content}</div>
    </dialog>`);
  document.body.append(dialog);

  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    dialog.classList.add('is-closing');
    const finish = () => {
      dialog.close();
      dialog.remove();
      onClose?.();
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
    else setTimeout(finish, 180);
  }

  async function requestClose() {
    if (closed) return;
    if (beforeClose && (await beforeClose()) === false) return;
    close();
  }

  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    requestClose();
  });
  // Clique no backdrop (fora do conteúdo).
  dialog.addEventListener('mousedown', (e) => {
    if (e.target === dialog) dialog.dataset.downOnBackdrop = '1';
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && dialog.dataset.downOnBackdrop === '1') requestClose();
    delete dialog.dataset.downOnBackdrop;
    if (e.target.closest('[data-close]')) requestClose();
  });

  dialog.showModal();
  return { el: dialog, close, requestClose, get isOpen() { return !closed; } };
}

/**
 * Diálogo de confirmação. Resolve true (confirmou) ou false (cancelou).
 */
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let result = false;
    const modal = openModal({
      className: 'modal-sm',
      labelledBy: 'confirm-title',
      onClose: () => resolve(result),
      content: `
        <h2 id="confirm-title" class="modal-title">${esc(title)}</h2>
        ${message ? `<p class="modal-text">${esc(message)}</p>` : ''}
        <div class="modal-actions">
          <button type="button" class="btn" data-close>${esc(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel)}</button>
        </div>`,
    });
    $('[data-confirm]', modal.el).addEventListener('click', () => {
      result = true;
      modal.close();
    });
    // Foco no botão seguro (cancelar) por padrão.
    $('[data-close]', modal.el).focus();
  });
}

// ---------- Toast ----------

let toastTimer = null;

/**
 * Mostra um aviso na parte de baixo da tela.
 * @param {string} message
 * @param {object} [opts]
 * @param {string} [opts.actionLabel] ex.: "Desfazer"
 * @param {() => void} [opts.onAction]
 * @param {number} [opts.duration] ms
 * @param {'info'|'error'|'success'} [opts.type]
 */
export function toast(message, { actionLabel, onAction, duration = 4000, type = 'info' } = {}) {
  const region = $('#toast-region');
  if (!region) return;
  clearTimeout(toastTimer);
  region.innerHTML = '';

  const el = html(`
    <div class="toast glass-dark toast-${esc(type)}" role="${type === 'error' ? 'alert' : 'status'}">
      <span class="toast-message">${esc(message)}</span>
      ${actionLabel ? `<button type="button" class="toast-action">${esc(actionLabel)}</button>` : ''}
      <span class="toast-progress" style="animation-duration:${duration}ms"></span>
    </div>`);
  region.append(el);
  bringToTopLayer(region);

  const dismiss = () => {
    clearTimeout(toastTimer);
    el.classList.add('is-leaving');
    setTimeout(() => {
      el.remove();
      if (!region.childElementCount && region.matches?.(':popover-open')) region.hidePopover();
    }, 200);
  };

  if (actionLabel) {
    $('.toast-action', el).addEventListener('click', () => {
      dismiss();
      onAction?.();
    });
  }
  toastTimer = setTimeout(dismiss, duration);
  return dismiss;
}

/**
 * O toast é um popover (top layer) para aparecer acima de modais abertos.
 * Reabrir o popover o coloca acima do último <dialog> aberto.
 */
function bringToTopLayer(region) {
  if (typeof region.showPopover !== 'function') return;
  try {
    if (region.matches(':popover-open')) region.hidePopover();
    region.showPopover();
  } catch {
    /* navegador sem suporte completo: segue como elemento fixo comum */
  }
}

// ---------- Formulários ----------

/** Mostra mensagens de erro por campo (data-error-for="campo"). */
export function showFieldErrors(form, errors = {}) {
  $$('[data-error-for]', form).forEach((el) => {
    const msg = errors[el.dataset.errorFor] || '';
    el.textContent = msg;
    el.hidden = !msg;
    const input = form.elements[el.dataset.errorFor];
    if (input) {
      input.toggleAttribute('aria-invalid', Boolean(msg));
      if (msg) input.setAttribute('aria-describedby', el.id);
    }
  });
}

export function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    button.dataset.label ??= button.textContent;
    button.disabled = true;
    button.classList.add('is-busy');
    if (busyLabel) button.textContent = busyLabel;
  } else {
    button.disabled = false;
    button.classList.remove('is-busy');
    if (button.dataset.label) button.textContent = button.dataset.label;
    delete button.dataset.label;
  }
}

/** Avatar circular com iniciais e cor estável derivada de `seed`. */
export function avatarHtml(name, seed = name, size = 'md') {
  return `<span class="avatar avatar-${size}" style="--hue:${hueFrom(seed || '')}" aria-hidden="true">${esc(
    initials(name || ''),
  )}</span>`;
}
