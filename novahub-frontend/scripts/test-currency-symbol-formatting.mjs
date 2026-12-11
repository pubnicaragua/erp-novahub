import assert from 'node:assert/strict';

const currency = await import('../src/app/utils/currency.ts');

assert.equal(typeof currency.getCurrencySymbol, 'function', 'debe resolver símbolos sin perder el código de moneda');
assert.equal(currency.getCurrencySymbol('NIO'), 'C$');
assert.equal(currency.getCurrencySymbol('COR'), 'C$');
assert.equal(currency.getCurrencySymbol('USD'), '$');
assert.equal(currency.getCurrencySymbol('EUR'), '€');
assert.equal(currency.getCurrencySymbol('GBP'), '£');
assert.equal(currency.getCurrencySymbol('CAD'), 'CA$');

assert.equal(currency.formatCurrencyAmount(1234.5, 'NIO', true, 2), 'C$ 1,234.50');
assert.equal(currency.formatCurrencyAmount(1234.5, 'USD', true, 2), '$ 1,234.50');
assert.equal(currency.formatCurrencyAmount(1234.5, 'EUR', true, 2), '€ 1,234.50');
assert.equal(currency.formatCurrencyAmount(1234.5, 'EUR', true, 4), '€ 1,234.5000');

console.log('Símbolos y formato monetario global: 11 aserciones correctas.');
