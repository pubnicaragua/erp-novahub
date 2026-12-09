import { api } from './api';

export interface CustomerDebitNote { id: string; number: string; date: string; concept: string; amount: number; currency: string; settlement: 'BANK' | 'CASH'; bankAccountId: string | null; status: 'ACTIVE' | 'CANCELLED'; cancelReason: string | null; customerId: string; customerName: string; invoiceId: string | null }
export interface CustomerDebitNoteInput { number: string; customerId: string; invoiceId?: string; date: string; concept: string; amount: number; settlement: 'BANK' | 'CASH'; bankAccountId?: string }

export const customerDebitNotesService = {
  list: (params?: { from?: string; to?: string; invoiceId?: string }, signal?: AbortSignal) => api.get<CustomerDebitNote[]>('/customer-debit-notes', { params, signal }),
  create: (data: CustomerDebitNoteInput) => api.post<CustomerDebitNote>('/customer-debit-notes', data),
  cancel: (id: string, reason: string) => api.post<CustomerDebitNote>(`/customer-debit-notes/${id}/cancel`, { reason }),
};
