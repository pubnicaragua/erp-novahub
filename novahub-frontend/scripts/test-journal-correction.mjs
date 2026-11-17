import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeCorrection } from '../src/app/components/contabilidad/journalCorrection.ts';

const row = (accountId, debit = '', credit = '') => ({ accountId, debit, credit });

test('un asiento de 3 cuentas que cuadra se puede guardar', () => {
  const s = summarizeCorrection([row('gasto', '100'), row('cxp', '', '60'), row('caja', '', '40')]);
  assert.equal(s.debit, 100); assert.equal(s.credit, 100); assert.equal(s.difference, 0);
  assert.equal(s.balanced, true); assert.equal(s.everyLineValid, true);
});

test('un asiento de 4 cuentas con decimales cuadra sin errores de punto flotante', () => {
  const s = summarizeCorrection([row('a', '0.1'), row('b', '0.2'), row('c', '', '0.15'), row('d', '', '0.15')]);
  assert.equal(s.difference, 0); assert.equal(s.balanced, true);
});

test('muestra la diferencia con su signo cuando no cuadra', () => {
  assert.equal(summarizeCorrection([row('a', '100'), row('b', '', '90')]).difference, 10);
  assert.equal(summarizeCorrection([row('a', '80'), row('b', '', '90')]).difference, -10);
  assert.equal(summarizeCorrection([row('a', '80'), row('b', '', '90')]).balanced, false);
});

test('exige cuenta, una sola columna por línea y al menos dos líneas', () => {
  assert.equal(summarizeCorrection([row('a', '10', '10'), row('b', '', '10')]).everyLineValid, false);
  assert.equal(summarizeCorrection([row('', '10'), row('b', '', '10')]).everyLineValid, false);
  assert.equal(summarizeCorrection([row('a', '10')]).everyLineValid, false);
  assert.equal(summarizeCorrection([row('a', ''), row('b', '', '10')]).everyLineValid, false);
});

test('montos vacíos o inválidos no rompen el total ni dejan guardar', () => {
  const s = summarizeCorrection([row('a', 'abc'), row('b', '', '')]);
  assert.equal(s.balanced, false); assert.equal(s.everyLineValid, false);
});
