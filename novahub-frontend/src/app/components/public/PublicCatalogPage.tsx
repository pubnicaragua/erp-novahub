import { formatQuantityNumber } from '../../utils/currency';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { MessageCircle, Search, ShoppingBag, X } from 'lucide-react';
import { catalogStoreService, type StoreData, type StoreOrder, type StoreProduct } from '../../services/catalog-store.service';
import { getReadableForeground } from '../../utils/color-contrast';
import { ProductCard, ProductSheet } from './catalog/ProductViews';
import { CartDrawer } from './catalog/CartDrawer';
import { OrderStatus } from './catalog/OrderStatus';
import { useCart, useStoreChrome, whatsappLink } from './catalog/storeUtils';
import './catalog/publicCatalog.css';

const normalize = (value: string) => value.toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '');
const parsePath = () => {
  // /catalogo/<dirección>[/pedido/<código>]
  const [, slug = '', section, token] = window.location.pathname.split('/').filter(Boolean);
  return { slug: decodeURIComponent(slug), token: section === 'pedido' && token ? decodeURIComponent(token) : null };
};

/** Tienda pública: /catalogo/<dirección> y /catalogo/<dirección>/pedido/<código>. */
export function PublicCatalogPage() {
  const [{ slug, token }, setRoute] = useState(parsePath);
  const [data, setData] = useState<StoreData | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<StoreProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [placed, setPlaced] = useState<StoreOrder | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setFailure(null);
    catalogStoreService.store(slug, controller.signal).then(setData).catch((error) => { if (!controller.signal.aborted) setFailure(error.message); });
    return () => controller.abort();
  }, [slug, reload]);
  useEffect(() => {
    const onPop = () => setRoute(parsePath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const store = data?.store;
  useStoreChrome(store);
  const cart = useCart(slug, data?.products, Boolean(store?.allowOutOfStock));
  const categories = useMemo(() => [...new Set((data?.products || []).map((product) => product.category))].sort((a, b) => a.localeCompare(b, 'es')), [data]);
  const visible = useMemo(() => {
    const term = normalize(search.trim());
    return (data?.products || []).filter((product) => (!category || product.category === category)
      && (!term || normalize([product.name, product.brand, product.category, product.description].filter(Boolean).join(' ')).includes(term)));
  }, [data, category, search]);

  const goTo = (path: string) => { window.history.pushState({}, '', path); setRoute(parsePath()); window.scrollTo(0, 0); };
  const backToStore = () => { setPlaced(null); goTo(`/catalogo/${encodeURIComponent(slug)}`); setReload((value) => value + 1); };
  const onOrdered = (order: StoreOrder) => {
    setPlaced(order);
    setCartOpen(false);
    goTo(`/catalogo/${encodeURIComponent(slug)}/pedido/${encodeURIComponent(order.token)}`);
    if (order.paymentUrl) window.location.assign(order.paymentUrl);
  };

  if (!store) {
    return (
      <div className="nvs nvs-state">
        {failure ? <><h1>Ups</h1><p role="alert">{failure}</p><button type="button" className="nvs-primary" onClick={() => setReload((value) => value + 1)}>Reintentar</button></>
          : <div className="nvs-loader" role="status" aria-label="Cargando la tienda"><i /><i /><i /></div>}
      </div>
    );
  }

  const theme = {
    '--nvs-brand': store.primaryColor, '--nvs-on-brand': getReadableForeground(store.primaryColor),
    '--nvs-accent': store.accentColor, '--nvs-on-accent': getReadableForeground(store.accentColor),
  } as CSSProperties;
  const featured = data.products.filter((product) => product.featured && product.image).slice(0, 3);
  const heroImages = store.cover ? [] : featured;

  return (
    <div className={`nvs nvs-${store.template.toLowerCase()}`} style={theme} data-no-action-lock>
      {store.announcement && <p className="nvs-announcement"><span>{store.announcement}</span></p>}
      <header className="nvs-bar">
        <button type="button" className="nvs-identity" onClick={backToStore}>
          {store.logo && <img src={store.logo} alt="" />}
          <span>{store.name}</span>
        </button>
        <button type="button" className="nvs-cart-button" onClick={() => setCartOpen(true)} aria-label={`Abrir carrito, ${formatQuantityNumber(cart.count, true)} productos`}>
          <ShoppingBag aria-hidden="true" /><span>Carrito</span>{cart.count > 0 && <b key={cart.count}>{formatQuantityNumber(cart.count, true)}</b>}
        </button>
      </header>

      {token ? <OrderStatus key={token} store={store} token={token} initial={placed?.token === token ? placed : null} onBack={backToStore} /> : (
        <>
          <section className={`nvs-hero ${store.cover ? 'has-cover' : ''}`} style={store.cover ? { backgroundImage: `url("${store.cover.replace(/"/g, '%22')}")` } : undefined}>
            <div className="nvs-hero-copy">
              <h1>{store.name}</h1>
              {store.tagline && <p>{store.tagline}</p>}
              <a href="#productos" className="nvs-hero-link">Ver productos ↓</a>
            </div>
            {heroImages.length > 0 && (
              <div className={`nvs-hero-stack count-${heroImages.length}`}>
                {heroImages.map((product) => <button key={product.id} type="button" onClick={() => setOpen(product)} aria-label={`Ver ${product.name}`}><img src={product.image!} alt="" /><span>{product.name}</span></button>)}
              </div>
            )}
          </section>

          <nav className="nvs-filters" aria-label="Filtrar productos">
            <label className="nvs-search">
              <Search aria-hidden="true" />
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar producto" aria-label="Buscar producto" />
              {search && <button type="button" onClick={() => setSearch('')} aria-label="Borrar búsqueda"><X aria-hidden="true" /></button>}
            </label>
            {categories.length > 1 && (
              <div className="nvs-chips">
                <button type="button" aria-pressed={!category} onClick={() => setCategory(null)}>Todo</button>
                {categories.map((name) => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>)}
              </div>
            )}
          </nav>

          <main id="productos" className="nvs-grid">
            {visible.map((product, index) => (
              <ProductCard key={product.id} product={product} store={store} index={index} onOpen={() => setOpen(product)}
                onQuickAdd={() => {
                  const inCart = cart.lines.find((line) => line.productId === product.id)?.quantity || 0;
                  if (!store.allowOutOfStock && product.units !== null && inCart >= product.units) { setToast('Ya tienes todo lo disponible'); return; }
                  cart.add(product.id, null);
                  setToast(`${product.name} agregado`);
                }} />
            ))}
            {!visible.length && <p className="nvs-none">{data.products.length ? 'No encontramos productos con esa búsqueda.' : 'Muy pronto publicaremos nuestros productos.'}</p>}
          </main>
        </>
      )}

      <footer className="nvs-foot"><span>{store.name}</span><span>Tienda creada con NovaHub</span></footer>

      {!token && cart.count > 0 && !cartOpen && !open && (
        <button type="button" className="nvs-floating" onClick={() => setCartOpen(true)}>Ver pedido · {formatQuantityNumber(cart.count, true)}</button>
      )}
      {store.whatsapp && !cartOpen && !open && (
        <a className="nvs-whatsapp" href={whatsappLink(store.whatsapp, `Hola ${store.name}, tengo una consulta.`)} target="_blank" rel="noreferrer" aria-label="Escribir por WhatsApp"><MessageCircle aria-hidden="true" /></a>
      )}
      {open && <ProductSheet product={open} store={store} cart={cart} onClose={() => setOpen(null)} onAdded={() => { setToast(`${open.name} agregado`); setOpen(null); }} />}
      {cartOpen && <CartDrawer store={store} cart={cart} onClose={() => setCartOpen(false)} onOrdered={onOrdered} />}
      <div className="nvs-toast" role="status" aria-live="polite">{toast && <span key={toast}>{toast}</span>}</div>
    </div>
  );
}
