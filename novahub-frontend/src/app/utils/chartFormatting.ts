/** Compacta números para que los ejes y etiquetas de los gráficos no se partan en varias líneas. */
export function formatCompactChartValue(value: unknown, currencySymbol = ''): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return `${currencySymbol}0`;

  const absolute = Math.abs(amount);
  const divisor = absolute >= 1_000_000_000 ? 1_000_000_000
    : absolute >= 1_000_000 ? 1_000_000
      : absolute >= 1_000 ? 1_000
        : 1;
  const suffix = divisor === 1_000_000_000 ? 'B' : divisor === 1_000_000 ? 'M' : divisor === 1_000 ? 'k' : '';
  const scaled = amount / divisor;
  const formatted = new Intl.NumberFormat('es-NI', {
    maximumFractionDigits: Math.abs(scaled) >= 100 ? 0 : 1,
  }).format(scaled);

  return `${currencySymbol}${formatted}${suffix}`;
}
