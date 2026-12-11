import { formatDateOnly } from './dateFormat';
import { purchaseOrdersService, supplierInvoicesService, expensesService, recurringExpensesService } from '../services/compras.service';
import { supplierLoansService } from '../services/finanzas.service';
import { runWithReportRequestLimit } from './report-request-limiter';

export interface SupplierHistoryItem {
  date: string;
  rawDate: Date;
  type: string;
  docNumber: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  currency: string;
  exchangeRate?: number;
  code?: string | null;
  productCode?: string | null;
  variantId?: string | null;
  variantSku?: string | null;
  variantName?: string | null;
  variantAttributes?: unknown;
  variant?: Record<string, unknown> | null;
}

const unwrapList = (response: any): any[] => {
  const candidates = [response?.data?.data, response?.data, response];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
    if (Array.isArray(candidate?.data)) return candidate.data;
    if (Array.isArray(candidate?.items)) return candidate.items;
  }
  return [];
};

const getTotalPages = (response: any) => Number(
  response?.meta?.totalPages
  ?? response?.data?.meta?.totalPages
  ?? response?.data?.data?.meta?.totalPages
  ?? 1,
);

const fetchAllSupplierRecords = async (
  fetcher: (filters: any, signal?: AbortSignal) => Promise<any>,
  supplierId: string,
  signal?: AbortSignal,
) => {
  const rows: any[] = [];
  let page = 1;
  while (page <= 1000) {
    const response = await runWithReportRequestLimit(() => fetcher({ supplierId, page, pageSize: 5000, report: true, light: true }, signal));
    rows.push(...unwrapList(response));
    const totalPages = Math.max(1, getTotalPages(response));
    if (page >= totalPages) break;
    page += 1;
  }
  return rows;
};

export async function fetchSupplierHistoryItems(supplierId: string, signal?: AbortSignal): Promise<SupplierHistoryItem[]> {
  const results = await Promise.allSettled([
    fetchAllSupplierRecords((filters, requestSignal) => purchaseOrdersService.getAll(filters, requestSignal), supplierId, signal),
    fetchAllSupplierRecords((filters, requestSignal) => supplierInvoicesService.getAll(filters, requestSignal), supplierId, signal),
    fetchAllSupplierRecords((filters, requestSignal) => expensesService.getAll(filters, requestSignal), supplierId, signal),
    fetchAllSupplierRecords((filters, requestSignal) => recurringExpensesService.getAll(filters, requestSignal), supplierId, signal),
    supplierLoansService.getAll({ supplierId }, signal),
  ]);

  const [ordersResult, invoicesResult, expensesResult, recurringResult, supplierLoansResult] = results;
  const rawOrders = ordersResult.status === 'fulfilled' ? ordersResult.value : [];
  const rawInvoices = invoicesResult.status === 'fulfilled' ? invoicesResult.value : [];
  const rawExpenses = expensesResult.status === 'fulfilled' ? expensesResult.value : [];
  const rawRecurring = recurringResult.status === 'fulfilled' ? recurringResult.value : [];
  const rawSupplierLoans = supplierLoansResult.status === 'fulfilled' ? unwrapList(supplierLoansResult.value) : [];
  const historyItems: SupplierHistoryItem[] = [];

  rawOrders.filter((order: any) => order.supplierId === supplierId).forEach((order: any) => {
    (order.items || []).forEach((item: any) => {
      historyItems.push({
        date: formatDateOnly(order.date),
        rawDate: new Date(order.date),
        type: 'Orden',
        docNumber: order.number,
        description: item.description || 'Producto sin nombre',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        currency: order.currency || 'NIO',
        exchangeRate: order.exchangeRate,
        code: item.code || item.product?.code || null,
        productCode: item.productCode || item.product?.code || null,
        variantId: item.variantId || null,
        variantSku: item.variantSku || item.variant?.sku || null,
        variantName: item.variantName || item.variant?.name || null,
        variantAttributes: item.variantAttributes ?? item.variant?.attributes,
        variant: item.variant || null,
      });
    });
  });

  rawInvoices.filter((invoice: any) => invoice.supplierId === supplierId).forEach((invoice: any) => {
    (invoice.items || []).forEach((item: any) => {
      historyItems.push({
        date: formatDateOnly(invoice.date),
        rawDate: new Date(invoice.date),
        type: 'Factura',
        docNumber: invoice.number,
        description: item.description || 'Producto sin nombre',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        currency: invoice.currency || 'NIO',
        exchangeRate: invoice.exchangeRate,
        code: item.code || item.product?.code || null,
        productCode: item.productCode || item.product?.code || null,
        variantId: item.variantId || null,
        variantSku: item.variantSku || item.variant?.sku || null,
        variantName: item.variantName || item.variant?.name || null,
        variantAttributes: item.variantAttributes ?? item.variant?.attributes,
        variant: item.variant || null,
      });
    });
  });

  rawExpenses.filter((expense: any) => expense.supplierId === supplierId).forEach((expense: any) => {
    historyItems.push({
      date: formatDateOnly(expense.date),
      rawDate: new Date(expense.date),
      type: 'Gasto',
      docNumber: expense.number || '-',
      description: expense.description || expense.category || 'Gasto',
      quantity: 1,
      unitPrice: expense.amount,
      total: expense.amount,
      currency: expense.currency || 'NIO',
      exchangeRate: expense.exchangeRate,
    });
  });

  rawRecurring.filter((expense: any) => expense.supplierId === supplierId).forEach((expense: any) => {
    historyItems.push({
      date: formatDateOnly(expense.startDate),
      rawDate: new Date(expense.startDate),
      type: 'Gasto Recurrente',
      docNumber: `REC-${expense.id ? expense.id.slice(0, 6).toUpperCase() : ''}`,
      description: expense.description || expense.category || 'Gasto recurrente',
      quantity: 1,
      unitPrice: expense.amount,
      total: expense.amount,
      currency: expense.currency || 'NIO',
      exchangeRate: expense.exchangeRate,
    });
  });

  rawSupplierLoans.filter((loan: any) => loan.supplierId === supplierId || loan.supplier?.id === supplierId).forEach((loan: any) => {
    const principal = Number(loan.principal || 0);
    const interest = Number(loan.interestAmount || 0);
    historyItems.push({
      date: formatDateOnly(loan.loanDate || loan.createdAt),
      rawDate: new Date(loan.loanDate || loan.createdAt),
      type: 'Préstamo recibido',
      docNumber: loan.number || '—',
      description: `Capital recibido${interest > 0 ? ` · interés acordado ${interest}` : ''}`,
      quantity: 1,
      unitPrice: principal,
      total: principal + interest,
      currency: loan.currency || 'NIO',
      exchangeRate: loan.exchangeRate,
    });
    (loan.installments || []).forEach((installment: any) => (installment.payments || [])
      .filter((payment: any) => !payment.reversedAt)
      .forEach((payment: any) => {
        const amount = Number(payment.principalAmount || 0) + Number(payment.interestAmount || 0);
        historyItems.push({
          date: formatDateOnly(payment.paidAt),
          rawDate: new Date(payment.paidAt),
          type: 'Abono de préstamo',
          docNumber: `${loan.number || 'Préstamo'} · cuota ${installment.sequence}`,
          description: 'Abono pagado al proveedor',
          quantity: 1,
          unitPrice: amount,
          total: amount,
          currency: loan.currency || 'NIO',
          exchangeRate: loan.exchangeRate,
        });
      }));
  });

  return historyItems.sort((left, right) => right.rawDate.getTime() - left.rawDate.getTime());
}
