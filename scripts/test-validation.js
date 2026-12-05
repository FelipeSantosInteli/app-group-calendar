// Testes das regras de validação compartilhadas (US-05). Não precisa de Supabase.
// Uso: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isValidDate,
  normalizeTime,
  validateCredentials,
  validateEvent,
  validateGroupName,
} from '../public/js/shared/validation.js';

const base = { title: 'Jantar do grupo', event_date: '2026-12-05', start_time: '20:00' };

test('evento válido com campos mínimos', () => {
  const r = validateEvent(base);
  assert.equal(r.valid, true);
  assert.deepEqual(r.value, { ...base, end_time: null, location: null, description: null });
});

test('título vazio ou só espaços impede salvar', () => {
  assert.equal(validateEvent({ ...base, title: '' }).errors.title, 'Título é obrigatório.');
  assert.equal(validateEvent({ ...base, title: '   ' }).valid, false);
});

test('título longo demais', () => {
  assert.equal(validateEvent({ ...base, title: 'x'.repeat(121) }).valid, false);
});

test('data obrigatória e em formato válido', () => {
  assert.ok(validateEvent({ ...base, event_date: '' }).errors.event_date);
  assert.ok(validateEvent({ ...base, event_date: '05/12/2026' }).errors.event_date);
  assert.ok(validateEvent({ ...base, event_date: '2026-02-30' }).errors.event_date);
  assert.ok(validateEvent({ ...base, event_date: '2026-13-01' }).errors.event_date);
  assert.equal(validateEvent({ ...base, event_date: '2028-02-29' }).valid, true);
});

test('horário de início obrigatório e válido', () => {
  assert.ok(validateEvent({ ...base, start_time: '' }).errors.start_time);
  assert.ok(validateEvent({ ...base, start_time: '25:00' }).errors.start_time);
  assert.ok(validateEvent({ ...base, start_time: '8h' }).errors.start_time);
  assert.equal(validateEvent({ ...base, start_time: '08:30:00' }).value.start_time, '08:30');
});

test('fim é opcional, mas não pode ser antes do início', () => {
  assert.equal(validateEvent({ ...base, end_time: '' }).valid, true);
  assert.equal(validateEvent({ ...base, end_time: '20:00' }).valid, true);
  assert.equal(validateEvent({ ...base, end_time: '23:00' }).value.end_time, '23:00');
  assert.equal(validateEvent({ ...base, end_time: '19:59' }).errors.end_time, 'O fim não pode ser antes do início.');
  assert.ok(validateEvent({ ...base, end_time: '99:00' }).errors.end_time);
});

test('local e descrição opcionais são aparados e viram null quando vazios', () => {
  const r = validateEvent({ ...base, location: '  Restaurante X ', description: '   ' });
  assert.equal(r.value.location, 'Restaurante X');
  assert.equal(r.value.description, null);
});

test('helpers de data/hora', () => {
  assert.equal(isValidDate('2026-12-31'), true);
  assert.equal(isValidDate('2026-12-32'), false);
  assert.equal(normalizeTime('23:59'), '23:59');
  assert.equal(normalizeTime('24:00'), null);
});

test('nome do grupo', () => {
  assert.equal(validateGroupName('  ').valid, false);
  assert.equal(validateGroupName(' Família ').value, 'Família');
});

test('credenciais de cadastro e login', () => {
  assert.equal(validateCredentials({ email: 'a@b.co', password: '123456', name: 'Ana' }, true).valid, true);
  assert.ok(validateCredentials({ email: 'a@b.co', password: '123', name: 'Ana' }, true).errors.password);
  assert.ok(validateCredentials({ email: 'a@b.co', password: '123456' }, true).errors.name);
  assert.ok(validateCredentials({ email: 'invalido', password: 'x' }).errors.email);
  assert.equal(validateCredentials({ email: 'A@B.CO ', password: 'x' }).value.email, 'a@b.co');
});
