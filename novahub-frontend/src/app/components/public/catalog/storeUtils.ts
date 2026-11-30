import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StoreInfo, StoreProduct, StoreVariant } from '../../../services/catalog-store.service';

export const formatPrice = (value: number, currency: string) =>
  `${currency === 'USD' ? 'US$' : currency === 'NIO' ? 'C$' : currency} ${value.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Enlace de WhatsApp; un número local de 8 dígitos se toma como de Nicaragua. */
export const whatsappLink = (phone: string, message: string) => {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits.length === 8 ? `505${digits}` : digits}?text=${encodeURIComponent(message)}`;
};

export interface CartLine { productId: string; variantId: string | null; quantity: number }
export interface DetailedLine extends CartLine { key: string; product: StoreProduct; variant: StoreVariant | null; price: number; total: number; max: number }

const keyOf = (line: Pick<CartLine, 'productId' | 'variantId'>) => `${line.productId}:${line.variantId || ''}`;

/** Carrito del comprador. Se guarda en su navegador solo por comodidad; el precio siempre lo calcula el servidor. */
export function useCart(slug: string, products: StoreProduct[] | undefined, allowOutOfStock: boolean) {
  const storageKey = `nh-catalog-cart:${slug}`;
  const [lines, setLines] = useState<CartLine[]>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) ? saved.filter((line) => line?.productId && line.quantity > 0) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try { window.localStorage.setItem(storageKey, JSON.stringify(lines)); } catch { /* navegación privada: el carrito vive solo en la pantalla */ }
  }, [lines, storageKey]);

  // Lo que ya no esté publicado o se haya agotado desaparece del carrito.
  const detailed = useMemo<DetailedLine[]>(() => lines.flatMap((line) => {
    const product = products?.find((item) => item.id === line.productId);
    if (!product) return [];
    const variant = line.variantId ? product.variants.find((item) => item.id === line.variantId) || null : null;
    if ((line.variantId && !variant) || (!line.variantId && product.variants.length > 0)) return [];
    const source = variant || product;
    if (source.state === 'OUT' && !allowOutOfStock) return [];
    const max = !allowOutOfStock && source.units !== null ? source.units : 999;
    const quantity = Math.min(line.quantity, max);
    return [{ ...line, quantity, key: keyOf(line), product, variant, price: source.price, total: source.price * quantity, max }];
  }), [lines, products, allowOutOfStock]);

  const add = useCallback((productId: string, variantId: string | null, quantity = 1) => {
    setLines((current) => {
      const key = keyOf({ productId, variantId });
      return current.some((line) => keyOf(line) === key)
        ? current.map((line) => (keyOf(line) === key ? { ...line, quantity: line.quantity + quantity } : line))
        : [...current, { productId, variantId, quantity }];
    });
  }, []);
  const setQuantity = useCallback((key: string, quantity: number) => {
    setLines((current) => (quantity <= 0 ? current.filter((line) => keyOf(line) !== key) : current.map((line) => (keyOf(line) === key ? { ...line, quantity } : line))));
  }, []);
  const clear = useCallback(() => setLines([]), []);

  return {
    lines: detailed, add, setQuantity, clear,
    count: detailed.reduce((sum, line) => sum + line.quantity, 0),
    total: detailed.reduce((sum, line) => sum + line.total, 0),
  };
}
export type Cart = ReturnType<typeof useCart>;

const FONTS: Record<StoreInfo['template'], string> = {
  VITRINA: 'family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,800&family=Figtree:wght@400;500;700',
  MERCADO: 'family=Archivo+Black&family=Archivo:wght@400;600;800',
  BOUTIQUE: 'family=Cormorant+Garamond:ital,wght@0,500;0,700;1,500&family=Jost:wght@300;400;600',
};

/** Carga las tipografías de la plantilla y pone el título de la tienda; si no cargan, quedan las de respaldo. */
export function useStoreChrome(store: StoreInfo | undefined) {
  useEffect(() => {
    if (!store) return undefined;
    const previousTitle = document.title;
    document.title = store.name;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${FONTS[store.template] || FONTS.VITRINA}&display=swap`;
    document.head.appendChild(link);
    return () => { document.title = previousTitle; link.remove(); };
  }, [store]);
}

export const newIdempotencyKey = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
