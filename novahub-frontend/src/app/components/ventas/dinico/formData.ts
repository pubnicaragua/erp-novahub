import type { Invoice, PaymentReceived } from '../../../types';
import type { InvoiceFormData, ReceiptFormData } from './officialForms';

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
    paymentDate: dateOnly(invoice.creditTermDeadline || invoice.dueDate),
    isCredit: String(invoice.status).toUpperCase() === 'CREDIT' || /CREDIT|CR[EÉ]DITO/i.test(String(invoice.paymentMethod || '')),
    currency: invoice.currency,
    lines: [...lines, ...extras],
    subtotal: Number(invoice.subtotal) || 0,
    tax: Number(invoice.taxAmount) || 0,
    total: Number(invoice.total) || 0,
  };
}

export function receiptFormData(payment: PaymentReceived, customerName: string, baseCurrency: string): ReceiptFormData {
  const invoiceNumber = payment.invoice?.number || payment.invoiceNumber;
  const rate = Number(payment.exchangeRate) || 0;
  return {
    number: payment.number,
    customer: customerName,
    date: dateOnly(payment.date),
    amount: Number(payment.amount) || 0,
    currency: payment.currency || baseCurrency,
    exchangeRate: rate > 1 ? rate : null,
    concept: payment.notes?.trim() || (invoiceNumber ? `Pago de factura ${invoiceNumber}` : payment.creditNote?.number ? `Abono al crédito ${payment.creditNote.number}` : 'Abono a cuenta'),
    method: String(payment.method || ''),
    bankName: payment.bankAccount?.bankName || '',
    reference: payment.reference || '',
  };
}
