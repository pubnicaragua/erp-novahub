// Cómo se muestra el reporte de cumplimiento. Las reglas que calculan viven en el backend (compliance-report.ts).
// Probado con `npm run test:compliance-view`.
import type { ComplianceOutcome, CompliancePerson, ComplianceReport } from '../../services/performance.service';

export const OUTCOME_INFO: Record<ComplianceOutcome, { label: string; hint: string; counts: boolean }> = {
  MISSING: { label: 'Sin entregar', hint: 'Vencidas y sin enviar a revisión.', counts: true },
  LATE: { label: 'Entregadas tarde', hint: 'Enviadas después de la fecha límite.', counts: true },
  ON_TIME_RETURNED: { label: 'A tiempo, con devoluciones', hint: 'A tiempo, pero devueltas por error o entrega incompleta.', counts: true },
  CARRIED: { label: 'Arrastradas de antes', hint: 'Vencían antes del período y seguían sin entregar. No bajan el porcentaje.', counts: false },
  ON_TIME: { label: 'En tiempo y forma', hint: 'A tiempo y sin devoluciones por error.', counts: true },
  NO_DEADLINE: { label: 'Sin fecha límite', hint: 'No se pueden medir: ponles fecha para que cuenten.', counts: false },
  PAUSED: { label: 'En pausa aprobada', hint: 'Con el plazo detenido. No cuentan.', counts: false },
  NOT_DUE: { label: 'Todavía no vencen', hint: 'Aún hay tiempo para entregarlas. No cuentan.', counts: false },
};

export const OUTCOME_ORDER: ComplianceOutcome[] = ['MISSING', 'LATE', 'ON_TIME_RETURNED', 'CARRIED', 'ON_TIME', 'NO_DEADLINE', 'PAUSED', 'NOT_DUE'];

const pad = (value: number) => String(value).padStart(2, '0');
const civil = (year: number, monthIndex: number, day: number) => {
  const date = new Date(Date.UTC(year, monthIndex, day));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

export type CompliancePreset = 'THIS_MONTH' | 'LAST_MONTH' | 'CUSTOM';

/** Aviso de «abre Reportes en Cumplimiento» que deja el botón de Tareas. */
export const REPORTS_MODE_KEY = 'nh:activities:reports-mode';

/** Primer y último día (AAAA-MM-DD) del mes actual o del anterior, según el día local de quien mira. */
export function presetRange(preset: Exclude<CompliancePreset, 'CUSTOM'>, now: Date = new Date()): { from: string; to: string } {
  const year = now.getFullYear();
  const month = now.getMonth() - (preset === 'LAST_MONTH' ? 1 : 0);
  return { from: civil(year, month, 1), to: civil(year, month + 1, 0) };
}

export const pctLabel = (value: number | null) => (value === null ? '—' : `${new Intl.NumberFormat('es-NI', { maximumFractionDigits: 1 }).format(value)} %`);

/** Color según el porcentaje: verde desde 90, ámbar desde 70, rojo debajo. */
export function pctTone(value: number | null): 'good' | 'warn' | 'bad' | 'none' {
  if (value === null) return 'none';
  if (value >= 90) return 'good';
  return value >= 70 ? 'warn' : 'bad';
}

const dayOf = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** «24 nov 2026, 8:05 a. m.» en la zona de la empresa. */
export function dateTimeLabel(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-NI', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function dayLabel(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-NI', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

/**
 * Aviso cuando el período empieza antes del primer registro de la persona: sus porcentajes no cubren todo el período.
 * Devuelve `null` si hay datos desde el primer día.
 */
export function coverageNotice(person: Pick<CompliancePerson, 'firstRecordAt' | 'name'>, report: Pick<ComplianceReport, 'from' | 'to' | 'timeZone'>): string | null {
  if (!person.firstRecordAt) return `${person.name} no tiene registros propios en Actividades (no ha creado, empezado ni reportado tareas).`;
  const first = dayOf(person.firstRecordAt, report.timeZone);
  if (first <= report.from) return null;
  if (first > report.to) return `El primer registro de ${person.name} en Actividades es del ${dayLabel(person.firstRecordAt, report.timeZone)}, después de este período.`;
  return `El primer registro de ${person.name} en Actividades es del ${dayLabel(person.firstRecordAt, report.timeZone)}: antes de esa fecha no hay datos de lo que hacía.`;
}

export function groupByOutcome<T extends { outcome: ComplianceOutcome }>(tasks: T[]): Array<{ outcome: ComplianceOutcome; tasks: T[] }> {
  return OUTCOME_ORDER.map((outcome) => ({ outcome, tasks: tasks.filter((task) => task.outcome === outcome) })).filter((group) => group.tasks.length > 0);
}

/** Filas para Excel: una hoja con el resumen por persona y otra con cada tarea. */
export function complianceRows(report: ComplianceReport) {
  const summary = report.people.map((person) => ({
    Persona: person.name,
    'Cumplimiento %': person.compliancePct ?? '',
    'En tiempo y forma %': person.inTimeAndFormPct ?? '',
    'Tareas que cuentan': person.measured,
    'En tiempo y forma': person.onTime,
    'Con devoluciones': person.onTimeReturned,
    Tarde: person.late,
    'Sin entregar': person.missing,
    Arrastradas: person.carried,
    'Sin fecha límite': person.noDeadline,
    'En pausa': person.paused,
    'Sin vencer': person.notDue,
    'Primer registro': person.firstRecordAt ? dayLabel(person.firstRecordAt, report.timeZone) : 'Sin registros',
  }));
  const detail = report.people.flatMap((person) => person.tasks.map((task) => ({
    Persona: person.name,
    Tarea: task.title,
    Resultado: OUTCOME_INFO[task.outcome].label,
    'Fecha límite': task.dueDate ? dateTimeLabel(task.dueDate, report.timeZone) : 'Sin fecha',
    Entregada: task.deliveredAt ? dateTimeLabel(task.deliveredAt, report.timeZone) : '',
    'Vale %': task.credit ?? '',
    'Devoluciones por error': task.errorReturns,
    'Días de atraso': task.daysLate,
  })));
  return { summary, detail };
}
