import assert from 'node:assert/strict';
import * as numericInput from '../src/app/utils/numericInput.ts';

const { formatGroupedNumericInput, getGroupedNumericCaretPosition, parseGroupedNumericInput, parseGroupedNumericEdit } = numericInput;

assert.equal(formatGroupedNumericInput('1234567.89'), '1,234,567.89');
assert.equal(formatGroupedNumericInput('-1234'), '-1,234');
assert.equal(formatGroupedNumericInput('1234.'), '1,234.');
assert.equal(formatGroupedNumericInput('1234.5', 4, 4), '1,234.5000');

assert.equal(parseGroupedNumericInput('1,234.56', 2), '1234.56');
assert.equal(parseGroupedNumericInput('1234.', 2), '1234.');
assert.equal(parseGroupedNumericInput('0.1234567', 6), null);
assert.equal(parseGroupedNumericInput('-1,234.5', 4), '-1234.5');
assert.equal(parseGroupedNumericInput('1,234.5', 0), null);
assert.equal(parseGroupedNumericInput('1,23', 2), null);
assert.equal(getGroupedNumericCaretPosition('1,234', 4), 5);
assert.equal(getGroupedNumericCaretPosition('1,234.5', 6), 7);

let displayedAmount = '';
for (const digit of '3000000.50') {
  const parsed = parseGroupedNumericEdit(displayedAmount + digit, 2, true);
  assert.notEqual(parsed, null);
  displayedAmount = formatGroupedNumericInput(parsed, 2);
}
assert.equal(displayedAmount, '3,000,000.50');
assert.equal(parseGroupedNumericEdit('3,000,000.50', 2, false), '3000000.50');
assert.equal(parseGroupedNumericEdit('3,000000', 2, false), null);
assert.equal(parseGroupedNumericEdit('1,9234.56', 2, true), '19234.56');
assert.equal(parseGroupedNumericEdit('1,24.56', 2, true), '124.56');
assert.equal(parseGroupedNumericEdit('1,234.5,6', 2, true), null);
assert.equal(parseGroupedNumericEdit('1,234.567', 2, true), null);

console.log('Agrupación, edición y precisión numérica verificadas.');
