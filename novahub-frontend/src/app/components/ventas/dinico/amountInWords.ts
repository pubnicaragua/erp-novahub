// Monto en letras para el recibo oficial de caja: «Un mil doscientos córdobas con 50/100».

const UNITS = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function belowThousand(value: number): string {
  if (value === 100) return 'cien';
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const tail = rest < 30 ? UNITS[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? ` y ${UNITS[rest % 10]}` : ''}`;
  return [HUNDREDS[hundreds], tail].filter(Boolean).join(' ');
}

/** «uno» se apocopa antes de «mil», «millones» y del nombre de la moneda. */
const shorten = (words: string) => words.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

export function integerInWords(value: number): string {
  if (value === 0) return 'cero';
  const millions = Math.floor(value / 1_000_000);
  const thousands = Math.floor((value % 1_000_000) / 1000);
  const rest = value % 1000;
  return [
    millions ? (millions === 1 ? 'un millón' : `${shorten(integerInWords(millions))} millones`) : '',
    thousands ? (thousands === 1 ? 'un mil' : `${shorten(belowThousand(thousands))} mil`) : '',
    belowThousand(rest),
  ].filter(Boolean).join(' ');
}

export function amountInWords(amount: number, currency: string): string {
  const cents = Math.round(Math.abs(Number(amount) || 0) * 100);
  const whole = Math.floor(cents / 100);
  const dollars = String(currency).toUpperCase() === 'USD';
  const noun = whole === 1 ? (dollars ? 'dólar' : 'córdoba') : (dollars ? 'dólares' : 'córdobas');
  // «un millón de córdobas», pero «un millón quinientos mil córdobas»
  const of = whole >= 1_000_000 && whole % 1_000_000 === 0 ? 'de ' : '';
  const words = `${shorten(integerInWords(whole))} ${of}${noun} con ${String(cents % 100).padStart(2, '0')}/100`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
