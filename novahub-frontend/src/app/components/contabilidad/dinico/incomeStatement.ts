// Estado de resultado con la plantilla de DINICO: mismas filas, notas y fórmulas que su Excel (hoja «Estado de Resultado»).
export type StatementValues = Record<string, number>;

type Row =
  | { row: number; kind: 'title'; label: string; note?: number; formula?: string }
  | { row: number; kind: 'detail'; label: string }
  | { row: number; kind: 'result'; label: string; formula: string; note?: number };

const detail = (start: number, labels: string[]): Row[] => labels.map((label, i) => ({ row: start + i, kind: 'detail', label }));

export const STATEMENT_ROWS: Row[] = [
  { row: 9, kind: 'title', label: 'INGRESOS POR VENTAS', note: 23, formula: 'SUM(D10:D12)' },
  ...detail(10, ['Ingresos por ventas gravadas', 'Ingresos por ventas exenta', 'Ingresos por ventas exoneradas']),
  { row: 14, kind: 'title', label: 'COSTO DE VENTAS', note: 24, formula: 'D15' },
  ...detail(15, ['Costos de Ventas']),
  { row: 17, kind: 'result', label: 'UTILIDAD BRUTA', formula: 'E9-E14' },
  { row: 20, kind: 'title', label: 'GASTOS' },
  { row: 21, kind: 'title', label: 'Gastos de Venta', note: 25, formula: 'SUM(D22:D33)' },
  ...detail(22, ['Gastos de Personal y Prestaciones', 'Servicios Generales', 'Gastos de Transporte', 'Seguros, Fianzas y membrecias', 'Honorarios y Servicios Profesionales', 'Gastos de Viaje y Representación', 'Impuestos y Licencias', 'Arrendamientos y Mantenimientos', 'Otros Servicios', 'Gastos de Comercialización y Publicidad', 'Depreciaciones y Amortizaciones', 'Estimación deterioro cuentas por cobrar']),
  { row: 34, kind: 'title', label: 'Gastos de Administración', note: 26, formula: 'SUM(D35:D47)' },
  ...detail(35, ['Gastos de Personal y Prestaciones', 'Servicios Generales', 'Seguros, Fianzas y membrecias', 'Gastos de Computación', 'Honorarios y Servicios Profesionales', 'Gastos de Auditoria', 'Impuestos y Licencias', 'Arrendamientos y Mantenimientos', 'Otros Servicios', 'Gastos de Telecomunicaciones', 'Gasto Materiales y Suministros Oficina', 'Donaciones y Contribuciones', 'Depreciaciones y Amortizaciones']),
  { row: 50, kind: 'title', label: 'Gastos Financieros', note: 27, formula: 'SUM(D51:D55)' },
  ...detail(51, ['Comisiones bancarias', 'Intereses Bancarios', 'Otros cargos Bancarios', 'Diferencial cambiario', 'Mantenimiento al valor']),
  { row: 57, kind: 'title', label: 'OTROS INGRESOS', note: 28, formula: 'SUM(D58:D63)' },
  ...detail(58, ['Ingresos por Intereses', 'Utilidad en venta de activo fijo', 'Ingresos por Transporte', 'Ingresos no Monetarios', 'Ingresos Miscelaneos', 'Producto Financiero']),
  { row: 65, kind: 'title', label: 'OTROS GASTOS', note: 30, formula: 'SUM(D66:D67)' },
  ...detail(66, ['Perdida en venta de activo fijo', 'Otros Gastos']),
  { row: 70, kind: 'result', label: 'UTILIDAD O PERDIDA ANTES DE IMPUESTOS', formula: 'E17-E21-E34-E50+E57-E65' },
  { row: 72, kind: 'title', label: '(-) IMPUESTO SOBRE LA RENTA' },
  { row: 75, kind: 'title', label: 'GASTOS NO DEDUCIBLES', note: 29 },
  { row: 77, kind: 'result', label: 'UTILIDAD O PERDIDA DESPUES DE IMPUESTOS', formula: 'E70-E72-E75' },
];

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** Calcula las mismas sumas que hará Excel, para mostrarlas en pantalla y guardarlas como resultado de cada fórmula. */
export function statementTotals(values: StatementValues): Record<number, number> {
  const detailAt = (row: number) => Number(values[row]) || 0;
  const sum = (from: number, to: number) => { let total = 0; for (let row = from; row <= to; row += 1) total += detailAt(row); return total; };
  const income = sum(10, 12); const cost = detailAt(15); const gross = income - cost;
  const selling = sum(22, 33); const admin = sum(35, 47); const financial = sum(51, 55); const otherIncome = sum(58, 63); const otherExpense = sum(66, 67);
  const before = gross - selling - admin - financial + otherIncome - otherExpense;
  const totals: Record<number, number> = { 9: income, 14: cost, 17: gross, 21: selling, 34: admin, 50: financial, 57: otherIncome, 65: otherExpense, 70: before, 72: detailAt(72), 75: detailAt(75), 77: before - detailAt(72) - detailAt(75) };
  return Object.fromEntries(Object.entries(totals).map(([row, value]) => [row, round(value)]));
}

const plain = (text: string) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const EXPENSE_RULES: Array<[RegExp, number, number]> = [
  // [texto de la cuenta, fila en Gastos de Venta, fila en Gastos de Administración]
  [/personal|sueldo|salario|prestacion|aguinaldo|vacacion|inss|inatec/, 22, 35],
  [/servicios? generales|energia|agua|basico/, 23, 36],
  [/transporte|flete|acarreo/, 24, 24],
  [/seguro|fianza|membrecia/, 25, 37],
  [/computacion|software|informatic/, 38, 38],
  [/honorario|profesional/, 26, 39],
  [/auditoria/, 40, 40],
  [/viaje|representacion|viatico/, 27, 27],
  [/impuesto|licencia|matricula|tasa/, 28, 41],
  [/arrendamiento|alquiler|mantenimiento|reparacion/, 29, 42],
  [/publicidad|comercializacion|propaganda/, 31, 31],
  [/telecomunicacion|telefon|internet/, 44, 44],
  [/papeleria|suministro|materiales|oficina/, 45, 45],
  [/donacion|contribucion/, 46, 46],
  [/depreciacion|amortizacion/, 32, 47],
  [/deterioro|incobrable/, 33, 33],
  [/otros servicios/, 30, 43],
];

export interface StatementAccount { name: string; amount: number; isGroup?: boolean }

/**
 * Reparte las cuentas del ERP en las filas de la plantilla según su nombre. Lo que no se reconoce cae en
 * «Ingresos Miscelaneos» u «Otros Gastos», así la utilidad cuadra siempre con el estado de resultados del sistema.
 */
export function valuesFromAccounts(income: StatementAccount[], expenses: StatementAccount[]): StatementValues {
  const values: StatementValues = {};
  const add = (row: number, amount: number) => { values[row] = round((values[row] || 0) + (Number(amount) || 0)); };
  for (const account of income.filter((item) => !item.isGroup)) {
    const name = plain(account.name);
    const row = /interes/.test(name) ? 58 : /activo fijo/.test(name) ? 59 : /transporte|flete/.test(name) ? 60 : /no monetario/.test(name) ? 61
      : /financier|diferencial|cambiario/.test(name) ? 63 : /exonerad/.test(name) ? 12 : /exent/.test(name) ? 11 : /gravad/.test(name) ? 10 : /venta|ingreso por servicio/.test(name) ? 11 : 62;
    add(row, account.amount);
  }
  for (const account of expenses.filter((item) => !item.isGroup)) {
    const name = plain(account.name);
    const bank = /comision(es)? bancaria/.test(name) ? 51 : /interes/.test(name) ? 52 : /cargos? bancario/.test(name) ? 53 : /diferencial|cambiario/.test(name) ? 54 : /mantenimiento (al|de) valor/.test(name) ? 55 : 0;
    const rule = EXPENSE_RULES.find(([pattern]) => pattern.test(name));
    const row = /^costo/.test(name) ? 15
      : /sobre la renta/.test(name) ? 72
      : /no deducible/.test(name) ? 75
      : bank || (/perdida.*activo/.test(name) ? 66 : rule ? rule[/venta/.test(name) ? 1 : 2] : 67);
    add(row, account.amount);
  }
  return values;
}

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
export function periodTitle(from: string, to: string): string {
  const [fy, fm, fd] = from.split('-'); const [ty, tm, td] = to.split('-');
  if (fy === ty && fm === tm) return `DEL ${fd} AL ${td} DE ${MONTHS[Number(fm) - 1]} ${fy}`;
  return `DEL ${fd} DE ${MONTHS[Number(fm) - 1]} ${fy} AL ${td} DE ${MONTHS[Number(tm) - 1]} ${ty}`;
}

/** Llena una hoja de ExcelJS con la plantilla: Arial cursiva, mismos anchos y fórmulas vivas. */
export function fillStatementSheet(sheet: any, values: StatementValues, from: string, to: string) {
  const totals = statementTotals(values);
  const money = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)';
  [1.6, 41.3, 5.9, 54.6, 29.7].forEach((width, i) => { sheet.getColumn(i + 1).width = width; });
  const put = (address: string, value: unknown, font: Record<string, unknown> = {}) => {
    const cell = sheet.getCell(address);
    cell.value = value;
    cell.font = { name: 'Arial', size: 11, italic: true, ...font };
    return cell;
  };
  ['DINICO, S.A.', 'ESTADO DE RESULTADO', periodTitle(from, to)].forEach((text, i) => {
    sheet.mergeCells(`B${3 + i}:E${3 + i}`);
    put(`B${3 + i}`, text, { bold: true }).alignment = { horizontal: 'center' };
  });
  put('C7', 'Nota', { bold: true, underline: true });
  for (const item of STATEMENT_ROWS) {
    const strong = item.kind !== 'detail';
    put(`B${item.row}`, item.label, { bold: strong });
    if (item.kind !== 'detail' && item.note) put(`C${item.row}`, item.note, { bold: true }).alignment = { horizontal: 'center' };
    if (item.kind === 'detail') put(`D${item.row}`, Number(values[item.row]) || 0).numFmt = money;
    else if (item.formula) put(`E${item.row}`, { formula: item.formula, result: totals[item.row] }, { bold: item.kind === 'result' }).numFmt = money;
    else if (item.row === 72 || item.row === 75) put(`E${item.row}`, Number(values[item.row]) || 0).numFmt = money;
    if (item.row === 17) for (const column of ['B', 'C', 'D', 'E']) {
      const cell = sheet.getCell(`${column}17`);
      cell.border = { top: { style: 'medium' }, bottom: { style: 'medium' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } };
    }
  }
  put('B80', 'Las notas adjuntas son parte integral de este estado de resultado');
  put('B87', '________________________'); put('D87', '____________________________');
  put('B88', 'ELABORADO POR:'); put('D88', 'AUTORIZADO POR:');
  sheet.pageSetup = { paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 1, orientation: 'portrait' };
}
