export function normalizePurchaseOrderQuantity(value: unknown, allowsFractions: boolean): number {
  const quantity = Number(value);
  if (!Number.isFinite(quantity)) return 1;
  return Math.max(1, allowsFractions ? quantity : Math.trunc(quantity));
}
