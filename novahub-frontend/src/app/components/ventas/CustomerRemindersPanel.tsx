import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarDays, CheckCircle2, ChevronRight, Loader2, Mail, MessageCircle, RefreshCw, Search, Users } from 'lucide-react';
import { customerCreditRemindersService } from '../../services/ventas.service';
import { useAuth } from '../../contexts/AuthContext';
import type { Customer } from '../../types';
import { useCurrency } from '../../contexts/CurrencyContext';
import { formatCurrencyAmount } from '../../utils/currency';
import { formatDateOnly } from '../../utils/dateFormat';
import { getCustomerDisplayName } from '../../utils/customer-display';
import { toast } from '@/app/services/toast';
import { getRuleLabel } from './CustomerCreditRemindersDialog';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

type ReminderView = 'CREDIT' | 'LOAN';
type ReminderRecord = Record<string, any> & { customer?: Customer; sourceView?: ReminderView };

function useReminderViews(canViewCredit: boolean, canViewLoans: boolean) {
  return useMemo(() => [
    ...(canViewCredit ? ['CREDIT' as const] : []),
    ...(canViewLoans ? ['LOAN' as const] : []),
  ], [canViewCredit, canViewLoans]);
}

function reminderStatus(status: string) {
  const normalized = String(status || '').toUpperCase();
  const labels: Record<string, string> = {
    PENDING: 'Pendiente',
    OPENED: 'Borrador abierto',
    SENT: 'Enviado',
    RESOLVED_BY_PAYMENT: 'Resuelto por pago',
  };
  const className = normalized === 'PENDING'
    ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    : normalized === 'OPENED'
      ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : normalized === 'RESOLVED_BY_PAYMENT'
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'border-border bg-muted text-muted-foreground';
  return { label: labels[normalized] || 'Registrado', className };
}

function getReminderDate(reminder: ReminderRecord) {
  const date = String(reminder.scheduledDate || '').slice(0, 10);
  return date ? formatDateOnly(date) : 'Sin fecha';
}

function getReminderDocuments(reminder: ReminderRecord) {
  return [...new Set((Array.isArray(reminder.breakdown) ? reminder.breakdown : [])
    .map((line: any) => String(line.contractNumber || '').trim())
    .filter(Boolean))];
}

export function CustomerPendingReminderClientsButton({
  canViewCredit,
  canViewLoans,
  onSelectCustomer,
}: {
  canViewCredit: boolean;
  canViewLoans: boolean;
  onSelectCustomer: (customer: Customer) => void;
}) {
  const { user, selectedBranchId } = useAuth();
  const views = useReminderViews(canViewCredit, canViewLoans);
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const tenantKey = user?.clientTenantId || user?.tenantId || 'anonymous';
  const remindersQuery = useQuery({
    queryKey: ['sales', 'customer-credit-reminder-clients', tenantKey, selectedBranchId || 'active-branch', views],
    queryFn: async () => {
      const batches = await Promise.all(views.map(async (view) => {
        const reminders = await customerCreditRemindersService.list(view, 'PENDING');
        return (Array.isArray(reminders) ? reminders : []).map((reminder: ReminderRecord) => ({ ...reminder, sourceView: view }));
      }));
      return batches.flat();
    },
    enabled: views.length > 0,
    retry: 0,
    staleTime: 30_000,
  });

  const customers = useMemo(() => {
    const grouped = new Map<string, { customer: Customer; reminderCount: number }>();
    for (const reminder of remindersQuery.data || []) {
      const customer = reminder.customer;
      const customerId = String(customer?.id || '');
      if (!customer || !customerId) continue;
      const existing = grouped.get(customerId);
      if (existing) existing.reminderCount += 1;
      else grouped.set(customerId, { customer, reminderCount: 1 });
    }
    return [...grouped.values()].sort((left, right) => getCustomerDisplayName(left.customer).localeCompare(getCustomerDisplayName(right.customer), 'es'));
  }, [remindersQuery.data]);

  const filteredCustomers = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase('es');
    if (!query) return customers;
    return customers.filter(({ customer }) => [getCustomerDisplayName(customer), customer.code, customer.taxId, customer.ruc]
      .some((value) => String(value || '').toLocaleLowerCase('es').includes(query)));
  }, [customers, searchTerm]);

  if (!views.length) return null;

  return <>
    <Button
      type="button"
      variant="outline"
      onClick={() => setOpen(true)}
      className="relative h-10 shrink-0 gap-2 rounded-xl border-border/60 px-3 text-[10px] font-black uppercase tracking-widest"
      aria-label={`Ver clientes con recordatorios pendientes${customers.length ? `, ${customers.length} clientes` : ''}`}
    >
      <Bell className="size-4" /> <span>Clientes con recordatorios</span>
      {customers.length > 0 && <Badge className="absolute -right-1 -top-1 h-5 min-w-5 justify-center rounded-full bg-rose-500 px-1 text-[10px] text-white">{customers.length > 99 ? '99+' : customers.length}</Badge>}
    </Button>

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[min(90vh,48rem)] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-4 overflow-hidden rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users className="size-5 text-primary" /> Clientes con recordatorios pendientes</DialogTitle>
          <DialogDescription>Selecciona un cliente para abrir su ficha en la pestaña de recordatorios.</DialogDescription>
        </DialogHeader>

        <div className="relative shrink-0">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Buscar cliente…" aria-label="Buscar cliente con recordatorios" className="h-10 rounded-xl pl-9" />
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {remindersQuery.isLoading && <p role="status" className="flex items-center gap-2 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando clientes con recordatorios…</p>}
          {remindersQuery.isError && <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between"><span>No se pudo cargar la lista de recordatorios.</span><Button type="button" size="sm" variant="outline" onClick={() => void remindersQuery.refetch()} disabled={remindersQuery.isFetching}><RefreshCw className="mr-1.5 size-3.5" /> Reintentar</Button></div>}
          {!remindersQuery.isLoading && !remindersQuery.isError && customers.length === 0 && <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No hay clientes con recordatorios pendientes.</p>}
          {!remindersQuery.isLoading && !remindersQuery.isError && customers.length > 0 && filteredCustomers.length === 0 && <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No hay clientes que coincidan con la búsqueda.</p>}
          {!remindersQuery.isError && filteredCustomers.map(({ customer, reminderCount }) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => { setOpen(false); onSelectCustomer(customer); }}
              className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Abrir ficha de ${getCustomerDisplayName(customer)}, ${reminderCount} recordatorios pendientes`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Users className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-bold text-foreground">{getCustomerDisplayName(customer)}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{customer.code || 'Cliente'} · {reminderCount} {reminderCount === 1 ? 'recordatorio pendiente' : 'recordatorios pendientes'}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

export function CustomerRemindersPanel({
  customerId,
  canViewCredit,
  canViewLoans,
}: {
  customerId: string;
  canViewCredit: boolean;
  canViewLoans: boolean;
}) {
  const { user, selectedBranchId, canPerform } = useAuth();
  const { baseCurrency } = useCurrency();
  const queryClient = useQueryClient();
  const views = useReminderViews(canViewCredit, canViewLoans);
  const tenantKey = user?.clientTenantId || user?.tenantId || 'anonymous';
  const branchKey = selectedBranchId || 'active-branch';
  const detailQueryKey = ['sales', 'customer-detail-credit-reminders', tenantKey, branchKey, customerId, views] as const;
  const pendingClientsQueryKey = ['sales', 'customer-credit-reminder-clients', tenantKey, branchKey] as const;
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);
  const [openedDraftVersions, setOpenedDraftVersions] = useState<Record<string, number>>({});
  const hasDedicatedLoanPermission = Boolean(user?.permissions?.some((permission: any) => String(permission?.module || '').toUpperCase() === 'SALES_CUSTOMER_LOANS'));
  const managerAccess = (user as any)?.managerContext;
  const hasLoanAdminAccess = ['ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(String(user?.role || '').toUpperCase())
    || user?.userType === 'admin'
    || Boolean(managerAccess?.isOwner || managerAccess?.fullBranchAccess);
  const canSendCreditReminders = canViewCredit && canPerform('SALES_CREDIT_NOTES', 'send');
  const canSendLoanReminders = canViewLoans && (hasDedicatedLoanPermission || hasLoanAdminAccess);
  const remindersQuery = useQuery({
    queryKey: detailQueryKey,
    queryFn: async () => {
      const batches = await Promise.all(views.map(async (view) => {
        const reminders = await customerCreditRemindersService.list(view, 'ALL');
        return (Array.isArray(reminders) ? reminders : []).map((reminder: ReminderRecord) => ({ ...reminder, sourceView: view }));
      }));
      return batches.flat().filter((reminder) => String(reminder.customer?.id || '') === customerId);
    },
    enabled: Boolean(customerId && views.length > 0),
    retry: 0,
  });

  const reminders = useMemo(() => [...(remindersQuery.data || [])].sort((left, right) => String(right.scheduledDate || '').localeCompare(String(left.scheduledDate || ''))), [remindersQuery.data]);
  const pendingCount = reminders.filter((reminder) => ['PENDING', 'OPENED'].includes(String(reminder.status || '').toUpperCase())).length;

  const refreshReminderLists = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: detailQueryKey }),
      queryClient.invalidateQueries({ queryKey: pendingClientsQueryKey }),
    ]);
  };

  const openDraft = async (reminder: ReminderRecord, channel: 'WHATSAPP' | 'EMAIL') => {
    const draftWindow = window.open('about:blank', '_blank');
    if (draftWindow) draftWindow.opener = null;
    setBusyReminderId(reminder.id);
    try {
      const draft = await customerCreditRemindersService.openDraft(reminder.id, channel);
      const draftVersion = Number(draft.draftVersion);
      if (Number.isInteger(draftVersion)) setOpenedDraftVersions((current) => ({ ...current, [reminder.id]: draftVersion }));
      const url = channel === 'WHATSAPP'
        ? `https://wa.me/${String(draft.recipient || '').replace(/\D/g, '')}?text=${encodeURIComponent(draft.message || '')}`
        : `mailto:${encodeURIComponent(draft.recipient || '')}?subject=${encodeURIComponent(`Recordatorio de pago ${draft.documentNumber || ''}`)}&body=${encodeURIComponent(draft.message || '')}`;
      if (draftWindow) draftWindow.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
      await refreshReminderLists();
      toast.success('Borrador abierto. Después de enviarlo, márcalo como enviado aquí.');
    } catch (error: any) {
      draftWindow?.close();
      void refreshReminderLists();
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo preparar el borrador.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const confirmSent = async (reminder: ReminderRecord) => {
    const draftVersion = openedDraftVersions[reminder.id];
    if (!Number.isInteger(draftVersion) || draftVersion !== Number(reminder.draftVersion)) {
      toast.error('Vuelve a abrir el borrador antes de confirmar el envío.');
      return;
    }
    setBusyReminderId(reminder.id);
    try {
      await customerCreditRemindersService.confirmSent(reminder.id, draftVersion);
      setOpenedDraftVersions((current) => {
        const next = { ...current };
        delete next[reminder.id];
        return next;
      });
      await refreshReminderLists();
      toast.success('Recordatorio marcado como enviado.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo registrar el envío.');
    } finally {
      setBusyReminderId(null);
    }
  };

  return <div className="min-w-0 space-y-4">
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><Bell className="size-4 text-primary" /> Recordatorios del cliente</h3>
        <p className="mt-1 text-[11px] text-muted-foreground">Consulta los avisos pendientes y el historial de crédito y préstamos.</p>
      </div>
      {!remindersQuery.isLoading && !remindersQuery.isError && <Badge variant="outline" className="w-fit shrink-0">{pendingCount} pendientes · {reminders.length} en total</Badge>}
    </div>

    {remindersQuery.isLoading && <p role="status" className="flex items-center gap-2 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando recordatorios…</p>}
    {remindersQuery.isError && <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between"><span>No se pudieron cargar los recordatorios del cliente.</span><Button type="button" size="sm" variant="outline" onClick={() => void remindersQuery.refetch()} disabled={remindersQuery.isFetching}><RefreshCw className="mr-1.5 size-3.5" /> Reintentar</Button></div>}
    {!remindersQuery.isLoading && !remindersQuery.isError && reminders.length === 0 && <Card className="rounded-2xl border-dashed border-border/70 bg-card/40 p-6 text-center"><Bell className="mx-auto size-7 text-muted-foreground/50" /><p className="mt-2 text-sm font-bold">No hay recordatorios para este cliente</p><p className="mt-1 text-xs text-muted-foreground">Los avisos pendientes y enviados aparecerán aquí.</p></Card>}

    {!remindersQuery.isError && reminders.map((reminder) => {
      const status = reminderStatus(reminder.status);
      const breakdown = Array.isArray(reminder.breakdown) ? reminder.breakdown : [];
      const documentNumbers = getReminderDocuments(reminder);
      const amounts = Object.entries(reminder.totalOutstandingByCurrency || reminder.totalsByCurrency || {}) as Array<[string, unknown]>;
      const reminderView = reminder.sourceView === 'LOAN' ? 'Préstamo' : 'Crédito';
      const ruleLabel = getRuleLabel(String(reminder.ruleKey || ''), reminder.ruleContext);
      const normalizedStatus = String(reminder.status || '').toUpperCase();
      const isActiveReminder = ['PENDING', 'OPENED'].includes(normalizedStatus);
      const isOpenedReminder = normalizedStatus === 'OPENED';
      const canSendReminder = reminder.sourceView === 'LOAN' ? canSendLoanReminders : canSendCreditReminders;
      const hasPhone = Boolean(reminder.customer?.contactPhone || reminder.customer?.phone);
      const hasEmail = Boolean(reminder.customer?.contactEmail || reminder.customer?.email);
      const draftIsCurrent = openedDraftVersions[reminder.id] === Number(reminder.draftVersion);
      const isBusy = busyReminderId === reminder.id;

      return <Card key={`${reminder.sourceView}-${reminder.id}`} className="min-w-0 rounded-2xl border-border/60 bg-card p-4 shadow-sm">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="break-words text-sm font-bold capitalize text-foreground">{ruleLabel}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{reminderView}{documentNumbers.length ? ` · ${documentNumbers.join(', ')}` : ''}</p>
          </div>
          <Badge variant="outline" className={`w-fit shrink-0 ${status.className}`}>{status.label}</Badge>
        </div>

        <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground"><CalendarDays className="size-3.5 shrink-0" /> Programado: <span className="font-semibold text-foreground">{getReminderDate(reminder)}</span></p>
          <p className="min-w-0 break-words text-muted-foreground">{breakdown.length} {breakdown.length === 1 ? 'cuota' : 'cuotas'} relacionadas</p>
        </div>

        {amounts.length > 0 && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border/40 pt-3 text-xs">
          {amounts.map(([currency, amount]) => <p key={currency} className="font-black tabular-nums text-foreground">Pendiente: {formatCurrencyAmount(Number(amount || 0), currency || baseCurrency)}</p>)}
        </div>}

        {canSendReminder && isActiveReminder && <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 border-t border-border/40 pt-3">
          {hasPhone && <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={() => void openDraft(reminder, 'WHATSAPP')} aria-label={`Abrir WhatsApp para ${getCustomerDisplayName(reminder.customer || ({} as Customer))}`}><MessageCircle className="mr-1.5 size-3.5" /> WhatsApp</Button>}
          {hasEmail && <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={() => void openDraft(reminder, 'EMAIL')} aria-label={`Abrir correo para ${getCustomerDisplayName(reminder.customer || ({} as Customer))}`}><Mail className="mr-1.5 size-3.5" /> Correo</Button>}
          {isOpenedReminder && draftIsCurrent && <Button type="button" size="sm" disabled={isBusy} onClick={() => void confirmSent(reminder)} aria-label="Marcar recordatorio como enviado"><CheckCircle2 className="mr-1.5 size-3.5" /> Marcar como enviado</Button>}
          {isOpenedReminder && !draftIsCurrent && <p role="status" className="min-w-0 text-[11px] text-muted-foreground">Abre de nuevo el borrador para habilitar la confirmación.</p>}
          {!hasPhone && !hasEmail && <p className="min-w-0 text-[11px] text-muted-foreground">No hay teléfono ni correo configurado para este cliente.</p>}
          {isBusy && <Loader2 className="size-4 animate-spin text-primary" aria-label="Procesando recordatorio" />}
        </div>}

        {reminder.messageSnapshot && <details className="mt-3 border-t border-border/40 pt-3">
          <summary className="cursor-pointer text-[11px] font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Ver mensaje del recordatorio</summary>
          <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">{reminder.messageSnapshot}</p>
        </details>}
      </Card>;
    })}
  </div>;
}
