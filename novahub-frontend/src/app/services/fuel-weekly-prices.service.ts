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
