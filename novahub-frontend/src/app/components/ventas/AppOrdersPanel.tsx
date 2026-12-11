import { Table } from "@/app/components/ui/table";
import { useCallback, useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { api } from '../../services/api';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { Button } from '../ui/button';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AppOrderRouteMap } from './AppOrderRouteMap';
import { formatCurrencyAmount, getCurrencySymbol } from '../../utils/currency';

interface Stage { id: string; name: string; position: number; color: string; kind: string; driverCanSet: boolean; active: boolean }
interface AppOrder {
  id: string; number?: string; externalReference: string; total: number; currency?: string;
  customer?: { name: string } | null;
  stage?: { id: string; name: string; color: string; kind: string };
  paymentStatus: string; advanceAmount: number | null; paymentSource: 'MANUAL' | 'INVOICE';
  invoices: Array<{ id: string; number: string }>;
  evidence: Array<{ id: string; kind: string; receivedBy: string | null; uploadedBy: string }>;
  delivery: { address: string | null; date: string | null; windowFrom: string | null; windowTo: string | null };
  paymentMethod: string | null;
  assignments: Array<{
    driver: { name: string; phone: string | null } | null;
    vehicle: { code: string | null; plate: string | null; name: string | null } | null;
    origin: string | null; destination: string | null; remisionNumber: string | null;
  }>;
  driver: { name: string; lat: number | null; lng: number | null; locationAt: string | null } | null;
  totalMinutes: number;
  timeline: Array<{ stageName: string; at: string; minutes: number; by: string; note: string | null; reason: string | null }>;
}
interface Board { stages: Stage[]; orders: AppOrder[]; canConfigure: boolean }
interface AppClient { id: string; name: string; clientId: string; active: boolean; lastUsedAt: string | null; webhookUrl: string | null }
interface Secret { clientId: string; clientSecret: string }

const PAYMENTS: Record<string, string> = { PENDING: 'Sin pagar', PAID: 'Pagado', CREDIT: 'A crédito', ADVANCE: 'Con anticipo' };
const EVIDENCE: Record<string, string> = { PHOTO: 'Foto', SIGNATURE: 'Firma', DOCUMENT: 'Documento' };
const METHODS: Record<string, string> = { CASH: 'Efectivo', TRANSFER: 'Transferencia', CHECK: 'Cheque', CREDIT: 'Crédito' };
const REASONS: Record<string, string> = { CUSTOMER_ABSENT: 'Cliente ausente', WRONG_ADDRESS: 'Dirección incorrecta', REJECTED: 'El cliente rechazó', OTHER: 'Otro motivo' };
const field = 'h-9 rounded-lg border border-border bg-background px-2 text-sm';
const duration = (minutes: number) => (minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`);
const message = (error: unknown) => (error instanceof Error ? error.message : 'No se pudo completar la acción.');

/** La ventana se abre antes de pedir el enlace para que el navegador no la bloquee. */
async function openFile(path: string) {
  const tab = window.open('', '_blank');
  try {
    const { url } = await api.get<{ url: string }>(path);
    if (tab) { tab.opener = null; tab.location.href = url; } else window.location.assign(url);
  } catch (error) {
    tab?.close();
    toast.error(message(error));
  }
}

function OrderTimeline({ order }: { order: AppOrder }) {
  return (
    <>
      {order.timeline.map((event, index) => (
        <li key={index}>
          <strong>{event.stageName}</strong> · {new Date(event.at).toLocaleString('es-NI')} · {duration(event.minutes)} · {event.by}
          {(event.reason || event.note) && <span className="block text-muted-foreground">{[event.reason && (REASONS[event.reason] ?? event.reason), event.note].filter(Boolean).join(': ')}</span>}
        </li>
      ))}
    </>
  );
}

function DispatchInfo({ order }: { order: AppOrder }) {
  const { date, windowFrom, windowTo, address } = order.delivery;
  const when = [
    date && new Date(date).toLocaleDateString('es-NI', { timeZone: 'UTC' }),
    windowFrom && `desde ${windowFrom}`,
    windowTo && `hasta ${windowTo}`,
  ].filter(Boolean).join(' ');
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {address && <p>Entrega: {address}</p>}
      {when && <p>Pidió recibir: {when}</p>}
      {order.paymentMethod && <p>Forma de pago elegida: {METHODS[order.paymentMethod] ?? order.paymentMethod}</p>}
      {order.assignments.map((item, index) => (
        <p key={index}>
          Reparto: {[
            item.remisionNumber && `remisión ${item.remisionNumber}`,
            item.driver && [item.driver.name, item.driver.phone].filter(Boolean).join(' '),
            item.vehicle && (item.vehicle.plate || item.vehicle.code || item.vehicle.name),
            [item.origin, item.destination].filter(Boolean).join(' → '),
          ].filter(Boolean).join(' · ') || 'sin datos en la remisión'}
        </p>
      ))}
      {!order.assignments.length && <p>Sin conductor: llene la remisión en la orden de venta.</p>}
    </div>
  );
}

/** Seguimiento dentro de la orden de venta; no aparece si el pedido no llegó desde la app. */
export function AppOrderTrackingBlock({ orderId }: { orderId: string | null }) {
  const enabled = useEnabledTenantFeatures().has('SALES_APP_ORDER_TRACKING');
  const [data, setData] = useState<{ order: AppOrder | null; stages: Stage[] } | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    if (!enabled || !orderId) return;
    setData(await api.get<{ order: AppOrder | null; stages: Stage[] }>(`/app-orders/order/${orderId}`));
  }, [enabled, orderId]);
  useEffect(() => { setData(null); setNote(''); void load().catch(() => undefined); }, [load]);

  const order = data?.order;
  if (!data || !order || order.id !== orderId) return null;
  const change = async (stageId: string) => {
    try {
      await api.patch(`/app-orders/${order.id}/stage`, { stageId, note: note.trim() || undefined });
      setNote('');
      await load();
    } catch (error) { toast.error(message(error)); }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-border/50 bg-card p-6">
      <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Seguimiento del pedido de la app</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="size-3 rounded-full" style={{ backgroundColor: order.stage?.color }} />
        <Input aria-label="Nota del cambio de estado" className="h-9 min-w-[10rem] flex-1" placeholder="Nota (opcional, antes de cambiar)" value={note} onChange={(event) => setNote(event.target.value)} />
        <select aria-label="Estado del pedido" className={field} value={order.stage?.id ?? ''} onChange={(event) => void change(event.target.value)}>
          {data.stages.filter((stage) => stage.active || stage.id === order.stage?.id).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
        </select>
      </div>
      <DispatchInfo order={order} />
      <ol className="space-y-1 text-xs"><OrderTimeline order={order} /></ol>
    </div>
  );
}

export function AppOrdersButton({ asMenuItem = false }: { asMenuItem?: boolean }) {
  const enabled = useEnabledTenantFeatures().has('SALES_APP_ORDER_TRACKING');
  const [open, setOpen] = useState(false);
  if (!enabled) return null;
  return (
    <>
      {asMenuItem ? (
        <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setOpen(true); }}><Smartphone className="size-4" /> Pedidos de la app</DropdownMenuItem>
      ) : (
        <Button variant="outline" className="h-10 rounded-xl" onClick={() => setOpen(true)}><Smartphone className="mr-2 size-4" />Pedidos de la app</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Pedidos de la app</DialogTitle>
            <DialogDescription>Estado, pago, tiempos y ubicación del conductor. El cobro se registra en la factura; aquí la marca manual es solo seguimiento.</DialogDescription>
          </DialogHeader>
          {open && <AppOrdersBoard />}
        </DialogContent>
      </Dialog>
    </>
  );
}

interface WorkerTime { name: string; changes: number; orders: number; avgMinutes: number; maxMinutes: number }

function ResponseTimes() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [workers, setWorkers] = useState<WorkerTime[] | null>(null);

  useEffect(() => {
    let current = true;
    setWorkers(null);
    const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
    api.get<{ workers: WorkerTime[] }>(`/app-orders/report${query ? `?${query}` : ''}`)
      .then((report) => { if (current) setWorkers(report.workers); })
      .catch((error) => { if (current) { setWorkers([]); toast.error(message(error)); } });
    return () => { current = false; };
  }, [from, to]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">Desde <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="flex items-center gap-2">Hasta <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      <p className="text-xs text-muted-foreground">Tiempo que esperó cada pedido hasta que la persona lo movió de estado. Incluye noches y fines de semana. Sin fechas: últimos 30 días.</p>
      {!workers && <p className="py-4 text-center text-sm text-muted-foreground">Cargando…</p>}
      {workers && !workers.length && <p className="py-4 text-center text-sm text-muted-foreground">No hay cambios de estado en esas fechas.</p>}
      {workers && workers.length > 0 && (
        <div className="w-full min-w-0 max-w-full overflow-x-auto focus-visible:outline-primary" tabIndex={0} role="region" aria-label="Partidas del pedido">
          <Table bare responsiveCards={false} copyableCells={false} className="w-full min-w-[32rem] text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Persona</th><th>Cambios</th><th>Pedidos</th><th>Promedio</th><th>Más lento</th></tr></thead>
            <tbody>
              {workers.map((worker) => (
                <tr key={worker.name} className="border-t border-border">
                  <td className="py-2 font-medium">{worker.name}</td><td>{worker.changes}</td><td>{worker.orders}</td><td>{duration(worker.avgMinutes)}</td><td>{duration(worker.maxMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

function AppOrdersBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [tab, setTab] = useState<'orders' | 'times' | 'stages' | 'apps'>('orders');
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(() => api.get<Board>('/app-orders').then(setBoard).catch((error) => toast.error(message(error))), []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const run = async (action: () => Promise<unknown>) => {
    try { await action(); await load(); } catch (error) { toast.error(message(error)); }
  };

  if (!board) return <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>;
  const activeStages = board.stages.filter((stage) => stage.active);
  const delivered = board.orders.filter((order) => order.stage?.kind === 'DELIVERED');
  const average = delivered.length ? Math.round(delivered.reduce((sum, order) => sum + order.totalMinutes, 0) / delivered.length) : 0;

  return (
    <div className="space-y-4">
      {board.canConfigure && (
        <div className="flex gap-2">
          {([['orders', 'Pedidos'], ['times', 'Tiempos de respuesta'], ['stages', 'Estados'], ['apps', 'Conexión de la app']] as const).map(([id, label]) => (
            <Button key={id} size="sm" variant={tab === id ? 'default' : 'outline'} onClick={() => setTab(id)}>{label}</Button>
          ))}
        </div>
      )}

      {tab === 'orders' && (
        <>
          <p className="text-sm text-muted-foreground">{board.orders.length} pedidos · {delivered.length} entregados{delivered.length ? ` · promedio hasta la entrega: ${duration(average)}` : ''}</p>
          {!board.orders.length && <p className="py-8 text-center text-sm text-muted-foreground">Todavía no ha llegado ningún pedido desde la app.</p>}
          {board.orders.map((order) => (
            <div key={order.id} className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(selected === order.id ? null : order.id)}>
                  <span className="block truncate text-sm font-bold">{order.number} · {order.customer?.name ?? 'Sin cliente'}</span>
                  <span className="block text-xs text-muted-foreground">{order.externalReference} · {formatCurrencyAmount(order.total, order.currency || 'NIO')} · {duration(order.totalMinutes)}</span>
                </button>
                <span className="size-3 rounded-full" style={{ backgroundColor: order.stage?.color }} />
                <select aria-label="Estado del pedido" className={field} value={order.stage?.id ?? ''} onChange={(event) => void run(() => api.patch(`/app-orders/${order.id}/stage`, { stageId: event.target.value }))}>
                  {board.stages.filter((stage) => stage.active || stage.id === order.stage?.id).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                </select>
                {order.paymentSource === 'INVOICE' && order.paymentStatus !== 'PENDING' && order.paymentStatus !== 'CREDIT'
                  ? <span className="text-xs font-bold">{PAYMENTS[order.paymentStatus]}{order.advanceAmount ? ` ${formatCurrencyAmount(order.advanceAmount, order.currency || 'NIO')}` : ''} (según factura)</span>
                  : <PaymentControl order={order} onSave={(body) => run(() => api.patch(`/app-orders/${order.id}/payment`, body))} />}
              </div>
              {selected === order.id && (
                <div className="grid gap-3 md:grid-cols-2">
                  <ol className="space-y-1 text-xs">
                    <OrderTimeline order={order} />
                    <li className="pt-2"><DispatchInfo order={order} /></li>
                    <li className="flex flex-wrap gap-2 pt-2">
                      {order.evidence.map((item) => (
                        <Button key={item.id} size="sm" variant="outline" onClick={() => void openFile(`/app-orders/${order.id}/evidence/${item.id}`)}>
                          {EVIDENCE[item.kind] ?? item.kind}{item.receivedBy ? `: ${item.receivedBy}` : ''}
                        </Button>
                      ))}
                      {order.invoices.length > 0 && <Button size="sm" variant="outline" onClick={() => void openFile(`/app-orders/${order.id}/invoice-pdf`)}>Factura PDF</Button>}
                    </li>
                  </ol>
                  <AppOrderRouteMap orderId={order.id} label={order.driver ? `Conductor: ${order.driver.name}` : 'Recorrido'} />
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {tab === 'stages' && <StagesEditor stages={board.stages} nextPosition={activeStages.length ? Math.max(...board.stages.map((stage) => stage.position)) + 1 : 0} run={run} />}
      {tab === 'apps' && <AppsEditor />}
      {tab === 'times' && <ResponseTimes />}
    </div>
  );
}

function PaymentControl({ order, onSave }: { order: AppOrder; onSave: (body: { paymentStatus: string; advanceAmount?: number }) => Promise<unknown> }) {
  const [status, setStatus] = useState(order.paymentStatus);
  const [amount, setAmount] = useState(String(order.advanceAmount ?? ''));
  useEffect(() => { setStatus(order.paymentStatus); setAmount(String(order.advanceAmount ?? '')); }, [order.paymentStatus, order.advanceAmount]);
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Estado del pago"
        className={field}
        value={status}
        onChange={(event) => {
          setStatus(event.target.value);
          if (event.target.value !== 'ADVANCE') void onSave({ paymentStatus: event.target.value });
        }}
      >
        {Object.entries(PAYMENTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {status === 'ADVANCE' && (
        <>
          <Input aria-label={`Monto del anticipo (${getCurrencySymbol(order.currency || 'NIO')})`} type="number" min="0" className="h-9 w-28" placeholder={getCurrencySymbol(order.currency || 'NIO')} value={amount} onChange={(event) => setAmount(event.target.value)} currencyPrecision />
          <Button size="sm" disabled={!(Number(amount) > 0)} onClick={() => void onSave({ paymentStatus: 'ADVANCE', advanceAmount: Number(amount) })}>Guardar</Button>
        </>
      )}
    </div>
  );
}

function StagesEditor({ stages, nextPosition, run }: { stages: Stage[]; nextPosition: number; run: (action: () => Promise<unknown>) => Promise<void> }) {
  const [name, setName] = useState('');
  const body = (stage: Stage, changes: Partial<Stage>) => {
    const { name: stageName, position, color, kind, driverCanSet, active } = { ...stage, ...changes };
    return { name: stageName, position, color, kind, driverCanSet, active };
  };
  const save = (stage: Stage, changes: Partial<Stage>) => run(() => api.patch(`/app-orders/stages/${stage.id}`, body(stage, changes)));
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">El primer estado activo es con el que entra cada pedido. Los estados no se borran: se desactivan.</p>
      {stages.map((stage) => (
        <div key={stage.id} className="flex flex-wrap items-center gap-2">
          <Input aria-label="Orden" type="number" min="0" className="h-9 w-16" defaultValue={stage.position} onBlur={(event) => { const position = Number(event.target.value); if (position !== stage.position) void save(stage, { position }); }} />
          <Input aria-label="Nombre del estado" className="h-9 min-w-[12rem] flex-1" defaultValue={stage.name} onBlur={(event) => { const value = event.target.value.trim(); if (value.length >= 2 && value !== stage.name) void save(stage, { name: value }); }} />
          <input aria-label="Color" type="color" className="h-9 w-10" defaultValue={stage.color} onBlur={(event) => { if (event.target.value !== stage.color) void save(stage, { color: event.target.value }); }} />
          <select aria-label="Tipo" className={field} value={stage.kind} onChange={(event) => void save(stage, { kind: event.target.value })}>
            <option value="OPEN">En curso</option><option value="DELIVERED">Entrega</option><option value="CANCELLED">Cancelación</option><option value="INCIDENT">Incidencia</option>
          </select>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={stage.driverCanSet} onChange={(event) => void save(stage, { driverCanSet: event.target.checked })} />Lo marca el conductor</label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={stage.active} onChange={(event) => void save(stage, { active: event.target.checked })} />Activo</label>
        </div>
      ))}
      <div className="flex gap-2 pt-2">
        <Input className="h-9" placeholder="Nuevo estado" value={name} onChange={(event) => setName(event.target.value)} />
        <Button size="sm" disabled={name.trim().length < 2} onClick={() => void run(() => api.post('/app-orders/stages', { name: name.trim(), position: nextPosition })).then(() => setName(''))}>Agregar</Button>
      </div>
    </div>
  );
}

function AppsEditor() {
  const [apps, setApps] = useState<AppClient[]>([]);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState<Secret | null>(null);
  const load = useCallback(() => api.get<AppClient[]>('/app-orders/clients').then(setApps).catch((error) => toast.error(message(error))), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (action: () => Promise<Secret | unknown>, showSecret = false) => {
    try {
      const result = await action();
      if (showSecret) setSecret(result as Secret);
      await load();
    } catch (error) { toast.error(message(error)); }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">La credencial no vence. Va en el servidor de la app, nunca en el teléfono. La clave secreta se muestra una sola vez.</p>
      {secret && (
        <div className="space-y-1 rounded-xl border border-primary p-3 text-xs">
          <p className="font-bold">Cópielos ahora y entréguelos por un canal seguro:</p>
          <p className="break-all">client_id: <code>{secret.clientId}</code></p>
          <p className="break-all">client_secret: <code>{secret.clientSecret}</code></p>
          <Button size="sm" variant="outline" onClick={() => setSecret(null)}>Ya los guardé</Button>
        </div>
      )}
      {apps.map((app) => (
        <div key={app.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2 text-sm">
          <span className="min-w-0 flex-1"><strong>{app.name}</strong> · {app.active ? 'Activa' : 'Pausada'}<span className="block break-all text-xs text-muted-foreground">{app.clientId} · {app.lastUsedAt ? `último uso ${new Date(app.lastUsedAt).toLocaleString('es-NI')}` : 'sin uso todavía'}</span></span>
          <Button size="sm" variant="outline" onClick={() => { if (window.confirm('La clave secreta actual dejará de servir. ¿Generar una nueva?')) void run(() => api.post(`/app-orders/clients/${app.id}/rotate`, {}), true); }}>Cambiar clave</Button>
          <Button size="sm" variant="outline" onClick={() => void run(() => api.patch(`/app-orders/clients/${app.id}`, { active: !app.active }))}>{app.active ? 'Pausar' : 'Reactivar'}</Button>
          <WebhookEditor app={app} onSaved={load} />
        </div>
      ))}
      <div className="flex gap-2">
        <Input className="h-9" placeholder="Nombre de la app (ej. App DINICO)" value={name} onChange={(event) => setName(event.target.value)} />
        <Button size="sm" disabled={name.trim().length < 2} onClick={() => void run(() => api.post('/app-orders/clients', { name: name.trim() }), true).then(() => setName(''))}>Crear credencial</Button>
      </div>
    </div>
  );
}

/** Dirección del servidor de la app que recibe cada cambio de estado, para que mande las notificaciones. */
function WebhookEditor({ app, onSaved }: { app: AppClient; onSaved: () => Promise<unknown> }) {
  const [url, setUrl] = useState(app.webhookUrl ?? '');
  const [secret, setSecret] = useState<string | null>(null);
  const save = async () => {
    try {
      const result = await api.patch<{ webhookSecret: string | null }>(`/app-orders/clients/${app.id}/webhook`, { url: url.trim() });
      setSecret(result.webhookSecret);
      toast.success(url.trim() ? 'Avisos activados.' : 'Avisos desactivados.');
      await onSaved();
    } catch (error) { toast.error(message(error)); }
  };
  return (
    <div className="w-full space-y-1">
      <div className="flex gap-2">
        <Input aria-label="Dirección para avisos" className="h-9" placeholder="https:// dirección del servidor de la app para avisos" value={url} onChange={(event) => setUrl(event.target.value)} />
        <Button size="sm" variant="outline" disabled={!url.trim() && !app.webhookUrl} onClick={() => void save()}>Guardar avisos</Button>
      </div>
      {secret && <p className="break-all text-xs">Secreto de firma (va en el servidor de la app): <code>{secret}</code></p>}
    </div>
  );
}
