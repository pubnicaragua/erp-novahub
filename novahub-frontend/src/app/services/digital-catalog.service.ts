import { api } from './api';
import type { CatalogTemplate, PaymentMethod } from './catalog-store.service';

export interface CatalogSettings {
  slug: string; isPublished: boolean; template: CatalogTemplate; title: string | null; tagline: string | null; announcement: string | null; coverImageUrl: string | null;
  whatsapp: string | null; primaryColor: string | null; accentColor: string | null; priceListId: string | null; warehouseId: string | null;
  stockDisplay: 'AVAILABILITY' | 'QUANTITY' | 'HIDDEN'; allowOutOfStock: boolean; addTax: boolean; allowPickup: boolean; allowDelivery: boolean; deliveryFee: number;
  payOnDelivery: boolean; payByTransfer: boolean; transferInstructions: string | null; payByCard: boolean;
  hasApiKey: boolean; apiKeyPrefix: string | null; apiKeyCreatedAt: string | null;
}
export interface CatalogAdminData {
  settings: CatalogSettings;
  brand: { name: string; logo: string | null; primaryColor: string; accentColor: string };
  priceLists: Array<{ id: string; name: string }>; warehouses: Array<{ id: string; name: string }>;
  publishedProducts: number; newOrders: number;
  card: { ready: boolean; currency: string | null; reason: string | null };
}
export interface CatalogProductRow {
  id: string; code: string; name: string; category: string | null; image: string | null; price: number; available: number | null; variants: number;
  published: boolean; featured: boolean; description: string | null; baseDescription: string | null; specs: Array<{ label: string; value: string }>;
}
export interface CatalogOrderRow {
  id: string; number: string; status: 'NEW' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED'; source: 'STORE' | 'API';
  paymentMethod: PaymentMethod; paymentStatus: 'PENDING' | 'PAID' | 'FAILED'; paidNote: string | null;
  customerName: string; customerPhone: string; customerEmail: string | null; fulfillment: 'PICKUP' | 'DELIVERY'; address: string | null; notes: string | null;
  items: Array<{ name: string; variantName: string | null; quantity: number; total: number }>;
  currency: string; deliveryFee: number; total: number; salesOrderNumber: string | null; cancelReason: string | null; createdAt: string;
}

export const digitalCatalogService = {
  settings: (signal?: AbortSignal) => api.get<CatalogAdminData>('/digital-catalog/settings', { signal }),
  save: (body: Partial<CatalogSettings>) => api.patch<CatalogSettings>('/digital-catalog/settings', body),
  createKey: () => api.post<{ key: string }>('/digital-catalog/api-key', {}),
  revokeKey: () => api.delete<{ revoked: boolean }>('/digital-catalog/api-key'),
  products: (params: { search?: string; status?: string; page?: number }, signal?: AbortSignal) =>
    api.get<{ total: number; page: number; pageSize: number; rows: CatalogProductRow[] }>('/digital-catalog/products', { params, signal }),
  publish: (productIds: string[], published: boolean) => api.post<{ changed: number }>('/digital-catalog/products/publish', { productIds, published }),
  updateListing: (productId: string, body: { featured?: boolean; description?: string; specs?: Array<{ label: string; value: string }> }) =>
    api.patch(`/digital-catalog/products/${productId}`, body),
  orders: (params: { status?: string; page?: number }, signal?: AbortSignal) =>
    api.get<{ total: number; page: number; pageSize: number; rows: CatalogOrderRow[] }>('/digital-catalog/orders', { params, signal }),
  updateOrder: (id: string, body: { status?: string; reason?: string; markPaid?: boolean }) => api.patch(`/digital-catalog/orders/${id}`, body),
  verifyPayment: (id: string) => api.post<{ paymentStatus: string }>(`/digital-catalog/orders/${id}/verify-payment`, {}),
  convert: (id: string) => api.post<{ salesOrderNumber: string }>(`/digital-catalog/orders/${id}/convert`, {}),
};
