import { useEffect, useState } from 'react';
import { Check, Clock, CreditCard, MessageCircle, XCircle } from 'lucide-react';
import { catalogStoreService, type StoreInfo, type StoreOrder } from '../../../services/catalog-store.service';
import { formatPrice, whatsappLink } from './storeUtils';
import { formatQuantityNumber } from '../../../utils/currency';

const POLL_MS = 10_000;
const MAX_POLLS = 36;

/** Seguimiento del pedido. El «pagado» viene del servidor tras confirmarlo con Poket, nunca del regreso del navegador. */
export function OrderStatus({ store, token, initial, onBack }: { store: StoreInfo; token: string; initial: StoreOrder | null; onBack: () => void }) {
  const [order, setOrder] = useState<StoreOrder | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [polls, setPolls] = useState(0);
  const waiting = order?.paymentMethod === 'CARD' && order.paymentStatus === 'PENDING' && order.status !== 'CANCELLED';

  useEffect(() => {
    const controller = new AbortController();
    const delay = order ? POLL_MS : 0;
    if (order && (!waiting || polls >= MAX_POLLS)) return undefined;
    const timer = window.setTimeout(() => {
      catalogStoreService.order(store.slug, token, controller.signal)
        .then((next) => { setOrder((current) => ({ ...next, paymentError: current?.paymentError })); setError(null); })
        .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
        .finally(() => { if (!controller.signal.aborted) setPolls((value) => value + 1); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [store.slug, token, polls, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = async () => {
    setPaying(true);
    setError(null);
    try {
      const next = await catalogStoreService.pay(store.slug, token);
      setOrder(next);
      if (next.paymentUrl) window.location.assign(next.paymentUrl);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo iniciar el pago.');
    } finally {
      setPaying(false);
    }
  };

  if (!order) {
    return <main className="nvs-order">{error ? <><XCircle className="nvs-order-icon" aria-hidden="true" /><p role="alert">{error}</p><button type="button" className="nvs-primary" onClick={onBack}>Ir a la tienda</button></> : <p role="status">Buscando tu pedido…</p>}</main>;
  }
  const cancelled = order.status === 'CANCELLED';
  const paid = order.paymentStatus === 'PAID';
  const title = cancelled ? 'Pedido cancelado' : paid ? '¡Pago confirmado!' : waiting ? 'Falta tu pago' : '¡Pedido recibido!';
  const Icon = cancelled ? XCircle : waiting ? Clock : Check;

  return (
    <main className="nvs-order">
      <div className={`nvs-order-icon ${waiting ? 'is-waiting' : ''}`}><Icon aria-hidden="true" /></div>
      <h1 role="status">{title}</h1>
      <p className="nvs-order-number">{order.number}</p>
      <ul>
        {order.items.map((item, index) => <li key={index}><span>{formatQuantityNumber(item.quantity, true)} × {item.name}{item.variantName ? ` · ${item.variantName}` : ''}</span><b>{formatPrice(item.total, order.currency)}</b></li>)}
        {order.deliveryFee > 0 && <li><span>Envío</span><b>{formatPrice(order.deliveryFee, order.currency)}</b></li>}
        <li className="nvs-order-total"><span>Total</span><b>{formatPrice(order.total, order.currency)}</b></li>
      </ul>
      {order.paymentError && !order.paymentUrl && <p className="nvs-error" role="alert">{order.paymentError}</p>}
      {waiting && (
        <>
          {order.paymentUrl
            ? <a className="nvs-primary" href={order.paymentUrl}><CreditCard aria-hidden="true" /> Pagar con tarjeta</a>
            : <button type="button" className="nvs-primary" onClick={retry} disabled={paying}>{paying ? 'Preparando el pago…' : 'Intentar el pago'}</button>}
          <p className="nvs-hint">Después de pagar, esta página se actualiza sola cuando el banco lo confirma.</p>
        </>
      )}
      {order.paymentStatus === 'FAILED' && !cancelled && <p className="nvs-error" role="alert">El pago no se completó. Escríbele a la tienda para coordinarlo.</p>}
      {order.paymentMethod === 'TRANSFER' && !paid && !cancelled && store.payments.transferInstructions && (
        <div className="nvs-transfer"><strong>Datos para transferir</strong><p>{store.payments.transferInstructions}</p></div>
      )}
      {error && <p className="nvs-error" role="alert">{error}</p>}
      <div className="nvs-order-actions">
        {store.whatsapp && <a className="nvs-secondary" href={whatsappLink(store.whatsapp, `Hola, soy del pedido ${order.number} en ${store.name}.`)} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" /> Escribir por WhatsApp</a>}
        <button type="button" className="nvs-secondary" onClick={onBack}>Seguir comprando</button>
      </div>
      <p className="nvs-hint">Guarda esta página para ver el estado de tu pedido.</p>
    </main>
  );
}
