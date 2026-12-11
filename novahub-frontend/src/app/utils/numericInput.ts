const DEFAULT_MAX_FRACTION_DIGITS = 10;

/** Parses user-entered numbers that use commas for grouping and a period for decimals. */
export function parseGroupedNumericInput(
  value: unknown,
  maxFractionDigits = DEFAULT_MAX_FRACTION_DIGITS,
): string | null {
  const raw = String(value ?? '').trim();
  if (raw === '' || raw === '-') return raw;

  const match = raw.match(/^(-?)(.*)$/);
  if (!match) return null;

  const sign = match[1];
  const unsigned = match[2];
  const parts = unsigned.split('.');
  if (parts.length > 2) return null;

  let integerPart = parts[0];
  const hasDecimal = parts.length === 2;
  const fractionPart = parts[1] ?? '';

  if (integerPart.includes(',')) {
    if (!/^\d{1,3}(,\d{3})+$/.test(integerPart)) return null;
    integerPart = integerPart.replace(/,/g, '');
  } else if (!/^\d*$/.test(integerPart)) {
    return null;
  }

  if (!/^\d*$/.test(fractionPart)) return null;
  if (!integerPart && hasDecimal) integerPart = '0';

  const fractionLimit = Math.max(0, Math.trunc(maxFractionDigits));
  if (fractionLimit === 0 && hasDecimal) return null;
  if (fractionPart.length > fractionLimit) return null;
  const normalizedFraction = fractionPart.slice(0, fractionLimit);
  return `${sign}${integerPart}${hasDecimal ? `.${normalizedFraction}` : ''}`;
}

/** Regroups the integer after a keystroke moves the commas already on screen. */
export function parseGroupedNumericEdit(
  value: string,
  maxFractionDigits: number,
  regroup: boolean,
): string | null {
  if (!regroup) return parseGroupedNumericInput(value, maxFractionDigits);

  const decimalPoint = value.indexOf('.');
  const integerEnd = decimalPoint === -1 ? value.length : decimalPoint;
  const integer = value.slice(0, integerEnd).replace(/,/g, '');
  return parseGroupedNumericInput(integer + value.slice(integerEnd), maxFractionDigits);
}

/** Adds grouping separators while preserving an unfinished decimal point during editing. */
export function formatGroupedNumericInput(
  value: unknown,
  maxFractionDigits = DEFAULT_MAX_FRACTION_DIGITS,
  minimumFractionDigits = 0,
): string {
  const normalized = parseGroupedNumericInput(value, maxFractionDigits);
  if (normalized === null || normalized === '' || normalized === '-') return String(value ?? '');

  const sign = normalized.startsWith('-') ? '-' : '';
  const unsigned = sign ? normalized.slice(1) : normalized;
  const [integerPart, fractionPart] = unsigned.split('.');
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const minimumDigits = Math.min(
    Math.max(0, Math.trunc(minimumFractionDigits)),
    Math.max(0, Math.trunc(maxFractionDigits)),
  );

  if (fractionPart === undefined) return `${sign}${groupedInteger}`;
  const paddedFraction = fractionPart.padEnd(minimumDigits, '0');
  return `${sign}${groupedInteger}.${paddedFraction}`;
}

/** Places the caret after the same meaningful characters after grouping separators are inserted. */
export function getGroupedNumericCaretPosition(formattedValue: string, meaningfulCharacters: number): number {
  if (meaningfulCharacters <= 0) return 0;

  let seen = 0;
  for (let index = 0; index < formattedValue.length; index += 1) {
    if (formattedValue[index] !== ',') seen += 1;
    if (seen >= meaningfulCharacters) return index + 1;
  }

  return formattedValue.length;
}
