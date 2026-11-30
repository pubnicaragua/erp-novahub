import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeneralBalancePaymentPayload, isValidGeneralBalancePaymentAmount } from '../src/app/components/ventas/salesGeneralBalancePayment.ts';

test('general balance payments allow partial amounts but reject zero and amounts above the debt', () => {
  assert.equal(isValidGeneralBalancePaymentAmount(125, 500), true);
  assert.equal(isValidGeneralBalancePaymentAmount(500, 500), true);
  assert.equal(isValidGeneralBalancePaymentAmount(0, 500), false);
  assert.equal(isValidGeneralBalancePaymentAmount(501, 500), false);
});

test('general balance payment payload identifies the imported balance and preserves payment details', () => {
  assert.deepEqual(buildGeneralBalancePaymentPayload({
    customerId: 'customer-1',
    amount: 125,
    currency: 'NIO',
    exchangeRate: 1,
    method: 'TRANSFER',
    reference: '  TRX-100  ',
    bankAccountId: 'bank-1',
    date: new Date('2026-11-30T12:00:00.000Z'),
    notes: 'Abono registrado desde punto de Fuerza Comercial',
  }), {
    customerId: 'customer-1',
    balanceApplicationType: 'GENERAL_BALANCE',
    amount: 125,
    currency: 'NIO',
    exchangeRate: 1,
    method: 'TRANSFER',
    reference: 'TRX-100',
    bankAccountId: 'bank-1',
    date: '2026-11-30T12:00:00.000Z',
    notes: 'Abono registrado desde punto de Fuerza Comercial',
  });
});
