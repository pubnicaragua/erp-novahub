// Cómo se muestran los bloques de una hora del día de una persona. Probado con `npm run test:hour-blocks-view`.
// Las reglas que reparten el día en bloques viven en el backend (activity-hour-blocks.ts); aquí solo se arma el texto.

import type { BlockEventKind } from '../../services/performance.service';

export interface BlockEventLike {
  id: string;
  kind: BlockEventKind;
  at: string;
  activityId: string | null;
  title: string;
  detail?: string | null;
}

export const EVENT_VERB: Record<BlockEventKind, string> = {
  STARTED: 'Empezó',
  SUBMITTED: 'Envió a revisión',
  COMPLETED: 'Completó',
  RETURNED: 'Se la devolvieron',
  PAUSED: 'Puso en pausa',
  RESUMED: 'Reanudó',
  REPORT: 'Reportó en',
  COMMENT: 'Comentó en',
  SUBTASK: 'Marcó un punto en',
  CHECKIN: 'Respondió la pregunta de la hora',
  CHECKIN_MISSED: 'No respondió la pregunta de la hora',
  OPPORTUNITY: 'Oportunidad',
  VISIT: 'Visita',
  MESSAGE: 'Mensaje a un cliente',
  INVOICE: 'Factura',
};

/** Hecho que pertenece a una tarea: se puede abrir su detalle. */
export const isTaskEvent = (event: Pick<BlockEventLike, 'activityId'>) => Boolean(event.activityId);

const clockParts = (iso: string, timeZone: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('es-NI', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { hour: get('hour'), minute: get('minute'), period: get('dayPeriod').replace(/\s+/g, ' ').trim() };
};

/** «7:45 a. m.» en la zona indicada, o «—» si el valor no es una fecha. */
export function clock12(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—';
  const parts = clockParts(iso, timeZone);
  return parts ? `${parts.hour}:${parts.minute} ${parts.period}` : '—';
}

/** «7:45 – 8:45 a. m.»; si cruza el mediodía, cada extremo lleva su «a. m.» o «p. m.». */
export function formatBlockRange(from: string, to: string, timeZone: string): string {
  const start = clockParts(from, timeZone);
  const end = clockParts(to, timeZone);
  if (!start || !end) return '—';
  const first = start.period === end.period ? `${start.hour}:${start.minute}` : `${start.hour}:${start.minute} ${start.period}`;
  return `${first} – ${end.hour}:${end.minute} ${end.period}`;
}

/** «25 min», «1 h», «1 h 5 min». */
export function minutesLabel(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export interface DisplayEvent extends BlockEventLike {
  /** Cuántos hechos iguales se juntaron (los mensajes a clientes se muestran como un solo renglón). */
  count: number;
}

/** Junta los mensajes a clientes de un bloque en un renglón; el resto queda tal cual, en orden de hora. */
export function collapseEvents(events: BlockEventLike[]): DisplayEvent[] {
  const result: DisplayEvent[] = [];
  let messages: DisplayEvent | null = null;
  for (const event of events) {
    if (event.kind === 'MESSAGE') {
      if (messages) messages.count += 1;
      else { messages = { ...event, count: 1 }; result.push(messages); }
      continue;
    }
    result.push({ ...event, count: 1 });
  }
  return result;
}

export interface BlockLike {
  kind: 'BEFORE' | 'WORK';
  events: unknown[];
  tasks: unknown[];
  breakMinutes: number;
}

/** Un bloque sin nada y sin almuerzo se muestra como una línea delgada, para que el día no sea un muro de tarjetas vacías. */
export const isQuietBlock = (block: BlockLike) => block.events.length === 0 && block.tasks.length === 0 && block.breakMinutes === 0;

export interface BlockTaskLike { minutes: number }

/** Parte de la hora (0–100) que ocupó una tarea. */
export const shareOfHour = (minutes: number) => Math.max(0, Math.min(100, (minutes / 60) * 100));
