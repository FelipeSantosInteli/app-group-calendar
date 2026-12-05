// Reaproveita exatamente as mesmas regras usadas no navegador.
export {
  LIMITS,
  isValidDate,
  normalizeTime,
  validateEvent,
  validateGroupName,
  validateCredentials,
} from '../../public/js/shared/validation.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
