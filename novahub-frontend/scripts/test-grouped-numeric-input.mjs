import assert from 'node:assert/strict';
import { formatGroupedNumericInput, getGroupedNumericCaretPosition, parseGroupedNumericInput } from '../src/app/utils/numericInput.ts';

assert.equal(formatGroupedNumericInput('1234567.89'), '1,234,567.89');
assert.equal(formatGroupedNumericInput('-1234'), '-1,234');
assert.equal(formatGroupedNumericInput('1234.'), '1,234.');
assert.equal(formatGroupedNumericInput('1234.5', 4, 4), '1,234.5000');

assert.equal(parseGroupedNumericInput('1,234.56', 2), '1234.56');
assert.equal(parseGroupedNumericInput('1234.', 2), '1234.');
assert.equal(parseGroupedNumericInput('0.1234567', 6), '0.123456');
assert.equal(parseGroupedNumericInput('-1,234.5', 4), '-1234.5');
assert.equal(parseGroupedNumericInput('1,234.5', 0), null);
assert.equal(parseGroupedNumericInput('1,23', 2), null);
assert.equal(getGroupedNumericCaretPosition('1,234', 4), 5);
assert.equal(getGroupedNumericCaretPosition('1,234.5', 6), 7);

console.log('Agrupación numérica: 12 aserciones correctas.');
