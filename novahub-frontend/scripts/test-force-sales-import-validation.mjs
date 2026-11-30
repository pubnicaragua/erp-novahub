import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getForceSalesImportErrorMessages,
  validateNicaraguanCustomerTaxId,
} from '../src/app/utils/forceSalesPortfolioImportValidation.ts';

test('rejects a non-formatted Nicaraguan tax ID but permits an empty optional one', () => {
  assert.equal(
    validateNicaraguanCustomerTaxId('NI', 'TEST-NI-001'),
    'Cédula inválida: usa el formato 001-010190-1000A o deja el campo vacío.',
  );
  assert.equal(validateNicaraguanCustomerTaxId('NI', '001-010190-1000A'), null);
  assert.equal(validateNicaraguanCustomerTaxId('NI', ''), null);
  assert.equal(validateNicaraguanCustomerTaxId('US', 'TEST-NI-001'), null);
});

test('shows row-level errors retained in the API error data', () => {
  assert.deepEqual(
    getForceSalesImportErrorMessages({
      message: 'La carga de cartera contiene filas que deben corregirse; no se importó ningún cliente.',
      details: ['La carga de cartera contiene filas que deben corregirse; no se importó ningún cliente.'],
      data: {
        message: 'La carga de cartera contiene filas que deben corregirse; no se importó ningún cliente.',
        errors: ['Fila 2: la cédula nicaragüense debe tener el formato 001-010190-1000A.'],
      },
    }),
    ['Fila 2: la cédula nicaragüense debe tener el formato 001-010190-1000A.'],
  );
});

test('keeps compatibility with response.data errors', () => {
  assert.deepEqual(
    getForceSalesImportErrorMessages({ response: { data: { errors: ['Fila 3: falta el nombre.'] } } }),
    ['Fila 3: falta el nombre.'],
  );
});
