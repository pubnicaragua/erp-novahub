// Cálculos puros del editor «Corregir asiento»: sin pantalla ni red, para poder probarlos.
export interface CorrectionRow { accountId: string; debit: string; credit: string }

export const toNumber = (value: string) => (value.trim() === '' ? 0 : Number(value));

/** Totales, diferencia y si el asiento corregido se puede guardar. */
export function summarizeCorrection(rows: CorrectionRow[]) {
  const safe = (value: string) => (Number.isFinite(toNumber(value)) ? toNumber(value) : 0);
  const debit = rows.reduce((sum, row) => sum + safe(row.debit), 0);
  const credit = rows.reduce((sum, row) => sum + safe(row.credit), 0);
  const difference = Math.round((debit - credit) * 100) / 100;
  const everyLineValid = rows.length >= 2 && rows.every((row) => {
    const d = toNumber(row.debit);
    const c = toNumber(row.credit);
    return Boolean(row.accountId) && Number.isFinite(d) && Number.isFinite(c) && d >= 0 && c >= 0 && (d > 0) !== (c > 0);
  });
  return { debit, credit, difference, balanced: difference === 0 && debit > 0, everyLineValid };
}
