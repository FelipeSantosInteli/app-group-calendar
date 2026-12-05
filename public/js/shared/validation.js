// Regras de validação compartilhadas entre o navegador e o backend (US-05).
// Este arquivo é um ES module sem dependências: é importado tanto por
// public/js/event-form.js quanto por api/_lib/validation.js.

export const LIMITS = Object.freeze({
  title: 120,
  description: 2000,
  location: 200,
  groupName: 60,
  userName: 80,
  passwordMin: 6,
});

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

/** Retorna true se `value` for uma data real no formato YYYY-MM-DD. */
export function isValidDate(value) {
  const m = DATE_RE.exec(clean(value));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2200) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Normaliza "HH:MM" ou "HH:MM:SS" para "HH:MM"; retorna null se inválido. */
export function normalizeTime(value) {
  const m = TIME_RE.exec(clean(value));
  return m ? `${m[1]}:${m[2]}` : null;
}

/**
 * Valida os dados de um evento.
 * @returns {{ valid: boolean, errors: Record<string,string>, value: object }}
 */
export function validateEvent(input = {}) {
  const errors = {};

  const title = clean(input.title);
  if (!title) errors.title = 'Título é obrigatório.';
  else if (title.length > LIMITS.title) errors.title = `Título deve ter no máximo ${LIMITS.title} caracteres.`;

  const eventDate = clean(input.event_date);
  if (!eventDate) errors.event_date = 'Data é obrigatória.';
  else if (!isValidDate(eventDate)) errors.event_date = 'Data inválida. Use o formato dd/mm/aaaa.';

  const rawStart = clean(input.start_time);
  const startTime = normalizeTime(rawStart);
  if (!rawStart) errors.start_time = 'Horário de início é obrigatório.';
  else if (!startTime) errors.start_time = 'Horário de início inválido. Use HH:MM.';

  const rawEnd = clean(input.end_time);
  let endTime = null;
  if (rawEnd) {
    endTime = normalizeTime(rawEnd);
    if (!endTime) errors.end_time = 'Horário de fim inválido. Use HH:MM.';
    else if (startTime && endTime < startTime) errors.end_time = 'O fim não pode ser antes do início.';
  }

  const location = clean(input.location);
  if (location.length > LIMITS.location) errors.location = `Local deve ter no máximo ${LIMITS.location} caracteres.`;

  const description = clean(input.description);
  if (description.length > LIMITS.description) {
    errors.description = `Descrição deve ter no máximo ${LIMITS.description} caracteres.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: {
      title,
      event_date: eventDate,
      start_time: startTime,
      end_time: endTime,
      location: location || null,
      description: description || null,
    },
  };
}

export function validateGroupName(name) {
  const value = clean(name);
  if (!value) return { valid: false, error: 'Informe o nome do grupo.', value };
  if (value.length > LIMITS.groupName) {
    return { valid: false, error: `O nome deve ter no máximo ${LIMITS.groupName} caracteres.`, value };
  }
  return { valid: true, error: null, value };
}

/** Valida os campos de cadastro/login. `requireName` = true no cadastro. */
export function validateCredentials({ name, email, password } = {}, requireName = false) {
  const errors = {};
  const n = clean(name);
  const e = clean(email).toLowerCase();
  const p = typeof password === 'string' ? password : '';

  if (requireName) {
    if (!n) errors.name = 'Informe seu nome.';
    else if (n.length > LIMITS.userName) errors.name = `Nome deve ter no máximo ${LIMITS.userName} caracteres.`;
  }
  if (!e) errors.email = 'Informe seu e-mail.';
  else if (!EMAIL_RE.test(e)) errors.email = 'E-mail inválido.';
  if (!p) errors.password = 'Informe sua senha.';
  else if (requireName && p.length < LIMITS.passwordMin) {
    errors.password = `A senha deve ter pelo menos ${LIMITS.passwordMin} caracteres.`;
  }

  return { valid: Object.keys(errors).length === 0, errors, value: { name: n, email: e, password: p } };
}
