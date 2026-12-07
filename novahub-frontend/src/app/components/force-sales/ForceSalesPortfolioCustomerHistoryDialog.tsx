import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Banknote, CalendarClock, Check, ClipboardList, History, Link2, LoaderCircle, RefreshCw, Wallet } from 'lucide-react';
import { forceSalesPortfoliosService, type PortfolioCustomerHistory, type PortfolioCustomerHistoryPayment } from '../../services/force-sales-portfolios.service';
import { toast } from '../../services/toast';
import { useAuth } from '../../contexts/AuthContext';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { paymentMethodLabel } from '../../utils/paymentMethods';
import { formatCivilDateTime } from '../../utils/dateFormat';

type Props = {
  customerId: string | null;
  customerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const dateText = (value?: string | null) => value ? formatCivilDateTime(value, value) || new Date(value).toLocaleString('es-NI') : 'Fecha no disponible';
const moneyText = (value: number | string, currency: string) => `${currency} ${new Intl.NumberFormat('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0)}`;
const readableLabel = (value?: string | null) => value ? value.replace(/[_-]+/g, ' ').toLocaleLowerCase('es-NI').replace(/^./, (letter) => letter.toLocaleUpperCase('es-NI')) : '';

export function ForceSalesPortfolioCustomerHistoryDialog({ customerId, customerName, open, onOpenChange }: Props) {
  const { canPerform } = useAuth();
  const canReadPayments = canPerform('SALES_PAYMENTS', 'view');
  const canLinkPayments = canPerform('SALES_PAYMENTS', 'pay');
  const [history, setHistory] = useState<PortfolioCustomerHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [linkingPaymentId, setLinkingPaymentId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError('');
    try {
      setHistory(await forceSalesPortfoliosService.customerHistory(customerId));
    } catch {
      setError('No se pudo cargar el historial del cliente. Verifica tu acceso e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    if (open && customerId) void load();
    else if (!open) setHistory(null);
  }, [customerId, load, open]);

  const timeline = useMemo(() => [
    ...(history?.visits || []).map((visit) => ({ kind: 'visit' as const, date: visit.visitedAt, visit })),
    ...(history?.payments || []).map((payment) => ({ kind: 'payment' as const, date: payment.date || payment.createdAt, payment })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [history]);
  const currentHistory = history;

  const linkPayment = async (payment: PortfolioCustomerHistoryPayment, visitId: string) => {
    setLinkingPaymentId(payment.id);
    try {
      await forceSalesPortfoliosService.linkPaymentToVisit(visitId, payment.id);
      toast.success('Abono vinculado con la visita.');
      await load();
    } catch {
      toast.error('No se pudo vincular el abono. Puede que ya esté asociado con otra visita.');
    } finally {
      setLinkingPaymentId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-3xl p-0 sm:w-[calc(100vw-2rem)]">
        <div className="border-b border-border/70 bg-gradient-to-r from-primary/[0.08] via-card to-card px-4 py-4 sm:px-6 sm:py-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-left nh-module-title"><History className="size-5 text-primary" />Historial del cliente</DialogTitle>
            <DialogDescription className="break-words text-left">{customerName} · Abonos registrados y visitas de Fuerza Comercial.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-background/70 p-3"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Visitas</p><p className="mt-1 text-xl font-black">{history?.visits.length ?? '—'}</p></div>
            <div className="rounded-xl border border-border/70 bg-background/70 p-3"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Abonos</p><p className="mt-1 text-xl font-black">{canReadPayments ? history?.payments.length ?? '—' : '—'}</p></div>
            <div className="col-span-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-3 sm:col-span-1"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Estado del historial</p><p className="mt-1 text-sm font-bold text-primary">{loading ? 'Actualizando…' : 'Cronológico'}</p></div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {loading && <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Cargando historial…</div>}
          {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</div>}
          {!loading && !error && currentHistory && timeline.length === 0 && <div className="rounded-2xl border border-dashed border-border px-4 py-12 text-center"><ClipboardList className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-semibold">Todavía no hay visitas ni abonos registrados.</p></div>}
          {!loading && !error && currentHistory && timeline.length > 0 && <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-px before:bg-border/80 sm:before:left-[17px]">
            {timeline.map((item) => item.kind === 'visit' ? (
              <li key={`visit-${item.visit.id}`} className="relative pl-10 sm:pl-12">
                <span className="absolute left-0 top-3 flex size-8 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary sm:size-9"><CalendarClock className="size-4" /></span>
                <article className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm sm:p-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-bold">Visita registrada{item.visit.outcome ? ` · ${readableLabel(item.visit.outcome)}` : ''}</p><p className="mt-1 text-xs text-muted-foreground">{dateText(item.visit.visitedAt)}{item.visit.visitedBy?.name ? ` · ${item.visit.visitedBy.name}` : ''}</p></div><Badge variant="outline">Visita</Badge></div>
                  {(item.visit.notes || item.visit.prospect?.address) && <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-muted/35 p-3 text-sm text-muted-foreground">{[item.visit.notes, item.visit.prospect?.address].filter(Boolean).join(' · ')}</p>}
                  {currentHistory.payments.filter((payment) => payment.forceSalesVisitId === item.visit.id).map((payment) => <p key={payment.id} className="mt-2 flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.035] p-2 text-xs"><Check className="size-3.5 text-primary" />Abono {payment.number} vinculado · {moneyText(payment.amount, payment.currency)}</p>)}
                </article>
              </li>
            ) : (
              <li key={`payment-${item.payment.id}`} className="relative pl-10 sm:pl-12">
                <span className="absolute left-0 top-3 flex size-8 items-center justify-center rounded-full border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 sm:size-9"><Banknote className="size-4" /></span>
                <article className="min-w-0 rounded-2xl border border-border bg-card p-3.5 shadow-sm sm:p-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-bold">Abono {item.payment.number}</p><p className="mt-1 text-xs text-muted-foreground">{dateText(item.payment.date || item.payment.createdAt)} · {paymentMethodLabel(String(item.payment.method || '').toUpperCase())}</p></div><p className="shrink-0 text-right text-base font-black tabular-nums text-emerald-600">{moneyText(item.payment.amount, item.payment.currency)}</p></div>
                  <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                    <Badge variant="secondary">{item.payment.invoice?.customerLoan?.number ? `Préstamo ${item.payment.invoice.customerLoan.number}` : item.payment.invoice?.number ? `Factura ${item.payment.invoice.number}` : item.payment.creditNote?.number ? `Crédito ${item.payment.creditNote.number}` : 'Saldo general'}</Badge>
                    {item.payment.reference && <Badge variant="outline">Ref. {item.payment.reference}</Badge>}
                    {item.payment.forceSalesVisitId && <Badge className="gap-1"><Link2 className="size-3" />Visita vinculada</Badge>}
                  </div>
                  <details className="mt-3 rounded-xl border border-border/70 bg-muted/15 p-3">
                    <summary className="cursor-pointer text-xs font-bold text-primary">Ver detalle del pago</summary>
                    <div className="mt-3 grid min-w-0 gap-2 text-xs sm:grid-cols-2">
                      <p><span className="text-muted-foreground">Cuenta:</span> {item.payment.account?.name || 'No especificada'}</p>
                      <p><span className="text-muted-foreground">Banco:</span> {[item.payment.bankAccount?.bankName, item.payment.bankAccount?.accountNumber].filter(Boolean).join(' · ') || 'No especificado'}</p>
                      {item.payment.creditNote?.invoice?.number && <p><span className="text-muted-foreground">Factura de origen:</span> {item.payment.creditNote.invoice.number}</p>}
                      {!!item.payment.installmentAllocations?.length && <div className="sm:col-span-2"><p className="font-semibold">Cuotas abonadas</p><ul className="mt-1 space-y-1">{item.payment.installmentAllocations.map((allocation) => <li key={allocation.id}>Cuota #{allocation.installment?.installmentNumber}: {moneyText(Number(allocation.principalAmount) + Number(allocation.interestAmount), item.payment.currency)}{allocation.installment?.dueDate ? ` · vence ${dateText(allocation.installment.dueDate)}` : ''}</li>)}</ul></div>}
                      {item.payment.notes && <p className="whitespace-pre-wrap break-words sm:col-span-2"><span className="text-muted-foreground">Notas:</span> {item.payment.notes}</p>}
                    </div>
                  </details>
                  {!item.payment.forceSalesVisitId && canLinkPayments && currentHistory.visits.length > 0 && <label className="mt-3 flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-muted-foreground sm:flex-row sm:items-center"><span className="flex shrink-0 items-center gap-1.5"><Link2 className="size-3.5" />Vincular con visita</span><select disabled={linkingPaymentId === item.payment.id} defaultValue="" onChange={(event) => { if (event.target.value) void linkPayment(item.payment, event.target.value); }} className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm text-foreground"><option value="">{linkingPaymentId === item.payment.id ? 'Vinculando…' : 'Seleccionar visita'}</option>{currentHistory.visits.map((visit) => <option key={visit.id} value={visit.id}>{dateText(visit.visitedAt)}{visit.outcome ? ` · ${readableLabel(visit.outcome)}` : ''}</option>)}</select></label>}
                </article>
              </li>
            ))}
          </ol>}
          {!loading && !error && !canReadPayments && <p className="mt-4 rounded-xl border border-border bg-muted/25 p-3 text-xs text-muted-foreground">Tu rol permite ver las visitas, pero no tiene permiso para ver pagos recibidos.</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-border/70 px-4 py-3 sm:px-6"><Button type="button" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 size-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button><Button type="button" onClick={() => onOpenChange(false)}><Wallet className="mr-2 size-4" />Cerrar</Button></div>
      </DialogContent>
    </Dialog>
  );
}
