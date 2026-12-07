export type CustomerLoanInstallmentSuggestion = {
  remainingAmount?: number | string | null;
} | null | undefined;

export function suggestCustomerLoanPayment(balanceValue: number | string | null | undefined, nextInstallment?: CustomerLoanInstallmentSuggestion) {
  const parsedBalance = Number(balanceValue);
  const balance = Number.isFinite(parsedBalance) ? Math.max(0, parsedBalance) : 0;
  const parsedInstallment = Number(nextInstallment?.remainingAmount);
  const installment = Number.isFinite(parsedInstallment) ? Math.max(0, parsedInstallment) : 0;
  return installment > 0 ? Math.min(balance, installment) : balance;
}

export function isCustomerLoanPartialPayment(balanceValue: number | string | null | undefined, paymentValue: number | string | null | undefined) {
  const balance = Number(balanceValue);
  const payment = Number(paymentValue);
  return Number.isFinite(balance) && Number.isFinite(payment) && balance - payment > 0.01;
}
