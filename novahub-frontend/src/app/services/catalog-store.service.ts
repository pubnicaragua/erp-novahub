/**
 * Tienda pública del catálogo digital. Usa fetch directo: sin sesión, sin cookies y sin la lógica del ERP,
 * para que un comprador nunca quede ligado a una cuenta abierta en el mismo navegador.
 */
const DEFAULT_API_URL = import.meta.env.PROD ? 'https://backenderpnh.onrender.com/api' : 'http://localhost:3000/api';
export const CATALOG_API_URL = String(import.meta.env.VITE_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');

export type StockState = 'IN' | 'LOW' | 'OUT';
export interface StoreVariant { id: string; name: string; price: number; state: StockState; units: number | null }
export interface StoreProduct {
  id: string; name: string; description: string | null; image: string | null; category: string; brand: string | null; presentation: string | null;
  specs: Array<{ label: string; value: string }>; featured: boolean; price: number; priceVaries: boolean; state: StockState; units: number | null; variants: StoreVariant[];
}
export type CatalogTemplate = 'VITRINA' | 'MERCADO' | 'BOUTIQUE';
export interface StoreInfo {
  slug: string; name: string; tagline: string | null; announcement: string | null; logo: string | null; cover: string | null;
  template: CatalogTemplate; primaryColor: string; accentColor: string; whatsapp: string | null; currency: string; showStock: boolean; allowOutOfStock: boolean;
  delivery: { pickup: boolean; delivery: boolean; fee: number };
  payments: { onDelivery: boolean; transfer: boolean; card: boolean; transferInstructions: string | null };
}
export interface StoreData { store: StoreInfo; products: StoreProduct[] }
export type PaymentMethod = 'ON_DELIVERY' | 'TRANSFER' | 'CARD';
export interface StoreOrder {
  number: string; token: string; status: 'NEW' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED'; paymentMethod: PaymentMethod; paymentStatus: 'PENDING' | 'PAID' | 'FAILED';
  paymentUrl: string | null; paymentError?: string; fulfillment: 'PICKUP' | 'DELIVERY'; currency: string;
  subtotal: number; taxAmount: number; deliveryFee: number; total: number;
  items: Array<{ name: string; variantName: string | null; quantity: number; total: number }>; createdAt: string;
}
export interface OrderInput {
  items: Array<{ productId: string; variantId: string | null; quantity: number }>;
  customer: { name: string; phone: string; email?: string };
  fulfillment: 'PICKUP' | 'DELIVERY'; address?: string; paymentMethod: PaymentMethod; notes?: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${CATALOG_API_URL}${path}`, { credentials: 'omit', ...init });
  } catch {
    throw new Error('No hay conexión. Revisa tu internet e inténtalo de nuevo.');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload?.message === 'string' ? payload.message : payload?.message?.message;
    throw new Error(response.status === 429 ? 'Hiciste muchos intentos seguidos. Espera un minuto.' : message || 'No se pudo completar la acción.');
  }
  return payload as T;
}

const base = (slug: string) => `/catalog-store/${encodeURIComponent(slug)}`;

export const catalogStoreService = {
  store: (slug: string, signal?: AbortSignal) => call<StoreData>(base(slug), { signal }),
  createOrder: (slug: string, body: OrderInput, idempotencyKey: string) =>
    call<StoreOrder>(`${base(slug)}/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(body) }),
  order: (slug: string, token: string, signal?: AbortSignal) => call<StoreOrder>(`${base(slug)}/orders/${encodeURIComponent(token)}`, { signal }),
  pay: (slug: string, token: string) => call<StoreOrder>(`${base(slug)}/orders/${encodeURIComponent(token)}/pay`, { method: 'POST' }),
};
