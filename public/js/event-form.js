// Formulário de criar/editar evento (US-04, US-05, US-10, US-11).
import { Events } from './api.js';
import { LIMITS, validateEvent } from './shared/validation.js';
import { $, confirmDialog, esc, openModal, setBusy, showFieldErrors, toast } from './ui.js';

const FIELDS = ['title', 'event_date', 'start_time', 'end_time', 'location', 'description'];

/**
 * @param {object} opts
 * @param {'create'|'edit'} opts.mode
 * @param {string} opts.groupId
 * @param {object} [opts.event]     evento atual (modo edição)
 * @param {object} [opts.defaults]  valores iniciais (modo criação), ex.: { event_date }
 * @param {(event: object) => void} [opts.onSaved]
 */
export function openEventForm({ mode, groupId, event, defaults = {}, onSaved }) {
  const editing = mode === 'edit';
  const initial = editing ? event : defaults;
  const v = (k) => esc(initial?.[k] ?? '');

  let saving = false;
  let submitted = false;

  const modal = openModal({
    className: 'modal-form',
    labelledBy: 'form-title',
    beforeClose: confirmDiscard,
    content: `
      <form class="form event-form" id="event-form" novalidate>
        <h2 class="modal-title" id="form-title">${editing ? 'Editar evento' : 'Novo evento'}</h2>

        <div class="field">
          <label for="ev-title">Título <span class="req" aria-hidden="true">*</span></label>
          <input id="ev-title" name="title" type="text" maxlength="${LIMITS.title}" required value="${v('title')}" autocomplete="off" placeholder="Ex.: Jantar do grupo">
          <p class="field-error" id="ev-err-title" data-error-for="title" hidden></p>
        </div>

        <div class="field-row">
          <div class="field field-date">
            <label for="ev-date">Data <span class="req" aria-hidden="true">*</span></label>
            <input id="ev-date" name="event_date" type="date" required value="${v('event_date')}">
            <p class="field-error" id="ev-err-event_date" data-error-for="event_date" hidden></p>
          </div>
          <div class="field field-time">
            <label for="ev-start">Início <span class="req" aria-hidden="true">*</span></label>
            <input id="ev-start" name="start_time" type="time" required value="${v('start_time')}">
            <p class="field-error" id="ev-err-start_time" data-error-for="start_time" hidden></p>
          </div>
          <div class="field field-time">
            <label for="ev-end">Fim</label>
            <input id="ev-end" name="end_time" type="time" value="${v('end_time')}">
            <p class="field-error" id="ev-err-end_time" data-error-for="end_time" hidden></p>
          </div>
        </div>

        <div class="field">
          <label for="ev-location">Local</label>
          <input id="ev-location" name="location" type="text" maxlength="${LIMITS.location}" value="${v('location')}" autocomplete="off" placeholder="Opcional">
          <p class="field-error" id="ev-err-location" data-error-for="location" hidden></p>
        </div>

        <div class="field">
          <label for="ev-description">Descrição</label>
          <textarea id="ev-description" name="description" rows="4" maxlength="${LIMITS.description}" placeholder="Opcional">${v('description')}</textarea>
          <p class="field-error" id="ev-err-description" data-error-for="description" hidden></p>
        </div>

        <p class="form-alert" id="ev-form-alert" role="alert" hidden></p>

        <div class="modal-actions">
          <button type="button" class="btn" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary" id="ev-save">Salvar</button>
        </div>
      </form>`,
  });

  const form = $('#event-form', modal.el);
  const alertEl = $('#ev-form-alert', modal.el);
  const saveBtn = $('#ev-save', modal.el);

  const readValues = () => Object.fromEntries(FIELDS.map((f) => [f, form.elements[f].value]));
  const snapshot = JSON.stringify(readValues());
  const isDirty = () => JSON.stringify(readValues()) !== snapshot;

  /** Validação compartilhada + entradas que o navegador marcou como inválidas. */
  function validate() {
    const result = validateEvent(readValues());
    const bad = (name, msg) => {
      if (form.elements[name].validity.badInput && !result.errors[name]) result.errors[name] = msg;
    };
    bad('event_date', 'Data inválida. Use o formato dd/mm/aaaa.');
    bad('start_time', 'Horário de início inválido. Use HH:MM.');
    bad('end_time', 'Horário de fim inválido. Use HH:MM.');
    result.valid = Object.keys(result.errors).length === 0;
    return result;
  }

  function showAlert(msg) {
    alertEl.textContent = msg || '';
    alertEl.hidden = !msg;
  }

  // US-11: pedir confirmação antes de descartar alterações.
  async function confirmDiscard() {
    if (saving) return false;
    if (!isDirty()) return true;
    return confirmDialog({
      title: 'Descartar alterações?',
      message: editing
        ? 'As alterações feitas neste evento não serão salvas.'
        : 'O evento ainda não foi salvo e as informações preenchidas serão perdidas.',
      confirmLabel: 'Descartar',
      cancelLabel: 'Continuar editando',
      danger: true,
    });
  }

  // Revalida enquanto o usuário corrige, depois da primeira tentativa.
  form.addEventListener('input', () => {
    if (submitted) showFieldErrors(form, validate().errors);
  });
  // Aviso imediato de fim antes do início.
  form.elements.end_time.addEventListener('change', () => {
    const { errors } = validate();
    if (errors.end_time || submitted) showFieldErrors(form, submitted ? errors : { end_time: errors.end_time });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submitted = true;
    showAlert('');

    const { valid, errors, value } = validate();
    showFieldErrors(form, errors);
    if (!valid) {
      form.querySelector('[aria-invalid]')?.focus();
      return;
    }

    saving = true;
    setBusy(saveBtn, true, 'Salvando…');
    try {
      const saved = editing
        ? await Events.update(event.id, value)
        : await Events.create({ ...value, group_id: groupId });
      saving = false;
      modal.close();
      toast(editing ? 'Alterações salvas.' : 'Evento criado.', { type: 'success' });
      onSaved?.(saved);
    } catch (err) {
      saving = false;
      showFieldErrors(form, err.fields || {});
      showAlert(
        err.status === 404 && editing ? 'Este evento foi apagado por outro membro e não pode mais ser editado.' : err.message,
      );
    } finally {
      setBusy(saveBtn, false);
    }
  });

  form.elements.title.focus();
  return modal;
}
