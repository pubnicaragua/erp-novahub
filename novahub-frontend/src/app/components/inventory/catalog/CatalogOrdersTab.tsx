import { useState } from 'react';
import { MessageCircle, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Badge } from '../../ui/badge';
import { Skeleton } from '../../ui/skeleton';
import { ErrorState, NativeSelect } from '../../organizacion/OrgBits';
import { errorMessage } from '../../organizacion/organizacion.utils';
import { toast } from '@/app/services/toast';
import { useTenantQuery } from '../../../hooks/useTenantQuery';
import { digitalCatalogService, type CatalogOrderRow } from '../../../services/digital-catalog.service';
import { formatPrice, whatsappLink } from '../../public/catalog/storeUtils';
import { formatQuantityNumber } from '../../../utils/currency';

const STATUS: Record<CatalogOrderRow['status'], string> = { NEW: 'Nuevo', ACCEPTED: 'Aceptado', COMPLETED: 'Entregado', CANCELLED: 'Cancelado' };
const PAYMENT: Record<CatalogOrderRow['paymentMethod'], string> = { CARD: 'Tarjeta', TRANSFER: 'Transferencia', ON_DELIVERY: 'Al recibir' };

export function CatalogOrdersTab({ canEdit, canConvert, onChanged }: { canEdit: boolean; canConvert: boolean; onChanged: () => void }) {
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);
  const query = useTenantQuery(['digital-catalog', 'orders', status, page], (signal) => digitalCatalogService.orders({ status, page }, signal), { refetchInterval: 30_000 });
  const rows = query.data?.rows || [];
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

  const run = async (id: string, action: () => Promise<unknown>, message: (result: any) => string) => {
    setBusy(id);
    try {
      const result = await action();
      toast.success(message(result));
      setCancelling(null);
      await query.refetch();
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <NativeSelect value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Estado del pedido" className="h-10 w-48">
          <option value="ALL">Todos los pedidos</option>
          {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </NativeSelect>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}><RefreshCw className="size-4" />Actualizar</Button>
      </div>
      {query.isLoading && <Skeleton className="h-48 w-full" />}
      {query.error && <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />}
      {query.data && !rows.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Todavía no hay pedidos aquí. Comparte el enlace de tu tienda.</p>}
      {rows.map((order) => (
        <article key={order.id} className="space-y-2 rounded-xl border border-border/60 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{order.number}</strong>
            <Badge variant={order.status === 'NEW' ? 'default' : 'outline'}>{STATUS[order.status]}</Badge>
            <Badge variant="outline" className={order.paymentStatus === 'PAID' ? 'border-emerald-500 text-emerald-600' : order.paymentStatus === 'FAILED' ? 'border-destructive text-destructive' : ''}>
              {PAYMENT[order.paymentMethod]} · {order.paymentStatus === 'PAID' ? 'Pagado' : order.paymentStatus === 'FAILED' ? 'No se completó' : 'Sin pagar'}
            </Badge>
            <span className="text-xs text-muted-foreground">{new Date(order.createdAt).toLocaleString('es-NI')}{order.source === 'API' ? ' · desde tu web' : ''}</span>
            <strong className="ml-auto tabular-nums">{formatPrice(order.total, order.currency)}</strong>
          </div>
          <p className="break-words text-sm">
            <strong>{order.customerName}</strong> · {order.customerPhone}{order.customerEmail ? ` · ${order.customerEmail}` : ''}
            <br />{order.fulfillment === 'DELIVERY' ? `Envío a: ${order.address}` : 'Retira en el local'}{order.notes ? ` · Nota: ${order.notes}` : ''}
          </p>
          <ul className="text-sm text-muted-foreground">
            {order.items.map((item, index) => <li key={index}>{formatQuantityNumber(item.quantity, true)} × {item.name}{item.variantName ? ` · ${item.variantName}` : ''} — {formatPrice(item.total, order.currency)}</li>)}
            {order.deliveryFee > 0 && <li>Envío — {formatPrice(order.deliveryFee, order.currency)}</li>}
          </ul>
          {order.paidNote && <p className="text-xs text-muted-foreground">{order.paidNote}</p>}
          {order.cancelReason && <p className="text-xs text-destructive">Cancelado: {order.cancelReason}</p>}
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><a href={whatsappLink(order.customerPhone, `Hola ${order.customerName}, recibimos tu pedido ${order.number}.`)} target="_blank" rel="noreferrer"><MessageCircle className="size-4" />WhatsApp</a></Button>
            {order.paymentMethod === 'CARD' && order.paymentStatus !== 'PAID' && <Button type="button" size="sm" variant="outline" disabled={busy === order.id} onClick={() => void run(order.id, () => digitalCatalogService.verifyPayment(order.id), (result) => (result.paymentStatus === 'PAID' ? 'Poket confirmó el pago.' : 'Poket todavía no reporta el pago.'))}>Verificar pago</Button>}
            {canEdit && order.paymentMethod !== 'CARD' && order.paymentStatus !== 'PAID' && order.status !== 'CANCELLED' && <Button type="button" size="sm" variant="outline" disabled={busy === order.id} onClick={() => void run(order.id, () => digitalCatalogService.updateOrder(order.id, { markPaid: true }), () => 'Marcado como pagado.')}>Ya me pagó</Button>}
            {canConvert && !order.salesOrderNumber && order.status !== 'CANCELLED' && <Button type="button" size="sm" disabled={busy === order.id} onClick={() => void run(order.id, () => digitalCatalogService.convert(order.id), (result) => `Orden de venta ${result.salesOrderNumber} creada en borrador.`)}>Crear orden de venta</Button>}
            {order.salesOrderNumber && <Badge variant="secondary">Orden de venta {order.salesOrderNumber}</Badge>}
            {canEdit && order.status === 'ACCEPTED' && <Button type="button" size="sm" variant="outline" disabled={busy === order.id} onClick={() => void run(order.id, () => digitalCatalogService.updateOrder(order.id, { status: 'COMPLETED' }), () => 'Marcado como entregado.')}>Entregado</Button>}
            {canEdit && order.status === 'NEW' && <Button type="button" size="sm" variant="outline" disabled={busy === order.id} onClick={() => void run(order.id, () => digitalCatalogService.updateOrder(order.id, { status: 'ACCEPTED' }), () => 'Pedido aceptado.')}>Aceptar</Button>}
            {canEdit && (order.status === 'NEW' || order.status === 'ACCEPTED') && <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelling({ id: order.id, reason: '' })}>Cancelar</Button>}
          </div>
          {cancelling?.id === order.id && (
            <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void run(order.id, () => digitalCatalogService.updateOrder(order.id, { status: 'CANCELLED', reason: cancelling.reason }), () => 'Pedido cancelado.'); }}>
              <Input required autoFocus maxLength={200} value={cancelling.reason} onChange={(event) => setCancelling({ id: order.id, reason: event.target.value })} placeholder="¿Por qué se cancela?" aria-label="Motivo de cancelación" className="min-w-[200px] flex-1" />
              <Button type="submit" size="sm" variant="destructive" disabled={busy === order.id}>Confirmar cancelación</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCancelling(null)}>Volver</Button>
              {order.paymentStatus === 'PAID' && <p className="w-full text-xs font-semibold text-amber-600">Este pedido ya está pagado: cancelar no devuelve el dinero. Coordina el reembolso con Poket o con el cliente.</p>}
            </form>
          )}
        </article>
      ))}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span>Página {page} de {pages}</span>
          <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
        </div>
      )}
    </div>
  );
}
