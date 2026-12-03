import test from 'node:test';
import assert from 'node:assert/strict';
import { complianceRows, coverageNotice, groupByOutcome, pctLabel, pctTone, presetRange } from '../src/app/components/actividades/complianceView.ts';

const report = { from: '2026-11-01', to: '2026-11-30', timeZone: 'America/Managua' };

test('«mes pasado» y «este mes» van del primer al último día', () => {
  const now = new Date(2026, 11, 2, 10, 0);
  assert.deepEqual(presetRange('LAST_MONTH', now), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(presetRange('THIS_MONTH', now), { from: '2026-12-01', to: '2026-12-31' });
  // En enero, el mes pasado es diciembre del año anterior.
  assert.deepEqual(presetRange('LAST_MONTH', new Date(2027, 0, 15)), { from: '2026-12-01', to: '2026-12-31' });
});

test('el porcentaje sin datos se muestra con una raya, no como cero', () => {
  assert.equal(pctLabel(null), '—');
  assert.equal(pctLabel(0), '0 %');
  assert.equal(pctTone(null), 'none');
  assert.equal(pctTone(95), 'good');
  assert.equal(pctTone(70), 'warn');
  assert.equal(pctTone(55), 'bad');
});

test('avisa cuando el período empieza antes del primer registro de la persona', () => {
  assert.equal(coverageNotice({ name: 'Sergio', firstRecordAt: '2026-10-20T15:00:00Z' }, report), null);
  assert.match(coverageNotice({ name: 'Sergio', firstRecordAt: '2026-11-24T15:00:00Z' }, report), /24 .*nov.*antes de esa fecha no hay datos/);
  assert.match(coverageNotice({ name: 'Sergio', firstRecordAt: '2026-12-03T15:00:00Z' }, report), /después de este período/);
  assert.match(coverageNotice({ name: 'Sergio', firstRecordAt: null }, report), /no tiene registros propios/);
  // A las 11 p. m. del 31 de octubre en Nicaragua todavía es octubre, aunque en hora universal ya sea noviembre.
  assert.equal(coverageNotice({ name: 'Sergio', firstRecordAt: '2026-11-01T05:00:00Z' }, report), null);
});

test('las tareas se agrupan con lo que baja el porcentaje primero', () => {
  const groups = groupByOutcome([{ outcome: 'ON_TIME' }, { outcome: 'MISSING' }, { outcome: 'ON_TIME' }, { outcome: 'CARRIED' }]);
  assert.deepEqual(groups.map((g) => [g.outcome, g.tasks.length]), [['MISSING', 1], ['CARRIED', 1], ['ON_TIME', 2]]);
});

test('el Excel lleva el resumen y cada tarea con lo que vale', () => {
  const person = { userId: 'u1', name: 'Sergio', firstRecordAt: null, compliancePct: 50, inTimeAndFormPct: 50, measured: 2, onTime: 1, onTimeReturned: 0, late: 0, missing: 1, carried: 0, noDeadline: 0, paused: 0, notDue: 0,
    tasks: [{ id: 't', title: 'Caja', status: 'IN_PROGRESS', outcome: 'MISSING', dueDate: '2026-11-20T23:00:00Z', deliveredAt: null, credit: 0, errorReturns: 0, daysLate: 11, createdById: null }] };
  const { summary, detail } = complianceRows({ ...report, people: [person] });
  assert.equal(summary[0]['Cumplimiento %'], 50);
  assert.equal(summary[0]['Primer registro'], 'Sin registros');
  assert.equal(detail[0].Resultado, 'Sin entregar');
  assert.equal(detail[0]['Vale %'], 0);
  assert.match(detail[0]['Fecha límite'], /20 .*nov/);
});
