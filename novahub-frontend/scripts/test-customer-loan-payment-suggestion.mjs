import test from 'node:test';
import assert from 'node:assert/strict';
import { isCustomerLoanPartialPayment, suggestCustomerLoanPayment } from '../src/app/utils/customerLoanPayment.ts';

test('suggests the next installment while keeping the amount within the loan balance', () => {
  assert.equal(suggestCustomerLoanPayment(900, { remainingAmount: 300 }), 300);
  assert.equal(suggestCustomerLoanPayment(200, { remainingAmount: 300 }), 200);
});

test('falls back to the full balance when there is no pending installment', () => {
  assert.equal(suggestCustomerLoanPayment(900, null), 900);
  assert.equal(suggestCustomerLoanPayment(0, { remainingAmount: 300 }), 0);
});

test('recognizes a suggested installment as a partial payment when balance remains', () => {
  assert.equal(isCustomerLoanPartialPayment(900, 300), true);
  assert.equal(isCustomerLoanPartialPayment(300, 300), false);
});
