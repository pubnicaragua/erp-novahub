export type EmployeePaymentMethod = 'CASH' | 'TRANSFER' | 'CHECK' | 'OTHER';

export const employeePaymentMethodOptions: Array<{ value: EmployeePaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Efectivo' },
  { value: 'TRANSFER', label: 'Transferencia' },
  { value: 'CHECK', label: 'Cheque' },
  { value: 'OTHER', label: 'Otro' },
];

export const employeePaymentMethodLabel = (method?: string | null) => {
  const value = String(method || '').toUpperCase();
  return employeePaymentMethodOptions.find((item) => item.value === value)?.label
    || ({ CARD: 'Tarjeta', QR: 'Código QR', VOUCHER: 'Vale' } as Record<string, string>)[value]
    || 'No registrado';
};
