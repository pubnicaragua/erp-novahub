// Cheque de DINICO con su talonario de concepto. Se dibuja en milímetros sobre un lienzo de 241 × 152 mm.
// El color y el logo dependen del banco de la cuenta: BAC rojo, Lafise azul morado, Banpro celeste.
import { amountInWords } from '../../ventas/dinico/amountInWords';
import { at, escapeHtml, formatNumber, label, line, rect, shortDate, splitDate, symbol, value, type Box } from '../../ventas/dinico/officialForms';

export type BankKey = 'BAC' | 'LAFISE' | 'BANPRO' | 'OTRO';

export interface CheckFormData {
  number: string;
  payee: string;
  amount: number;
  currency: string;
  /** AAAA-MM-DD */
  date: string;
  place: string;
  bank: { key: BankKey; name: string; account: string };
  concept: string;
  /** Líneas del asiento del pago: código y nombre de la cuenta del plan, debe y haber. */
  lines: Array<{ code: string; description: string; debit: number; credit: number }>;
}

export const BANK_STYLES: Record<BankKey, { tint: string; ink: string }> = {
  BAC: { tint: '#fbe4e6', ink: '#d8232a' },
  LAFISE: { tint: '#e4e6f7', ink: '#4b4f9b' },
  BANPRO: { tint: '#dff0f9', ink: '#2c8cc2' },
  OTRO: { tint: '#eeeeee', ink: '#555555' },
};

export function bankKeyOf(name: string): BankKey {
  const text = String(name || '').toLowerCase();
  if (/\bbac\b|america central/.test(text)) return 'BAC';
  if (/lafise|bancentro/.test(text)) return 'LAFISE';
  if (/banpro|promerica/.test(text)) return 'BANPRO';
  return 'OTRO';
}

const MAX_LINES = 4;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Corta el monto en letras en dos renglones sin partir palabras. */
function splitWords(text: string, max = 64): [string, string] {
  if (text.length <= max) return [text, ''];
  const cut = text.lastIndexOf(' ', max);
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/** El párrafo del concepto admite hasta 6 renglones: si es largo se reduce la letra para que quepa entero. */
export function conceptFontSize(text: string, widthMm = 212, heightMm = 19.5, maxLines = 6) {
  const length = String(text || '').trim().length;
  for (const size of [9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5]) {
    const charsPerLine = widthMm / (size * 0.19);
    const lines = Math.ceil(length / charsPerLine);
    if (lines <= maxLines && lines * size * 0.3528 * 1.15 <= heightMm) return size;
  }
  return 5;
}

const panel = (x: number, y: number, w: number, h: number, fill: string, stroke: string, radius = 3) =>
  `<div style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;border:0.25mm solid ${stroke};background:${fill};border-radius:${radius}mm"></div>`;
const tinted = (box: Box, text: string, color: string) => at(box, escapeHtml(text), `color:${color};`);

export function buildCheckPages(data: CheckFormData, full: boolean, bankLogo: string, dinicoLogo: string): string[] {
  const style = BANK_STYLES[data.bank.key];
  const date = splitDate(data.date);
  const [words1, words2] = splitWords(amountInWords(data.amount, data.currency));
  const lines = data.lines.slice(0, MAX_LINES);
  const totalDebit = data.lines.reduce((sum, row) => sum + row.debit, 0);
  const totalCredit = data.lines.reduce((sum, row) => sum + row.credit, 0);
  let fixed = '';
  if (full) {
    const ink = style.ink;
    fixed = panel(8, 6, 225, 90, style.tint, ink) + panel(8, 98, 225, 53, style.tint, ink)
      + `<img src="${dinicoLogo}" alt="DINICO" style="left:12mm;top:9mm;width:42mm">`
      + tinted({ x: 12, y: 22.5, w: 42, size: 7, align: 'center' }, 'Energía en movimiento', '#333')
      + label({ x: 80, y: 13, w: 60, size: 12, bold: true, align: 'center' }, 'DINICO, S. A.')
      + tinted({ x: 160, y: 9, size: 8, bold: true }, 'CHEQUE No.', ink) + tinted({ x: 187, y: 9, w: 42, size: 11, bold: true }, data.number, '#b42318')
      + tinted({ x: 142, y: 26, size: 6.5, bold: true }, 'LUGAR Y FECHA', ink) + line(166, 30.5, 60)
      + ['DIA', 'MES', 'AÑO'].map((text, i) => tinted({ x: 184 + i * 14, y: 32, w: 12, size: 5.5, align: 'center' }, text, ink)).join('')
      + tinted({ x: 12, y: 35, size: 6, bold: true }, 'PAGUESE A', ink) + tinted({ x: 12, y: 38, size: 6, bold: true }, 'LA ORDEN DE:', ink) + line(36, 42, 190)
      + tinted({ x: 12, y: 47, size: 6, bold: true }, 'LA SUMA DE:', ink) + line(36, 52, 150) + line(36, 58, 150)
      + tinted({ x: 190, y: 49, size: 8, bold: true }, 'C$', ink) + rect(197, 46, 30, 8, 1.5) + tinted({ x: 197, y: 55.5, w: 30, size: 5.5, align: 'center' }, 'CÓRDOBAS', ink)
      + (bankLogo ? `<img src="${bankLogo}" alt="${escapeHtml(data.bank.name)}" style="left:12mm;top:62mm;width:26mm">` : tinted({ x: 12, y: 64, size: 10, bold: true }, data.bank.name, ink))
      + tinted({ x: 12, y: 78, size: 5.5 }, `CUENTA No. ${data.bank.account}`, '#333')
      + line(30, 86, 58) + line(118, 86, 58) + tinted({ x: 30, y: 87, w: 58, size: 6, align: 'center' }, 'FIRMA AUTORIZADA', ink) + tinted({ x: 118, y: 87, w: 58, size: 6, align: 'center' }, 'FIRMA AUTORIZADA', ink)
      + tinted({ x: 12, y: 99.6, size: 6.5, bold: true }, 'CONCEPTO DE PAGO', ink)
      + line(8, 123.5, 225) + tinted({ x: 12, y: 124.3, w: 28, size: 6, bold: true, align: 'center' }, 'CÓDIGO', ink) + tinted({ x: 40, y: 124.3, w: 110, size: 6, bold: true, align: 'center' }, 'DESCRIPCIÓN', ink)
      + tinted({ x: 150, y: 124.3, w: 40, size: 6, bold: true, align: 'center' }, 'DEBE', ink) + tinted({ x: 190, y: 124.3, w: 40, size: 6, bold: true, align: 'center' }, 'HABER', ink)
      + [40, 150, 190].map((x) => `<div style="left:${x}mm;top:123.5mm;height:27mm;border-left:0.25mm solid ${ink}"></div>`).join('')
      + tinted({ x: 12, y: 145.4, w: 135, size: 6, bold: true, align: 'right' }, 'TOTAL', ink);
  }
  const size = conceptFontSize(data.concept);
  const body = (full ? at({ x: 205, y: 99.6, w: 24, size: 9, bold: true, align: 'right' }, escapeHtml(data.number), 'color:#b42318;') : '')
    + value({ x: 167, y: 27.5, w: 17, size: 7.5 }, data.place)
    + value({ x: 184, y: 27.5, w: 12, size: 8.5, align: 'center' }, date.day) + value({ x: 198, y: 27.5, w: 12, size: 8.5, align: 'center' }, date.month) + value({ x: 212, y: 27.5, w: 14, size: 8.5, align: 'center' }, date.year)
    + value({ x: 38, y: 38.6, w: 186, size: 10 }, data.payee)
    + value({ x: 38, y: 48, w: 148, size: 8.5 }, words1) + value({ x: 38, y: 54, w: 148, size: 8.5 }, words2)
    + at({ x: 197, y: 47, w: 28, size: 10, bold: true, align: 'right' }, escapeHtml(formatNumber(data.amount)))
    + at({ x: 14, y: 103.6, w: 212, h: 19.5, size, wrap: true }, escapeHtml(data.concept), 'line-height:1.15;overflow:hidden;')
    + lines.map((row, i) => {
      const y = 128.4 + i * 4;
      return value({ x: 12, y, w: 27, size: 7.5 }, row.code)
        + at({ x: 42, y, w: 106, size: 7.5 }, escapeHtml(row.description), 'overflow:hidden;text-overflow:ellipsis;')
        + value({ x: 150, y, w: 38, size: 7.5, align: 'right' }, row.debit ? formatNumber(row.debit) : '')
        + value({ x: 190, y, w: 38, size: 7.5, align: 'right' }, row.credit ? formatNumber(row.credit) : '');
    }).join('')
    + at({ x: 150, y: 145.4, w: 38, size: 7.5, bold: true, align: 'right' }, escapeHtml(formatNumber(totalDebit)))
    + at({ x: 190, y: 145.4, w: 38, size: 7.5, bold: true, align: 'right' }, escapeHtml(formatNumber(totalCredit)));
  return [fixed + body];
}

/** Cheque preimpreso en hoja Carta vertical (216 × 279 mm): cheque arriba, concepto en medio y cuadro de cuentas. Posiciones medidas sobre el PDF «CHEQUE FORMATO» que genera el otro sistema de DINICO. */
export const CHECK_PORTRAIT = { width: 216, height: 279 };
const PORTRAIT_ROWS = 18;
export function buildCheckPortrait(data: CheckFormData, shift: Record<string, { x?: number; y?: number }> = {}): string[] {
  const date = splitDate(data.date);
  const words = `** ${amountInWords(data.amount, data.currency).toUpperCase()} **`;
  const rows = data.lines.slice(0, PORTRAIT_ROWS);
  const totalDebit = data.lines.reduce((sum, row) => sum + row.debit, 0);
  const totalCredit = data.lines.reduce((sum, row) => sum + row.credit, 0);
  const size = conceptFontSize(data.concept, 190, 20, 6);
  const step = 4.9;
  const firstY = 126.7;
  const lastY = firstY + Math.max(rows.length - 1, 0) * step;
  // Cada dato pertenece a una parte que se puede mover: se le suma su corrimiento y se marca para arrastrarla.
  const x = (part: string, mm: number) => mm + (Number(shift[part]?.x) || 0);
  const y = (part: string, mm: number) => mm + (Number(shift[part]?.y) || 0);
  const tag = (part: string, html: string) => html.replace('<div ', `<div data-part="${part}" `);
  const text = (part: string, box: Box, content: unknown) => tag(part, value({ ...box, x: x(part, box.x), y: y(part, box.y) }, content));
  const block = (part: string, box: Box, html: string, extra = '') => tag(part, at({ ...box, x: x(part, box.x), y: y(part, box.y) }, html, extra));
  const underline = (left: number, w: number) => `<div data-part="accounts" style="left:${x('accounts', left)}mm;top:${y('accounts', lastY + 6.4)}mm;width:${w}mm;border-top:0.25mm solid #222"></div>`;
  return [
    text('date', { x: 121.5, y: 17.4, w: 26, size: 8 }, data.place)
    + text('date', { x: 152, y: 17.4, w: 9.6, size: 8.5, align: 'center' }, String(Number(date.day) || date.day)) + text('date', { x: 169, y: 17.4, w: 9, size: 8.5, align: 'center' }, String(Number(date.month) || date.month)) + text('date', { x: 180, y: 17.4, w: 10, size: 8.5, align: 'center' }, String(date.year).slice(-2))
    + text('payee', { x: 40.9, y: 27.3, w: 105, size: 10.5 }, data.payee)
    + block('amount', { x: 150, y: 30.3, w: 31, size: 10.5, align: 'right' }, escapeHtml(formatNumber(data.amount)))
    + text('words', { x: 28, y: 35.9, w: 165, size: 8.5 }, words)
    + block('concept', { x: 10.9, y: 92, w: 190, h: 20, size, wrap: true }, escapeHtml(data.concept), 'line-height:1.15;overflow:hidden;')
    + text('bank', { x: 25.9, y: 106.8, w: 50, size: 8 }, data.number) + text('bank', { x: 81.8, y: 106.8, w: 100, size: 8 }, `${data.bank.name} ${data.bank.account}`)
    + rows.map((row, i) => {
      const top = firstY + i * step;
      return text('accounts', { x: 8.5, y: top, w: 36, size: 9 }, row.code)
        + block('accounts', { x: 45.3, y: top, w: 89, size: 9 }, escapeHtml(row.description), 'overflow:hidden;text-overflow:ellipsis;')
        + text('accounts', { x: 135, y: top, w: 29.3, size: 9, align: 'right' }, formatNumber(row.debit))
        + text('accounts', { x: 168, y: top, w: 24.2, size: 9, align: 'right' }, formatNumber(row.credit));
    }).join('')
    + underline(138, 26.3) + underline(168, 24.2)
    + block('accounts', { x: 135, y: lastY + 7.4, w: 29.3, size: 9, bold: true, align: 'right' }, escapeHtml(formatNumber(totalDebit)))
    + block('accounts', { x: 168, y: lastY + 7.4, w: 24.2, size: 9, bold: true, align: 'right' }, escapeHtml(formatNumber(totalCredit))),
  ];
}

/** Diseño completo del cheque en media carta vertical: cheque, concepto, cuadro de cuentas, firmas, preparado/revisado/aprobado y datos de quien recibe. No sirve para cobrar (falta la línea magnética del banco). */
export function buildCheckFullPortrait(data: CheckFormData, bankLogo: string, dinicoLogo: string, shift: Record<string, { x?: number; y?: number }> = {}): string[] {
  const { tint, ink } = BANK_STYLES[data.bank.key];
  const box = (x: number, y: number, w: number, h: number, radius = 0) => panel(x, y, w, h, 'transparent', ink, radius);
  const hline = (x: number, y: number, w: number) => `<div style="left:${x}mm;top:${y}mm;width:${w}mm;border-top:0.25mm solid ${ink}"></div>`;
  const vline = (x: number, y: number, h: number) => `<div style="left:${x}mm;top:${y}mm;height:${h}mm;border-left:0.25mm solid ${ink}"></div>`;
  const small = (x: number, y: number, w: number, text: string, extra: Partial<Box> = {}) => tinted({ x, y, w, size: 4.2, align: 'center', ...extra }, text, ink);
  const logoImg = (src: string, x: number, y: number, w: number) => (src ? `<img src="${src}" alt="" style="left:${x}mm;top:${y}mm;width:${w}mm">` : '');
  const design = [
    // Cheque
    panel(1, 1.5, 138, 46, tint, ink, 3),
    logoImg(dinicoLogo, 4, 3, 24), small(4, 11.2, 24, 'Energía en movimiento', { size: 3.6 }),
    label({ x: 34, y: 8.5, w: 40, size: 8, bold: true, align: 'center' }, 'DINICO, S. A.'),
    tinted({ x: 84, y: 5.2, size: 5.5, bold: true }, 'CHEQUE No.', ink), tinted({ x: 100, y: 4.8, w: 30, size: 8, bold: true }, data.number, '#b42318'),
    tinted({ x: 66, y: 11, size: 4.5, bold: true }, 'LUGAR Y FECHA', ink), hline(66, 18.3, 62),
    small(97, 18.9, 8, 'DIA'), small(106, 18.9, 8, 'MES'), small(115, 18.9, 12, 'AÑO'),
    tinted({ x: 6, y: 21, size: 4.2, bold: true }, 'PAGUESE A', ink), tinted({ x: 6, y: 23.2, size: 4.2, bold: true }, 'LA ORDEN DE:', ink), hline(22, 24.6, 106),
    tinted({ x: 6, y: 28, size: 4.2, bold: true }, 'LA SUMA DE:', ink), hline(22, 30.3, 74), hline(22, 34.3, 74),
    tinted({ x: 90, y: 21.8, size: 6, bold: true }, 'C$', ink), box(98, 20.8, 28, 6.4, 1.2), small(98, 27.6, 28, 'CÓRDOBAS'),
    logoImg(bankLogo, 6, 34, 14), bankLogo ? '' : tinted({ x: 6, y: 36, size: 7, bold: true }, data.bank.name, ink),
    tinted({ x: 6, y: 41.5, size: 3.6 }, `CUENTA No. ${data.bank.account}`, '#333'),
    hline(28, 42, 40), hline(74, 42, 40), small(28, 42.6, 40, 'FIRMA AUTORIZADA'), small(74, 42.6, 40, 'FIRMA AUTORIZADA'),
    // Concepto
    panel(1, 50, 138, 40, tint, ink, 3),
    tinted({ x: 4, y: 51, size: 4.8, bold: true }, 'CONCEPTO DE PAGO', ink), tinted({ x: 105, y: 54.5, w: 30, size: 8, bold: true, align: 'right' }, data.number, '#b42318'),
    logoImg(bankLogo, 4, 54, 14),
    // Cuadro de cuentas
    box(1, 91, 139, 69), hline(1, 95.5, 139), vline(27.9, 91, 69), vline(94, 91, 69), vline(117.6, 91, 69),
    small(1, 92.4, 26.9, 'CÓDIGO', { bold: true }), small(27.9, 92.4, 66.1, 'DESCRIPCIÓN', { bold: true }), small(94, 92.4, 23.6, 'DEBE', { bold: true }), small(117.6, 92.4, 21.4, 'HABER', { bold: true }),
    logoImg(dinicoLogo, 30, 108, 82).replace('style="', 'style="opacity:0.16;'),
    hline(1, 153, 139), tinted({ x: 60, y: 155.4, w: 34, size: 5, bold: true, align: 'right' }, 'TOTAL', ink),
    // Firmas y recibido
    box(1, 162, 46, 9), box(47, 162, 46, 9), box(93, 162, 47, 9),
    small(1, 168, 46, 'FIRMA AUTORIZADA'), small(47, 168, 46, 'FIRMA AUTORIZADA'), small(93, 168, 47, 'FIRMA AUTORIZADA'),
    box(1, 172, 46, 9), box(47, 172, 46, 9), box(93, 172, 47, 9),
    small(1, 178, 46, 'PREPARADO'), small(47, 178, 46, 'REVISADO'), small(93, 178, 47, 'APROBADO'),
    label({ x: 1, y: 184, w: 139, size: 6, bold: true, align: 'center' }, 'DATOS DE LA PERSONA QUE RECIBE EL CHEQUE'),
    box(1, 189, 50, 11), box(51, 189, 44, 11), box(95, 189, 27, 11), box(122, 189, 18, 11),
    small(1, 197, 50, 'NOMBRE'), small(51, 197, 44, 'IDENTIFICACIÓN'), small(95, 197, 27, 'RECIBÍ CONFORME'), small(122, 197, 18, 'FECHA'),
  ].join('');
  const [data1] = buildCheckPortrait(data, shift);
  // El diseño se dibujó sobre 140 × 216 mm; se estira a la hoja Carta y los datos van encima con sus medidas reales.
  const fit = `<style>.fx > * { position: absolute; white-space: nowrap; line-height: 1.15; }</style><div class="fx" style="left:0;top:0;width:140mm;height:216mm;transform:scale(${(CHECK_PORTRAIT.width / 140).toFixed(4)},${(CHECK_PORTRAIT.height / 216).toFixed(4)});transform-origin:top left">${design}</div>`;
  return [fit + data1];
}

export const CHECK_DEFAULTS = { widthMm: 241, heightMm: 152, rotate180: false, rotation: 0 as const, pageHeightMm: undefined };
export { MONTHS, shortDate, symbol };
