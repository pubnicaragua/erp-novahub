import { api } from './api';
import { fetchAllReportPages } from '../utils/reportPagination';
import type {
  Supplier, PurchaseOrder, PurchaseReceipt, SupplierInvoice,
  RecurringSupplierInvoice, PaymentMade, SupplierCredit,
  Expense, RecurringExpense, PurchaseRequest, PurchaseManagement,
  PaginatedResponse, ApiFilters, Currency,
} from '../types';

export const suppliersService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<Supplier>>('/purchases/suppliers', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<SupplierKpiSummary>('/purchases/suppliers/summary', { params: filters as any, signal }),
  getLookup: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<Pick<Supplier, 'id' | 'code' | 'name' | 'status'>>>('/purchases/lookups/suppliers', { params: filters as any, signal }),
  /** Todos los proveedores del lookup (páginas de 200); evita que el selector se quede en la primera página. */
  getAllLookup: (filters?: ApiFilters, signal?: AbortSignal) => fetchAllReportPages<Pick<Supplier, 'id' | 'code' | 'name' | 'status'>>(
    (page) => suppliersService.getLookup(page, signal),
    { ...filters, pageSize: 200 },
    signal,
  ),
  getById: (id: string) => api.get<Supplier>(`/purchases/suppliers/${id}`),
  create: (data: Partial<Supplier>) => api.post<Supplier>('/purchases/suppliers', data),
  importMassive: (data: { openingBalanceDate?: string; rows: Array<Partial<Supplier> & { type?: 'COMPANY' | 'INDIVIDUAL'; companyName?: string; openingBalanceType?: 'PENDING' | 'FAVOR'; openingBalanceAmount?: string | number; openingBalanceCurrency?: string; paymentTerms?: string }> }) => api.post<{ total: number; created: number; skipped: number; errors: string[]; warnings: string[] }>('/purchases/suppliers/import', data),
  update: (id: string, data: Partial<Supplier>) => api.patch<Supplier>(`/purchases/suppliers/${id}`, data),
  setStatus: (id: string, status: string) => api.patch<Supplier>(`/purchases/suppliers/${id}/status`, { status }),
  delete: (id: string) => api.delete<void>(`/purchases/suppliers/${id}`),
  recalculateBalance: (id: string) => api.patch<any>(`/purchases/suppliers/${id}/recalculate-balance`, {}),
};

export const purchaseOrdersService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<PurchaseOrder>>('/purchases/orders', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters & { summarySearch?: string; summaryFilters?: string }, signal?: AbortSignal) =>
    api.get<PurchaseOrderSummary>('/purchases/orders/summary', { params: filters as any, signal }),
  getLookup: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<Pick<PurchaseOrder, 'id' | 'number' | 'status' | 'supplierId' | 'warehouseId'>>>('/purchases/lookups/orders', { params: filters as any, signal }),
  getById: (id: string) => api.get<PurchaseOrder>(`/purchases/orders/${id}`),
  create: (data: Partial<PurchaseOrder>, idempotencyKey?: string) => api.idempotentPost<PurchaseOrder>('/purchases/orders', data, idempotencyKey),
  update: (id: string, data: Partial<PurchaseOrder>) => api.patch<PurchaseOrder>(`/purchases/orders/${id}`, data),
  setSupplierOrderCode: (id: string, supplierOrderCode: string) => api.patch<{ id: string; supplierOrderCode: string | null }>(`/purchases/orders/${id}/supplier-order-code`, { supplierOrderCode }),
  setSupplierReference: (id: string, data: { supplierOrderCode?: string; supplierInvoiceNumber?: string; origin?: string }) => api.patch<any>(`/purchases/orders/${id}/supplier-reference`, data),
  submit: (id: string) => api.post<PurchaseOrder>(`/purchases/orders/${id}/submit`, {}),
  approve: (id: string, idempotencyKey?: string) => api.idempotentPatch<{ order: PurchaseOrder; receipt: PurchaseReceipt }>(`/purchases/orders/${id}/approve`, {}, idempotencyKey),
  checkNumber: (number: string, excludeId?: string) =>
    api.get<{ exists: boolean; record?: Pick<PurchaseOrder, 'id' | 'number' | 'status'> }>(`/purchases/orders/check-number/${encodeURIComponent(number)}`, excludeId ? ({ excludeId } as any) : undefined),
  cancel: (id: string, reason?: string) => api.post<PurchaseOrder>(`/purchases/orders/${id}/cancel`, { reason }),
  reject: (id: string, reason?: string) => api.post<PurchaseOrder>(`/purchases/orders/${id}/reject`, { reason }),
  convertToReceipt: (id: string) => api.post<PurchaseReceipt>(`/purchases/orders/${id}/convert-to-receipt`, {}),
};

export interface PurchaseOrderSummary {
  total: number;
  statusCounts: Partial<Record<'DRAFT' | 'IN_PROCESS' | 'APPROVED' | 'REJECTED', number>>;
}

// ✅ CORRECTED: was /purchase-receipts (404) → now /purchases/receipts
export const purchaseReceiptsService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<PurchaseReceipt>>('/purchases/receipts', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters & { summarySearch?: string }, signal?: AbortSignal) =>
    api.get<PurchaseReceiptSummary>('/purchases/receipts/summary', { params: filters as any, signal }),
  getById: (id: string) => api.get<PurchaseReceipt>(`/purchases/receipts/${id}`),
  create: (data: Partial<PurchaseReceipt>, idempotencyKey?: string) => api.idempotentPost<PurchaseReceipt>('/purchases/receipts', data, idempotencyKey),
  update: (id: string, data: Partial<PurchaseReceipt>, idempotencyKey?: string) => api.idempotentPatch<PurchaseReceipt>(`/purchases/receipts/${id}`, data, idempotencyKey),
  approve: (id: string, idempotencyKey?: string) => api.idempotentPost<PurchaseReceipt>(`/purchases/receipts/${id}/approve`, {}, idempotencyKey),
  retryInventory: (id: string) => api.post<PurchaseReceipt>(`/purchases/receipts/${id}/retry-inventory`, {}),
  createCredit: (id: string, data: { date?: string; reason: string; items: Array<{ receiptItemId: string; quantity: number }> }) => api.post<SupplierCredit>(`/purchases/receipts/${id}/credit`, data),
  cancel: (id: string, reason?: string) => api.post<PurchaseReceipt>(`/purchases/receipts/${id}/cancel`, { reason }),
  registerInvoice: (id: string, data: { number: string; date?: string; dueDate?: string; subtotal?: number; taxAmount?: number; withholdingTotal?: number; withholdingBase?: number; total?: number; currency?: string; exchangeRate?: number; status?: 'PENDING' | 'CREDIT'; notes?: string; attachments: Array<{ fileName: string; fileType: string; fileSize: number; fileUrl: string }> }) =>
    api.post<SupplierInvoice>(`/purchases/receipts/${id}/invoice`, data),
};

export interface PurchaseReceiptSummary {
  total: number;
  statusCounts: Record<string, number>;
  receivedQuantity: number;
  incidentCount: number;
  incidentRejectedQuantity: number;
}

export interface SupplierInvoicePaymentLookup {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  total: number;
  balance: number;
  currency: Currency;
  exchangeRate: number;
  dueDate: string;
  status: string;
  receiptNumber?: string | null;
  receiptDate?: string | null;
  detailSummary?: string;
}

export const supplierInvoicesService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<SupplierInvoice>>('/purchases/invoices', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters & { summarySearch?: string }, signal?: AbortSignal) =>
    api.get<SupplierInvoiceSummary>('/purchases/invoices/summary', { params: filters as any, signal }),
  getLookup: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<SupplierInvoicePaymentLookup>>('/purchases/lookups/invoices', { params: filters as any, signal }),
  getAllLookup: (filters?: ApiFilters, signal?: AbortSignal) => fetchAllReportPages<SupplierInvoicePaymentLookup>(
    (page) => supplierInvoicesService.getLookup(page, signal),
    { ...filters, pageSize: 200 },
    signal,
  ),
  getById: (id: string) => api.get<SupplierInvoice>(`/purchases/invoices/${id}`),
  create: (data: Partial<SupplierInvoice>) => api.post<SupplierInvoice>('/purchases/invoices', data),
  update: (id: string, data: Partial<SupplierInvoice>) => api.patch<SupplierInvoice>(`/purchases/invoices/${id}`, data),
  checkNumber: (number: string, excludeId?: string) =>
    api.get<{ exists: boolean; record?: Pick<SupplierInvoice, 'id' | 'number' | 'status'> }>(`/purchases/invoices/check-number/${encodeURIComponent(number)}`, excludeId ? ({ excludeId } as any) : undefined),
  cancel: (id: string, reason?: string) => api.post<SupplierInvoice>(`/purchases/invoices/${id}/cancel`, { reason }),
  addAttachment: (id: string, data: { fileName: string; fileType: string; fileSize: number; fileUrl: string }) => api.post<any>(`/purchases/invoices/${id}/attachments`, data),
  removeAttachment: (id: string, attachmentId: string) => api.delete<void>(`/purchases/invoices/${id}/attachments/${attachmentId}`),
};

export interface SupplierKpiSummary {
  total: number;
  groups: Array<{
    status: string;
    count: number;
    balance: number;
    balanceOriginalCurrencyBreakdown: Array<{ currency: string; amount: number; count: number }>;
  }>;
}

export interface SupplierInvoiceSummary {
  total: number;
  paidCount: number;
  overdueCount: number;
  pendingGroups: Array<{ currency: string; exchangeRate: number; amount: number }>;
}

// ✅ CORRECTED: was /recurring-supplier-invoices (404) → now /purchases/recurring-invoices
export const recurringSupplierInvoicesService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<RecurringSupplierInvoice>>('/purchases/recurring-invoices', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<RecurringSupplierInvoiceSummary>('/purchases/recurring-invoices/summary', { params: filters as any, signal }),
  create: (data: Partial<RecurringSupplierInvoice>) => api.post<RecurringSupplierInvoice>('/purchases/recurring-invoices', data),
  update: (id: string, data: Partial<RecurringSupplierInvoice>) => api.patch<RecurringSupplierInvoice>(`/purchases/recurring-invoices/${id}`, data),
  pause: (id: string) => api.patch<RecurringSupplierInvoice>(`/purchases/recurring-invoices/${id}/pause`, {}),
  resume: (id: string) => api.patch<RecurringSupplierInvoice>(`/purchases/recurring-invoices/${id}/resume`, {}),
  cancel: (id: string, reason: string) => api.post<RecurringSupplierInvoice>(`/purchases/recurring-invoices/${id}/cancel`, { reason }),
  delete: (id: string) => api.delete<void>(`/purchases/recurring-invoices/${id}`),
};

// ✅ CORRECTED: was /payments-made (404) → now /purchases/payments
type PurchasePaymentLineInput = {
  method?: PaymentMade['method'];
  amount: number;
  currency?: PaymentMade['currency'];
  exchangeRate?: number;
  baseAmount?: number;
  accountId?: string;
  bankAccountId?: string;
  reference?: string;
  notes?: string;
};

type PurchaseMixedPaymentInput = Omit<Partial<PaymentMade>, 'payments'> & {
  payments: PurchasePaymentLineInput[];
};

export interface RecurringSupplierInvoiceSummary {
  total: number;
  statusCounts: Record<string, number>;
  groups: Array<{ status: string; frequency: string; intervalDays?: number | null; currency: string; exchangeRate: number; count: number; amount: number }>;
}

export interface PaymentMadeSummary {
  transactionCount: number;
  currencyTotals: Array<{ currency: string; amount: number }>;
  valuationGroups: Array<{ currency: string; exchangeRate: number; amount: number }>;
}

export const paymentsMadeService = {
  getIntegrationPolicy: () => api.get<{ accountingEnabled: boolean; accountingRequired: boolean; autoGenEnabled: boolean; financeEnabled: boolean; routes: Record<string, any> }>('/purchases/integration-policy'),
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<PaymentMade>>('/purchases/payments', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaymentMadeSummary>('/purchases/payments/summary', { params: filters as any, signal }),
  create: (data: Partial<PaymentMade>) => api.post<PaymentMade>('/purchases/payments', data),
  createMixed: (data: PurchaseMixedPaymentInput) => api.post<PaymentMade>('/purchases/payments/mixed', data),
  update: (id: string, data: Partial<PaymentMade>) => api.patch<PaymentMade>(`/purchases/payments/${id}`, data),
  checkNumber: (number: string, excludeId?: string) =>
    api.get<{ exists: boolean; record?: Pick<PaymentMade, 'id' | 'number' | 'isActive'> }>(`/purchases/payments/check-number/${encodeURIComponent(number)}`, excludeId ? ({ excludeId } as any) : undefined),
  cancel: (id: string, reason?: string) => api.post<PaymentMade>(`/purchases/payments/${id}/cancel`, { reason }),
};

// ✅ CORRECTED: was /supplier-credits (404) → now /purchases/credits
export const supplierCreditsService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<SupplierCredit>>('/purchases/credits', { params: filters as any, signal }),
  create: (data: Partial<SupplierCredit>) => api.post<SupplierCredit>('/purchases/credits', data),
  update: (id: string, data: Partial<SupplierCredit>) => api.patch<SupplierCredit>(`/purchases/credits/${id}`, data),
  issue: (id: string) => api.post<SupplierCredit>(`/purchases/credits/${id}/issue`, {}),
  apply: (id: string, data: { paymentMethod?: string; bankAccountId?: string; supplierInvoiceId?: string } = {}) => api.post<SupplierCredit>(`/purchases/credits/${id}/apply`, data),
  void: (id: string, reason: string) => api.post<SupplierCredit>(`/purchases/credits/${id}/void`, { reason }),
  delete: (id: string) => api.delete<void>(`/purchases/credits/${id}`),
};

export const expensesService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<Expense>>('/purchases/expenses', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<ExpenseSummary>('/purchases/expenses/summary', { params: filters as any, signal }),
  create: (data: Partial<Expense>) => api.post<Expense>('/purchases/expenses', data),
  previewImport: (rows: ExpenseImportRow[]) => api.post<ExpenseImportPreviewResponse>('/purchases/expenses/import/preview', { rows }),
  confirmImportBlock: (data: { attemptId: string; rows: ExpenseImportRow[] }) => api.post<ExpenseImportBlockResponse>('/purchases/expenses/import/confirm-block', data),
  bulkImport: (data: Partial<Expense>[]) => api.post<{ success: number; count: number; failed: number }>('/purchases/expenses/bulk-import', data),
  update: (id: string, data: Partial<Expense>) => api.patch<Expense>(`/purchases/expenses/${id}`, data),
  updateStatus: (id: string, data: Partial<Expense>) => api.patch<Expense>(`/purchases/expenses/${id}/status`, data),
  cancel: (id: string, reason: string) => api.post<Expense>(`/purchases/expenses/${id}/cancel`, { reason }),
  delete: (id: string) => api.delete<void>(`/purchases/expenses/${id}`),
};

export interface ExpenseSummary {
  statusCounts: Record<string, number>;
  countGroups: Array<{ status: string; category: string; count: number }>;
  categories: string[];
  monthlyGroups: Array<{ status: string; category: string; currency: string; exchangeRate: number; amount: number }>;
}

export interface ExpenseImportRow {
  sourceRowNumber: number;
  date?: unknown;
  description?: unknown;
  category?: unknown;
  categoryCustom?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
  paymentSource?: unknown;
  paidTo?: unknown;
  supplierCode?: unknown;
  reference?: unknown;
  bankAccountNumber?: unknown;
}

export interface ExpenseImportPreviewRow {
  sourceRowNumber: number;
  status: 'READY' | 'BLOCKED' | 'CONFIRMED' | 'FAILED' | string;
  errors: string[];
  effects: { expense: boolean; financeMirror: boolean; accountingJournal: boolean };
  supplier?: { id?: string | null; code?: string | null; name: string; isGeneral: boolean; willCreate: boolean };
  resolvedExchangeRate?: number;
  number?: string;
  expenseId?: string;
  financeMirrorCreated?: boolean;
  accountingJournalGenerated?: boolean;
}

export interface ExpenseImportPreviewResponse {
  summary: { total: number; ready: number; blocked: number };
  integrations: {
    financeEnabled: boolean;
    accountingEnabled: boolean;
    accountingConnectionEnabled: boolean;
    autoGenerationEnabled: boolean;
  };
  rows: ExpenseImportPreviewRow[];
}

export interface ExpenseImportBlockResponse {
  total: number;
  created: number;
  failed: number;
  rows: Array<{
    sourceRowNumber: number;
    status: string;
    errors?: string[];
    number?: string;
    expenseId?: string;
    financeMirrorCreated?: boolean;
    accountingJournalGenerated?: boolean;
    supplier?: { id?: string | null; code?: string | null; name: string; isGeneral: boolean; willCreate: boolean };
    supplierCreated?: boolean;
    resolvedExchangeRate?: number;
  }>;
}

export const recurringExpensesService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<RecurringExpense>>('/purchases/recurring-expenses', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<RecurringExpenseSummary>('/purchases/recurring-expenses/summary', { params: filters as any, signal }),
  create: (data: Partial<RecurringExpense>) => api.post<RecurringExpense>('/purchases/recurring-expenses', data),
  update: (id: string, data: Partial<RecurringExpense>) => api.patch<RecurringExpense>(`/purchases/recurring-expenses/${id}`, data),
  pause: (id: string) => api.patch<RecurringExpense>(`/purchases/recurring-expenses/${id}/pause`, {}),
  resume: (id: string) => api.patch<RecurringExpense>(`/purchases/recurring-expenses/${id}/resume`, {}),
  cancel: (id: string, reason: string) => api.patch<RecurringExpense>(`/purchases/recurring-expenses/${id}/cancel`, { reason }),
  delete: (id: string) => api.delete<void>(`/purchases/recurring-expenses/${id}`),
};

export interface RecurringExpenseSummary {
  total: number;
  statusCounts: Record<string, number>;
  groups: Array<{ status: string; frequency: string; intervalDays?: number | null; currency: string; exchangeRate: number; count: number; amount: number }>;
}

export const purchasesReportsService = {
  getAging: (supplierId?: string) => api.get<any>('/purchases/reports/aging', { supplierId }),
};

export const supplierPricesService = {
  getAll: (supplierId?: string, signal?: AbortSignal) => api.get<any[]>('/purchases/supplier-prices', { params: { supplierId }, signal }),
  create: (data: any) => api.post<any>('/purchases/supplier-prices', data),
};

// ─── SOLICITUDES DE COMPRA ──────────────────────────────────────────────────
export const purchaseRequestsService = {
  getRequesterOptions: (search?: string, signal?: AbortSignal) => api.get<PurchaseRequesterOptions>('/purchases/requests/requesters', { params: { search }, signal }),
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<PurchaseRequest>>('/purchases/requests', { params: filters as any, signal }),
  getSummary: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PurchaseRequestSummary>('/purchases/requests/summary', { params: filters as any, signal }),
  getById: (id: string) => api.get<PurchaseRequest>(`/purchases/requests/${id}`),
  create: (data: Partial<PurchaseRequest>) => api.post<PurchaseRequest>('/purchases/requests', data),
  setSupplierOrderCode: (id: string, supplierOrderCode: string) => api.patch<{ id: string; supplierOrderCode: string | null }>(`/purchases/requests/${id}/supplier-order-code`, { supplierOrderCode }),
  update: (id: string, data: Partial<PurchaseRequest>) => api.patch<PurchaseRequest>(`/purchases/requests/${id}`, data),
  delete: (id: string) => api.delete<void>(`/purchases/requests/${id}`),
  changeStatus: (id: string, status: string, reason?: string, supplierId?: string) => api.post<PurchaseRequest>(`/purchases/requests/${id}/status`, { status, reason, supplierId }),
  approve: (id: string, supplierId: string, idempotencyKey?: string) => api.idempotentPost<any>(`/purchases/requests/${id}/approve`, { supplierId }, idempotencyKey),
};

export interface PurchaseRequesterOptions {
  mode: 'EMPLOYEE' | 'SALES_SELLER';
  data: Array<{ id: string; name: string; code?: string }>;
}

export interface PurchaseRequestSummary {
  total: number;
  statusCounts: Record<string, number>;
}

// ─── GESTIÓN DE COMPRA ──────────────────────────────────────────────────────
export const purchaseManagementService = {
  getAll: (filters?: ApiFilters, signal?: AbortSignal) => api.get<PaginatedResponse<PurchaseManagement>>('/purchases/management', { params: filters as any, signal }),
  getById: (id: string) => api.get<PurchaseManagement>(`/purchases/management/${id}`),
  create: (data: Partial<PurchaseManagement>) => api.post<PurchaseManagement>('/purchases/management', data),
  update: (id: string, data: Partial<PurchaseManagement>) => api.patch<PurchaseManagement>(`/purchases/management/${id}`, data),
  delete: (id: string) => api.delete<void>(`/purchases/management/${id}`),
  submit: (id: string) => api.post<PurchaseManagement>(`/purchases/management/${id}/submit`, {}),
  approve: (id: string) => api.post<PurchaseManagement>(`/purchases/management/${id}/approve`, {}),
  reject: (id: string, reason?: string) => api.post<PurchaseManagement>(`/purchases/management/${id}/reject`, { reason }),
  convertToOrder: (id: string) => api.post<PurchaseOrder>(`/purchases/management/${id}/convert-to-order`, {}),
};

// --- Aliases for better DX ---
export const billsService = supplierInvoicesService;
export const recurringBillsService = recurringSupplierInvoicesService;
export const paymentsService = paymentsMadeService;
export const vendorCreditsService = supplierCreditsService;
