import test from 'node:test';
import assert from 'node:assert/strict';
import { clock12, collapseEvents, formatBlockRange, isQuietBlock, minutesLabel, shareOfHour } from '../src/app/components/actividades/hourBlocksView.ts';

// Managua es UTC-6: 13:45Z son las 7:45 a. m. locales.
const ZONE = 'America/Managua';

test('la hora se muestra en la zona de la persona, no en la del navegador', () => {
  assert.equal(clock12('2026-11-30T13:45:00Z', ZONE), '7:45 a. m.');
  assert.equal(clock12('2026-11-30T19:05:00Z', ZONE), '1:05 p. m.');
  assert.equal(clock12('2026-11-30T13:45:00Z', 'America/Bogota'), '8:45 a. m.');
  assert.equal(clock12(null, ZONE), '—');
  assert.equal(clock12('no es fecha', ZONE), '—');
});

test('el rango no repite «a. m.» y marca el cambio de mañana a tarde', () => {
  assert.equal(formatBlockRange('2026-11-30T13:45:00Z', '2026-11-30T14:45:00Z', ZONE), '7:45 – 8:45 a. m.');
  assert.equal(formatBlockRange('2026-11-30T17:45:00Z', '2026-11-30T18:45:00Z', ZONE), '11:45 a. m. – 12:45 p. m.');
  assert.equal(formatBlockRange('2026-11-30T19:45:00Z', '2026-11-30T20:45:00Z', ZONE), '1:45 – 2:45 p. m.');
  assert.equal(formatBlockRange('x', 'y', ZONE), '—');
});

test('los minutos se escriben en horas cuando pasan de 59', () => {
  assert.equal(minutesLabel(0), '0 min');
  assert.equal(minutesLabel(25.4), '25 min');
  assert.equal(minutesLabel(60), '1 h');
  assert.equal(minutesLabel(65), '1 h 5 min');
  assert.equal(minutesLabel(-5), '0 min');
});

test('los mensajes a clientes de un bloque se juntan en un renglón y lo demás sigue en orden', () => {
  const event = (id, kind, at) => ({ id, kind, at, activityId: null, title: kind });
  const result = collapseEvents([event('1', 'REPORT', '2026-11-30T14:00:00Z'), event('2', 'MESSAGE', '2026-11-30T14:05:00Z'), event('3', 'MESSAGE', '2026-11-30T14:06:00Z'), event('4', 'COMPLETED', '2026-11-30T14:10:00Z')]);
  assert.deepEqual(result.map((e) => [e.kind, e.count]), [['REPORT', 1], ['MESSAGE', 2], ['COMPLETED', 1]]);
});

test('un bloque sin nada ni almuerzo es «tranquilo»; con almuerzo o actividad, no', () => {
  assert.equal(isQuietBlock({ kind: 'WORK', events: [], tasks: [], breakMinutes: 0 }), true);
  assert.equal(isQuietBlock({ kind: 'WORK', events: [], tasks: [], breakMinutes: 30 }), false);
  assert.equal(isQuietBlock({ kind: 'WORK', events: [1], tasks: [], breakMinutes: 0 }), false);
  assert.equal(isQuietBlock({ kind: 'WORK', events: [], tasks: [1], breakMinutes: 0 }), false);
});

test('la barra de una tarea nunca pasa de la hora completa', () => {
  assert.equal(shareOfHour(30), 50);
  assert.equal(shareOfHour(90), 100);
  assert.equal(shareOfHour(-1), 0);
});
