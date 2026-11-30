import { useEffect, useState } from 'react';
import { Minus, Package, Plus, X } from 'lucide-react';
import type { StoreInfo, StoreProduct, StoreVariant } from '../../../services/catalog-store.service';
import { formatPrice, type Cart } from './storeUtils';
import { useDialog } from './useDialog';

export function stockLabel(item: { state: string; units: number | null }, store: StoreInfo) {
  if (item.state === 'OUT') return store.allowOutOfStock ? 'Por encargo' : 'Agotado';
  if (!store.showStock) return null;
  if (item.units !== null) return `${item.units} disponibles`;
  return item.state === 'LOW' ? 'Últimas unidades' : 'Disponible';
}

export function ProductImage({ product, className }: { product: StoreProduct; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className={`nvs-media ${className || ''}`}>
      {product.image && !broken
        ? <img src={product.image} alt={product.name} loading="lazy" onError={() => setBroken(true)} />
        : <span className="nvs-media-empty" aria-hidden="true"><Package />{product.name.slice(0, 1)}</span>}
    </div>
  );
}

export function ProductCard({ product, store, index, onOpen, onQuickAdd }: {
  product: StoreProduct; store: StoreInfo; index: number; onOpen: () => void; onQuickAdd: () => void;
}) {
  const soldOut = product.state === 'OUT' && !store.allowOutOfStock;
  const label = stockLabel(product, store);
  const needsChoice = product.variants.length > 0;
  return (
    <article className={`nvs-card ${product.featured ? 'is-featured' : ''} ${soldOut ? 'is-out' : ''}`} style={{ animationDelay: `${Math.min(index, 14) * 45}ms` }}>
      <button type="button" className="nvs-card-open" onClick={onOpen} aria-label={`Ver ${product.name}`}>
        <ProductImage product={product} />
        {product.featured && <span className="nvs-flag">Destacado</span>}
        <span className="nvs-card-body">
          <span className="nvs-card-eyebrow">{product.brand || product.category}</span>
          <span className="nvs-card-name">{product.name}</span>
          <span className="nvs-price">{product.priceVaries && <small>Desde </small>}{formatPrice(product.price, store.currency)}</span>
          {label && <span className={`nvs-stock is-${product.state.toLowerCase()}`}>{label}</span>}
        </span>
      </button>
      <button type="button" className="nvs-add" disabled={soldOut} onClick={needsChoice ? onOpen : onQuickAdd} aria-label={needsChoice ? `Elegir opciones de ${product.name}` : `Agregar ${product.name} al carrito`}>
        <Plus aria-hidden="true" /><span>{soldOut ? 'Agotado' : needsChoice ? 'Elegir' : 'Agregar'}</span>
      </button>
    </article>
  );
}

export function ProductSheet({ product, store, cart, onClose, onAdded }: {
  product: StoreProduct; store: StoreInfo; cart: Cart; onClose: () => void; onAdded: () => void;
}) {
  const sellable = (variant: StoreVariant) => variant.state !== 'OUT' || store.allowOutOfStock;
  const [variantId, setVariantId] = useState<string | null>(() => product.variants.find(sellable)?.id || null);
  const [quantity, setQuantity] = useState(1);
  const variant = product.variants.find((item) => item.id === variantId) || null;
  const source = variant || product;
  const soldOut = (product.variants.length > 0 && !variant) || (source.state === 'OUT' && !store.allowOutOfStock);
  const inCart = cart.lines.find((line) => line.productId === product.id && line.variantId === variantId)?.quantity || 0;
  const limit = !store.allowOutOfStock && source.units !== null ? Math.max(0, source.units - inCart) : 999;
  const ref = useDialog(onClose);
  useEffect(() => setQuantity(1), [variantId]);
  const label = stockLabel(source, store);

  return (
    <div className="nvs-overlay" onClick={onClose}>
      <div ref={ref} className="nvs-sheet" role="dialog" aria-modal="true" aria-label={product.name} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <button type="button" className="nvs-close" onClick={onClose} aria-label="Cerrar"><X aria-hidden="true" /></button>
        <ProductImage product={product} className="nvs-sheet-media" />
        <div className="nvs-sheet-body">
          <p className="nvs-card-eyebrow">{[product.brand, product.category, product.presentation].filter(Boolean).join(' · ')}</p>
          <h2>{product.name}</h2>
          <p className="nvs-price nvs-price-big">{formatPrice(source.price, store.currency)}</p>
          {label && <p className={`nvs-stock is-${source.state.toLowerCase()}`}>{label}</p>}
          {product.description && <p className="nvs-description">{product.description}</p>}
          {product.variants.length > 0 && (
            <fieldset className="nvs-options">
              <legend>Elige una opción</legend>
              {product.variants.map((item) => (
                <button key={item.id} type="button" aria-pressed={item.id === variantId} disabled={!sellable(item)} onClick={() => setVariantId(item.id)}>
                  {item.name}{!sellable(item) && <em> · agotado</em>}
                </button>
              ))}
            </fieldset>
          )}
          {product.specs.length > 0 && (
            <dl className="nvs-specs">
              {product.specs.map((spec) => <div key={spec.label}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>)}
            </dl>
          )}
          <div className="nvs-sheet-actions">
            <div className="nvs-stepper" role="group" aria-label="Cantidad">
              <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} aria-label="Quitar uno"><Minus aria-hidden="true" /></button>
              <output aria-live="polite">{quantity}</output>
              <button type="button" onClick={() => setQuantity((value) => Math.min(limit, value + 1))} disabled={quantity >= limit} aria-label="Sumar uno"><Plus aria-hidden="true" /></button>
            </div>
            <button type="button" className="nvs-primary" disabled={soldOut || limit < 1} onClick={() => { cart.add(product.id, variantId, quantity); onAdded(); }}>
              {soldOut ? 'Agotado' : limit < 1 ? 'Ya tienes todo lo disponible' : `Agregar · ${formatPrice(source.price * quantity, store.currency)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
