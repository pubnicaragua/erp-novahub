export interface GeneralBalancePaymentInput {
  customerId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  method: 'CASH' | 'TRANSFER' | 'CARD' | 'CHECK';
  reference?: string;
  bankAccountId?: string;
  date: Date;
  notes?: string;
}

export function isValidGeneralBalancePaymentAmount(amount: number, balance: number): boolean {
  return Number.isFinite(amount) && Number.isFinite(balance) && amount > 0 && balance > 0 && amount <= balance + 0.01;
}

export function buildGeneralBalancePaymentPayload(input: GeneralBalancePaymentInput) {
  const reference = input.reference?.trim();
  return {
    customerId: input.customerId,
    balanceApplicationType: 'GENERAL_BALANCE' as const,
    amount: input.amount,
    currency: input.currency,
    exchangeRate: input.exchangeRate,
    method: input.method,
    ...(reference ? { reference } : {}),
    ...(input.bankAccountId ? { bankAccountId: input.bankAccountId } : {}),
    date: input.date.toISOString(),
    ...(input.notes ? { notes: input.notes } : {}),
  };
}
