import { getCurrencyDecimalPlaces } from './currency';
import { parseGroupedNumericInput } from './numericInput';

/**
 * Normaliza valores decimales usados en inputs financieros sin permitir más
 * precisión de la que puede presentar el formulario.
 *
 * Se conserva el punto final durante la edición (por ejemplo, `12.`), pero
 * se recorta cualquier dígito posterior al límite configurado.
 */
export function normalizeDecimalInput(value: unknown, decimals = getCurrencyDecimalPlaces()): string {
  return parseGroupedNumericInput(value, decimals) ?? '';
}

export function formatDecimalInput(value: unknown, decimals = getCurrencyDecimalPlaces()): string {
  if (value === '' || value === null || value === undefined) return '';
  return normalizeDecimalInput(value, decimals);
}
