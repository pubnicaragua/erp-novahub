import { api } from './api';

export interface OrderEntryRow {
  entryDay: string;
  user: string;
  kind: 'VENTA' | 'COMPRA';
  count: number;
  ordersFromEarlierDays: number;
  orderDays: Array<{ day: string; count: number }>;
}
export interface OrderEntryDetail { kind: 'VENTA' | 'COMPRA'; user: string; entryDay: string; orderDay: string; number: string; status: string; total: number }
export interface OrderEntryReport { from: string; to: string; rows: OrderEntryRow[]; detail: OrderEntryDetail[] }

export const orderEntryReportService = {
  report: (params: { from?: string; to?: string }, signal?: AbortSignal) => api.get<OrderEntryReport>('/order-entry-report', { params, signal }),
};
