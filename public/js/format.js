// Formatação de datas e horas em pt-BR. Datas de evento são strings
// "YYYY-MM-DD" e horas "HH:MM": nunca passam por fuso horário.

export const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];
export const MONTHS_SHORT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WEEKDAYS_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const pad = (n) => String(n).padStart(2, '0');

/** Date local → "YYYY-MM-DD". */
export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayISO = () => toISODate(new Date());

/** "YYYY-MM-DD" → Date local (meia-noite). */
export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const formatMonthYear = (year, month) => `${MONTHS[month]} ${year}`;

/** "20:00 – 23:00" ou só "20:00". */
export const formatTimeRange = (start, end) => (end ? `${start} – ${end}` : start);

/** "Sáb, 05 dez 2026". */
export function formatLongDate(iso) {
  const d = parseISODate(iso);
  return `${WEEKDAYS_SHORT[d.getDay()]}, ${pad(d.getDate())} ${MONTHS_SHORT[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
}

/** "Sábado, 5 de dezembro". */
export function formatDayTitle(iso) {
  const d = parseISODate(iso);
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()].toLowerCase()}`;
}

/** Timestamp ISO → "05/12/2026 às 14:30" (no fuso do navegador). */
export function formatDateTime(isoTimestamp) {
  const d = new Date(isoTimestamp);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function weekdayShort(iso) {
  return WEEKDAYS_SHORT[parseISODate(iso).getDay()];
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts.at(-1)[0] : '';
  return (first + last).toUpperCase();
}

/** Cor estável (hue) a partir de um texto, para avatares. */
export function hueFrom(text = '') {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
