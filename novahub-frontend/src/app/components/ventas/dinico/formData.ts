import type { Invoice, PaymentReceived } from '../../../types';
import { methodGroup, type InvoiceFormData, type NoteFormData, type ReceiptFormData } from './officialForms';

const dateOnly = (value: unknown) => String(value || '').slice(0, 10);

/** Las líneas no guardan unidad de medida: el combustible se factura en galones y es lo único que se rotula. */
export function unitAbbreviation(description: string) {
  return /di[eé]sel|gasolina|b[uú]nker|combustible/i.test(description) ? 'Glns' : '';
}
const round = (value: number) => Math.round(value * 100) / 100;

export function invoiceFormData(invoice: Invoice, customerName: string): InvoiceFormData {
  const lines = (invoice.items || []).map((item) => ({
    quantity: Number(item.quantity) || 0,
    description: item.description || '',
    // Sin IVA y con el descuento aplicado, igual que la columna SUB-TOTAL del formulario.
    unit: unitAbbreviation(item.description || ''),
    unitPrice: Number(item.unitPrice) || 0,
    subtotal: round((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0) - (Number(item.discount) || 0)),
  }));
  const extras = [
    ...(invoice.extraCharges?.length ? invoice.extraCharges : Number(invoice.extraCostAmount) ? [{ description: invoice.extraCostDescription, amount: invoice.extraCostAmount }] : []),
    ...(Number(invoice.deliveryAmount) ? [{ description: invoice.deliveryDescription || 'Entrega', amount: invoice.deliveryAmount }] : []),
  ].map((extra) => ({ quantity: 1, unit: '', description: extra.description || 'Cargo adicional', unitPrice: Number(extra.amount) || 0, subtotal: Number(extra.amount) || 0 }));
  return {
    number: invoice.number,
    customer: customerName,
    issueDate: dateOnly(invoice.date),
    // Manda la fecha pactada; el límite de plazo del cliente solo si la factura no tiene fecha.
    paymentDate: dateOnly(invoice.dueDate || invoice.creditTermDeadline),
    isCredit: String(invoice.status).toUpperCase() === 'CREDIT' || /CREDIT|CR[EÉ]DITO/i.test(String(invoice.paymentMethod || '')),
    currency: invoice.currency,
    lines: [...lines, ...extras],
    subtotal: Number(invoice.subtotal) || 0,
    tax: Number(invoice.taxAmount) || 0,
    total: Number(invoice.total) || 0,
    remission: Array.isArray((invoice as any).remisionNumbers) ? (invoice as any).remisionNumbers.filter(Boolean).join(', ') : undefined,
  };
}

/** Nota de crédito o de débito. La fecha de la factura se pasa aparte porque el documento solo trae su número. */
export function noteFormData(kind: NoteFormData['kind'], note: { number: string; date: string; currency: string; invoice?: { number?: string } | null; items?: Array<{ description: string; quantity: number; unitPrice: number; total: number }> }, customer: { name?: string; address?: string; phone?: string } | undefined, invoiceDate?: string): NoteFormData {
  return {
    kind,
    number: note.number,
    customer: customer?.name || '',
    address: customer?.address || '',
    phone: customer?.phone || '',
    issueDate: dateOnly(note.date),
    invoiceNumber: note.invoice?.number || '',
    invoiceDate: dateOnly(invoiceDate),
    currency: note.currency,
    lines: (note.items || []).map((item) => ({ description: item.description || '', quantity: Number(item.quantity) || 0, unitPrice: Number(item.unitPrice) || 0, total: Number(item.total) || 0 })),
  };
}

/** CANCELA FACTURA cuando el pago salda la factura completa; ABONO A FACTURA cuando es parcial o anticipo. */
export function receiptConcept(payment: PaymentReceived, invoiceNumber?: string | null) {
  if (payment.creditNote?.number && !invoiceNumber) return `ABONO AL CRÉDITO ${payment.creditNote.number}`.toUpperCase();
  if (!invoiceNumber) return 'ABONO A CUENTA';
  const invoice = payment.invoice;
  const settles = invoice ? Number(invoice.balance) <= 0.005 && Number(payment.amount) >= Number(invoice.total) - 0.01 : false;
  return `${settles ? 'CANCELA' : 'ABONO A'} FACTURA ${invoiceNumber}`;
}

export function receiptFormData(payment: PaymentReceived, customerName: string, baseCurrency: string): ReceiptFormData {
  const invoiceNumber = payment.invoice?.number || payment.invoiceNumber;
  const rate = Number(payment.exchangeRate) || 0;
  // Un pago mixto llega agrupado: cada línea trae su método, banco y referencia.
  const active = (payment.payments || []).filter((row) => row.isActive !== false);
  const rows = active.length ? active : [payment];
  const join = (values: Array<string | null | undefined>) => [...new Set(values.map((text) => String(text || '').trim()).filter(Boolean))].join(' / ');
  // En efectivo no se imprime banco ni número; el número del cheque va en su propia casilla.
  const banked = rows.filter((row) => methodGroup(String(row.method)) !== 'CASH');
  return {
    number: payment.number,
    customer: customerName,
    date: dateOnly(payment.date),
    amount: Number(payment.amount) || 0,
    currency: payment.currency || baseCurrency,
    exchangeRate: rate > 1 ? rate : null,
    concept: receiptConcept(payment, invoiceNumber),
    method: String(payment.method || ''),
    methods: rows.map((row) => String(row.method || '')),
    bankName: join(banked.map((row) => [row.bankAccount?.bankName, row.bankAccount?.accountNumber].filter(Boolean).join(' · '))),
    bankAccountIds: banked.map((row) => String(row.bankAccountId || '')).filter(Boolean),
    reference: join(banked.filter((row) => methodGroup(String(row.method)) !== 'CHECK').map((row) => row.reference)),
    checkNumber: join(rows.filter((row) => methodGroup(String(row.method)) === 'CHECK').map((row) => row.reference)),
  };
}

const MULTI_NOTE = /^Pago a varias facturas \(([^)]*)\)/;

/**
 * Recibo único de un pago que cubrió varias facturas: suma los cobros hermanos (mismas facturas, cliente, fecha y referencia)
 * y lista los números de factura. Con una sola factura devuelve el recibo normal.
 */
export function groupedReceiptData(payment: PaymentReceived, all: PaymentReceived[], customerName: string, baseCurrency: string): ReceiptFormData {
  const single = receiptFormData(payment, customerName, baseCurrency);
  const match = MULTI_NOTE.exec(String(payment.notes || ''));
  if (!match) return single;
  const day = dateOnly(payment.date);
  const siblings = all.filter((row) => row.isActive !== false && String(row.notes || '').startsWith(`Pago a varias facturas (${match[1]})`)
    && String(row.customerId || '') === String(payment.customerId || '') && dateOnly(row.date) === day && String(row.reference || '') === String(payment.reference || ''));
  const rows = siblings.some((row) => row.id === payment.id) ? siblings : [payment, ...siblings];
  if (rows.length < 2) return single;
  const settled = rows.map((row) => ({ number: row.invoice?.number || row.invoiceNumber || '', settles: receiptConcept(row, row.invoice?.number || row.invoiceNumber).startsWith('CANCELA') }));
  const numbers = settled.map((row) => row.number).filter(Boolean);
  const allSettled = settled.every((row) => row.settles);
  const noneSettled = settled.every((row) => !row.settles);
  const list = numbers.join(', ');
  const concept = allSettled ? `CANCELA FACTURAS ${list}`
    : noneSettled ? `ABONO A FACTURAS ${list}`
      : `CANCELA FACTURA ${settled.filter((row) => row.settles).map((row) => row.number).join(', ')} Y ABONO A FACTURA ${settled.filter((row) => !row.settles).map((row) => row.number).join(', ')}`;
  return { ...single, number: rows.map((row) => row.number).sort()[0] || single.number, amount: Math.round(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) * 100) / 100, concept };
}
