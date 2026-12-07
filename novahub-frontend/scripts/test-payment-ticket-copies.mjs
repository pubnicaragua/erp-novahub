import test from 'node:test';
import assert from 'node:assert/strict';
import { jsPDF } from 'jspdf';
import { appendPdfPageCopies } from '../src/app/utils/pdfPageCopies.ts';

test('duplicates the thermal ticket page to the requested copy count', () => {
  const pdf = new jsPDF({ unit: 'mm', format: [80, 140] });
  pdf.text('Comprobante de pago', 4, 8);
  const firstPage = [...pdf.internal.pages[1]];

  appendPdfPageCopies(pdf, 3);

  assert.equal(pdf.getNumberOfPages(), 3);
  assert.deepEqual(pdf.internal.pages[2], firstPage);
  assert.deepEqual(pdf.internal.pages[3], firstPage);
  assert.ok(pdf.output('arraybuffer').byteLength > 0);
});

test('always keeps one copy and clamps the requested quantity', () => {
  const pdf = new jsPDF({ unit: 'mm', format: [80, 140] });
  pdf.text('Comprobante de pago', 4, 8);

  appendPdfPageCopies(pdf, 0);
  assert.equal(pdf.getNumberOfPages(), 1);
  appendPdfPageCopies(pdf, 120);
  assert.equal(pdf.getNumberOfPages(), 99);
});
