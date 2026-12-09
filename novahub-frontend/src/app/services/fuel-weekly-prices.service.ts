import { api } from './api';

export type FuelFamily = 'GASOLINE' | 'DIESEL' | 'BUNKER';
export type FuelOrigin = 'MANAGUA_RACK' | 'CORINTO_RACK';
export interface FuelWeeklyPrice { id: string; family: FuelFamily; origin: FuelOrigin; supplierId: string; supplierName: string; validFrom: string; validTo: string; unitCost: number; notes: string | null; isActive: boolean }
export type FuelWeeklyPriceInput = Pick<FuelWeeklyPrice, 'family' | 'origin' | 'supplierId' | 'validFrom' | 'validTo' | 'unitCost'> & { notes?: string };

export const FUEL_FAMILY_LABEL: Record<FuelFamily, string> = { GASOLINE: 'Gasolina y variantes', DIESEL: 'Diésel y variantes', BUNKER: 'Bunker y variantes' };
export const FUEL_ORIGIN_LABEL: Record<FuelOrigin, string> = { MANAGUA_RACK: 'Managua Rack', CORINTO_RACK: 'Corinto Rack' };

export const fuelWeeklyPricesService = {
  list: (params?: { family?: string; origin?: string; supplierId?: string; includeInactive?: boolean }, signal?: AbortSignal) => api.get<FuelWeeklyPrice[]>('/fuel-weekly-prices', { params: params as any, signal }),
  create: (data: FuelWeeklyPriceInput) => api.post<FuelWeeklyPrice>('/fuel-weekly-prices', data),
  update: (id: string, data: Partial<FuelWeeklyPriceInput> & { isActive?: boolean }) => api.put<FuelWeeklyPrice>(`/fuel-weekly-prices/${id}`, data),
};

export type CostingStatus = 'COSTED' | 'PENDING' | 'NO_PRICE' | 'NO_LINK' | 'BLOCKED';
export interface CostingRow { id: string; date: string; kind: 'PURCHASE' | 'SALE'; product: string; family: FuelFamily; quantity: number; unitCost: number; document: string; supplierId: string | null; supplierName: string; origin: FuelOrigin | null; bolt: string; supplierInvoice: string; weeklyCost: number | null; status: CostingStatus; note: string | null }
export interface CostingResult { rows: CostingRow[]; summary: { purchases: number; sales: number; pending: number; pendingPurchases: number; pendingSales: number; costed: number; noPrice: number; noLink: number; blocked: number }; truncated: boolean }
export const COSTING_STATUS_LABEL: Record<CostingStatus, string> = { COSTED: 'Con costo semanal', PENDING: 'Pendiente de costo', NO_PRICE: 'Sin precio semanal', NO_LINK: 'Falta proveedor u origen', BLOCKED: 'No se puede ajustar' };

export const fuelCostingService = {
  get: (params: { from: string; to: string; kind?: string; status?: string; search?: string }, signal?: AbortSignal) => api.get<CostingResult>('/fuel-weekly-prices/costing', { params: params as any, signal }),
  apply: (data: { from: string; to: string; kind?: string }) => api.post<{ applied: number; failed: Array<{ document: string; product: string; reason: string }>; remaining: number }>('/fuel-weekly-prices/costing/apply', data),
};
