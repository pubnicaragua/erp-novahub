import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Banknote, CalendarClock, Check, ChevronLeft, ChevronRight, ClipboardList, History, Link2, LoaderCircle, RefreshCw, Wallet } from 'lucide-react';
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 20 | 50>(10);

  const load = useCallback(async (requestedPage: number, requestedPageSize: number) => {
    if (!customerId) return;
    setLoading(true);
    setError('');
    try {
      const nextHistory = await forceSalesPortfoliosService.customerHistory(customerId, requestedPage, requestedPageSize);
      setHistory(nextHistory);
      setPage(nextHistory.pagination.page);
    } catch {
      setError('No se pudo cargar el historial del cliente. Verifica tu acceso e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    if (open && customerId) {
      setHistory(null);
      setPage(1);
      void load(1, pageSize);
    } else if (!open) {
      setHistory(null);
      setPage(1);
    }
  }, [customerId, load, open, pageSize]);

  const timeline = useMemo(() => [
    ...(history?.visits || []).map((visit) => ({ kind: 'visit' as const, date: visit.visitedAt, visit })),
    ...(history?.payments || []).map((payment) => ({ kind: 'payment' as const, date: payment.date || payment.createdAt, payment })),
  ].sort((a, b) => {
    const dateOrder = new Date(b.date).getTime() - new Date(a.date).getTime();
    if (Number.isFinite(dateOrder) && dateOrder !== 0) return dateOrder;
    const createdAt = (item: typeof a) => item.kind === 'visit' ? item.visit.createdAt || item.date : item.payment.createdAt || item.date;
    const createdAtOrder = new Date(createdAt(b)).getTime() - new Date(createdAt(a)).getTime();
    if (Number.isFinite(createdAtOrder) && createdAtOrder !== 0) return createdAtOrder;
    const id = (item: typeof a) => item.kind === 'visit' ? item.visit.id : item.payment.id;
    return id(b).localeCompare(id(a));
  }), [history]);
  const currentHistory = history;
  const totalItems = currentHistory?.pagination.total ?? 0;
  const totalPages = currentHistory?.pagination.totalPages ?? 1;
  const firstItem = totalItems ? (page - 1) * pageSize + 1 : 0;
  const lastItem = Math.min(page * pageSize, totalItems);

  const changePage = (nextPage: number) => {
    if (loading || nextPage < 1 || nextPage > totalPages) return;
    void load(nextPage, pageSize);
  };

  const changePageSize = (nextValue: string) => {
    const nextPageSize = Number(nextValue) as 10 | 20 | 50;
    if (![10, 20, 50].includes(nextPageSize)) return;
    setPageSize(nextPageSize);
    setPage(1);
  };

  const linkPayment = async (payment: PortfolioCustomerHistoryPayment, visitId: string) => {
    setLinkingPaymentId(payment.id);
    try {
      await forceSalesPortfoliosService.linkPaymentToVisit(visitId, payment.id);
      toast.success('Abono vinculado con la visita.');
      await load(page, pageSize);
    } catch {
      toast.error('No se pudo vincular el abono. Puede que ya esté asociado con otra visita.');
    } finally {
      setLinkingPaymentId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(92dvh,56rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-4xl gap-0 overflow-hidden rounded-2xl p-0 sm:h-[min(88dvh,56rem)] sm:w-[calc(100vw-2rem)]">
        <div className="sticky top-0 z-10 shrink-0 border-b border-border/70 bg-background/95 px-3 py-3 backdrop-blur sm:bg-gradient-to-r sm:from-primary/[0.08] sm:via-card sm:to-card sm:px-6 sm:py-5">
          <DialogHeader>
            <DialogTitle className="flex min-w-0 items-center gap-2 pr-10 text-left nh-module-title"><History className="size-5 shrink-0 text-primary" /><span className="min-w-0 break-words">Historial del cliente</span></DialogTitle>
            <DialogDescription className="break-words text-left">{customerName} · Abonos registrados y visitas de Fuerza Comercial.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-background/70 p-2.5 sm:p-3"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Visitas</p><p className="mt-1 text-xl font-black">{history?.pagination.totalVisits ?? '—'}</p></div>
            <div className="rounded-xl border border-border/70 bg-background/70 p-2.5 sm:p-3"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Abonos</p><p className="mt-1 text-xl font-black">{canReadPayments ? history?.pagination.totalPayments ?? '—' : '—'}</p></div>
            <div className="col-span-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-3 sm:col-span-1"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Estado del historial</p><p className="mt-1 text-sm font-bold text-primary">{loading ? 'Actualizando…' : 'Cronológico'}</p></div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-6 sm:py-5">
          {loading && <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Cargando historial…</div>}
          {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</div>}
          {!loading && !error && currentHistory && totalItems === 0 && <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-border px-4 py-10 text-center sm:min-h-64"><ClipboardList className="size-8 text-muted-foreground" /><p className="mt-3 font-semibold">Todavía no hay visitas ni abonos registrados.</p></div>}
          {!loading && !error && currentHistory && timeline.length > 0 && <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[14px] before:top-4 before:w-px before:bg-border/80 sm:before:left-[17px]">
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
                  {!item.payment.forceSalesVisitId && canLinkPayments && currentHistory.visitOptions.length > 0 && <label className="mt-3 flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-muted-foreground sm:flex-row sm:items-center"><span className="flex shrink-0 items-center gap-1.5"><Link2 className="size-3.5" />Vincular con visita</span><select disabled={linkingPaymentId === item.payment.id} defaultValue="" onChange={(event) => { if (event.target.value) void linkPayment(item.payment, event.target.value); }} className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm text-foreground"><option value="">{linkingPaymentId === item.payment.id ? 'Vinculando…' : 'Seleccionar visita'}</option>{currentHistory.visitOptions.map((visit) => <option key={visit.id} value={visit.id}>{dateText(visit.visitedAt)}{visit.outcome ? ` · ${readableLabel(visit.outcome)}` : ''}</option>)}</select></label>}
                </article>
              </li>
            ))}
          </ol>}
          {!loading && !error && !canReadPayments && <p className="mt-4 rounded-xl border border-border bg-muted/25 p-3 text-xs text-muted-foreground">Tu rol permite ver las visitas, pero no tiene permiso para ver pagos recibidos.</p>}
        </div>

        <div className="sticky bottom-0 z-10 shrink-0 space-y-3 border-t border-border/70 bg-background/95 px-3 py-3 backdrop-blur sm:px-6">
          {history && totalItems > 0 && <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground" aria-live="polite">{totalItems ? `Movimientos ${firstItem}–${lastItem} de ${totalItems}` : 'Sin movimientos'}</p>
            <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-end">
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">Por página<select aria-label="Movimientos por página" className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={pageSize} onChange={(event) => changePageSize(event.target.value)}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label>
              <div className="flex min-w-0 items-center gap-1.5"><Button type="button" variant="outline" size="icon" className="size-9 shrink-0" onClick={() => changePage(page - 1)} disabled={loading || page <= 1} aria-label="Página anterior"><ChevronLeft className="size-4" /></Button><span className="min-w-[5rem] text-center text-xs font-semibold tabular-nums" aria-live="polite">{page} / {totalPages}</span><Button type="button" variant="outline" size="icon" className="size-9 shrink-0" onClick={() => changePage(page + 1)} disabled={loading || page >= totalPages} aria-label="Página siguiente"><ChevronRight className="size-4" /></Button></div>
            </div>
          </div>}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end"><Button type="button" variant="outline" className="min-w-0" onClick={() => void load(page, pageSize)} disabled={loading}><RefreshCw className={`mr-2 size-4 shrink-0 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button><Button type="button" className="min-w-0" onClick={() => onOpenChange(false)}><Wallet className="mr-2 size-4 shrink-0" />Cerrar</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
