import { useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { catalogStoreService, type PaymentMethod, type StoreInfo, type StoreOrder } from '../../../services/catalog-store.service';
import { formatPrice, newIdempotencyKey, type Cart } from './storeUtils';
import { formatQuantityNumber } from '../../../utils/currency';
import { useDialog } from './useDialog';

const METHOD_LABEL: Record<PaymentMethod, [string, string]> = {
  CARD: ['Tarjeta', 'Pagas ahora en la página segura de Poket'],
  TRANSFER: ['Transferencia', 'Te mostramos los datos para transferir'],
  ON_DELIVERY: ['Al recibir', 'Pagas cuando recibas o retires'],
};

export function CartDrawer({ store, cart, onClose, onOrdered }: { store: StoreInfo; cart: Cart; onClose: () => void; onOrdered: (order: StoreOrder) => void }) {
  const methods = useMemo(() => ([
    store.payments.card && 'CARD', store.payments.transfer && 'TRANSFER', store.payments.onDelivery && 'ON_DELIVERY',
  ].filter(Boolean) as PaymentMethod[]), [store.payments]);
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', notes: '' });
  const [fulfillment, setFulfillment] = useState<'PICKUP' | 'DELIVERY'>(store.delivery.pickup ? 'PICKUP' : 'DELIVERY');
  const [method, setMethod] = useState<PaymentMethod>(methods[0]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La misma clave se reutiliza si el envío falla, para que un reintento no duplique el pedido.
  const attempt = useRef<{ key: string; signature: string } | null>(null);
  const ref = useDialog(onClose);
  const fee = fulfillment === 'DELIVERY' ? store.delivery.fee : 0;
  const field = (name: keyof typeof form) => ({ value: form[name], onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value })) });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || !cart.lines.length) return;
    setSending(true);
    setError(null);
    const body = {
      items: cart.lines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
      customer: { name: form.name.trim(), phone: form.phone.trim(), ...(form.email.trim() ? { email: form.email.trim() } : {}) },
      fulfillment, paymentMethod: method,
      ...(fulfillment === 'DELIVERY' ? { address: form.address.trim() } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    };
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature) attempt.current = { key: newIdempotencyKey(), signature };
    try {
      const order = await catalogStoreService.createOrder(store.slug, body, attempt.current.key);
      cart.clear();
      onOrdered(order);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo enviar el pedido.');
      setSending(false);
    }
  };

  return (
    <div className="nvs-overlay nvs-overlay-end" onClick={onClose}>
      <div ref={ref} className="nvs-drawer" role="dialog" aria-modal="true" aria-label="Tu pedido" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <header>
          {step === 'checkout' && <button type="button" className="nvs-icon" onClick={() => setStep('cart')} aria-label="Volver al carrito"><ArrowLeft aria-hidden="true" /></button>}
          <h2>{step === 'cart' ? 'Tu pedido' : 'Tus datos'}</h2>
          <button type="button" className="nvs-icon" onClick={onClose} aria-label="Cerrar"><X aria-hidden="true" /></button>
        </header>

        {!cart.lines.length ? (
          <div className="nvs-empty"><ShoppingBag aria-hidden="true" /><p>Tu carrito está vacío.</p><button type="button" className="nvs-primary" onClick={onClose}>Seguir viendo</button></div>
        ) : step === 'cart' ? (
          <>
            <ul className="nvs-lines">
              {cart.lines.map((line) => (
                <li key={line.key}>
                  <div>
                    <strong>{line.product.name}</strong>
                    {line.variant && <span>{line.variant.name}</span>}
                    <span>{formatPrice(line.price, store.currency)} c/u</span>
                  </div>
                  <div className="nvs-stepper" role="group" aria-label={`Cantidad de ${line.product.name}`}>
                    <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity - 1)} aria-label="Quitar uno"><Minus aria-hidden="true" /></button>
                    <output>{formatQuantityNumber(line.quantity, true)}</output>
                    <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity + 1)} disabled={line.quantity >= line.max} aria-label="Sumar uno"><Plus aria-hidden="true" /></button>
                  </div>
                  <b>{formatPrice(line.total, store.currency)}</b>
                </li>
              ))}
            </ul>
            <footer>
              <p className="nvs-total"><span>Subtotal</span><strong>{formatPrice(cart.total, store.currency)}</strong></p>
              <button type="button" className="nvs-primary" onClick={() => setStep('checkout')}>Continuar</button>
            </footer>
          </>
        ) : (
          <form onSubmit={submit} className="nvs-form">
            <div className="nvs-form-scroll">
              <label>Nombre<input required maxLength={120} autoComplete="name" {...field('name')} /></label>
              <label>Teléfono / WhatsApp<input required type="tel" inputMode="tel" maxLength={30} minLength={8} autoComplete="tel" {...field('phone')} /></label>
              <label>Correo <small>(opcional)</small><input type="email" maxLength={160} autoComplete="email" {...field('email')} /></label>
              {store.delivery.pickup && store.delivery.delivery && (
                <fieldset className="nvs-choices"><legend>Entrega</legend>
                  <button type="button" aria-pressed={fulfillment === 'PICKUP'} onClick={() => setFulfillment('PICKUP')}><strong>Retiro</strong><span>En el local</span></button>
                  <button type="button" aria-pressed={fulfillment === 'DELIVERY'} onClick={() => setFulfillment('DELIVERY')}><strong>Envío</strong><span>{store.delivery.fee > 0 ? formatPrice(store.delivery.fee, store.currency) : 'Sin costo'}</span></button>
                </fieldset>
              )}
              {fulfillment === 'DELIVERY' && <label>Dirección de entrega<textarea required rows={2} minLength={8} maxLength={400} autoComplete="street-address" {...field('address')} /></label>}
              <fieldset className="nvs-choices"><legend>¿Cómo vas a pagar?</legend>
                {methods.map((value) => (
                  <button key={value} type="button" aria-pressed={method === value} onClick={() => setMethod(value)}><strong>{METHOD_LABEL[value][0]}</strong><span>{METHOD_LABEL[value][1]}</span></button>
                ))}
              </fieldset>
              <label>Nota <small>(opcional)</small><textarea rows={2} maxLength={500} {...field('notes')} /></label>
            </div>
            <footer>
              {fee > 0 && <p className="nvs-total nvs-total-small"><span>Envío</span><span>{formatPrice(fee, store.currency)}</span></p>}
              <p className="nvs-total"><span>Total</span><strong>{formatPrice(cart.total + fee, store.currency)}</strong></p>
              {error && <p className="nvs-error" role="alert">{error}</p>}
              <button type="submit" className="nvs-primary" disabled={sending}>{sending ? 'Enviando…' : method === 'CARD' ? 'Continuar al pago' : 'Enviar pedido'}</button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
}
