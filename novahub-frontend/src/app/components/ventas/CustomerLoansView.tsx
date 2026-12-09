import { useMemo, useState } from 'react';
import { Banknote, CalendarClock, Search, Wallet, AlertTriangle, ChevronLeft, ChevronRight, Plus, Eye, CheckCircle2, CircleDollarSign, Ban, Bell } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { SalesKpiCard } from './SalesKpiCard';
import { SalesActionTooltip, SalesActionTooltips } from './SalesActionTooltip';
import { CustomerLoansPanel } from './CustomerLoansPanel';
import { CustomerCreditSettingsButton } from './CustomerCreditSettingsButton';
import { CustomerCreditPaymentDialog, type CustomerPaymentTarget } from './CustomerCreditPaymentDialog';
import { CustomerCreditRemindersDialog } from './CustomerCreditRemindersDialog';
import { customersService, customerLoansService } from '../../services/ventas.service';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { formatCurrencyAmount } from '../../utils/currency';
import { getCustomerDisplayName, getCustomerPickerDescription } from '../../utils/customer-display';
import { formatCivilDateTime, formatDateEs } from '../../utils/dateFormat';
import type { Customer, CustomerLoan } from '../../types';
import { toast } from '@/app/services/toast';

const readList = (response: any) => Array.isArray(response?.data) ? response.data : Array.isArray(response) ? response : [];
const statusLabel: Record<string, string> = { DRAFT: 'Borrador', APPROVED: 'Aprobado', ACTIVE: 'Activo', PAID: 'Pagado', CANCELLED: 'Cancelado' };
const statusClass: Record<string, string> = {
  DRAFT: 'border-border/60 bg-muted/20 text-muted-foreground',
  APPROVED: 'border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300',
  ACTIVE: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  PAID: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  CANCELLED: 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300',
};
const localDate = (value?: string | null) => {
  if (!value) return '—';
  const raw = String(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(raw);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' });
};
const currencyRows = (rows: Array<{ currency: string; amount: number }> | undefined, baseCurrency: string) => {
  const values = rows || [];
  return values.length ? values.map((row) => <span key={row.currency} className="block whitespace-nowrap">{formatCurrencyAmount(row.amount, row.currency)}</span>) : <span>{formatCurrencyAmount(0, baseCurrency)}</span>;
};

export function CustomerLoansView({ enabled, selectedBranchId, onRefresh }: { enabled: boolean; selectedBranchId?: string; onRefresh?: () => void }) {
  const { user, canPerform } = useAuth();
  const { baseCurrency } = useCurrency();
  const queryClient = useQueryClient();
  const tenantId = String(user?.clientTenantId || user?.tenantId || '');
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search, 300);
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selectedLoanRow, setSelectedLoanRow] = useState<any | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<CustomerPaymentTarget | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSearchDebounced] = useDebouncedValue(customerSearch, 250);
  const [createCustomer, setCreateCustomer] = useState<Customer | null>(null);
  const isCreatingLoan = createCustomerOpen || Boolean(createCustomer);
  const pageSize = 25;
  const normalizedSearch = String(debouncedSearch ?? '').trim();
  const canRead = canPerform('SALES_CUSTOMER_LOANS', 'view');
  const hasDedicatedLoanPermission = Boolean(user?.permissions?.some((permission: any) => String(permission?.module || '').toUpperCase() === 'SALES_CUSTOMER_LOANS'));
  const managerAccess = (user as any)?.managerContext;
  const hasLoanAdminAccess = ['ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(String(user?.role || '').toUpperCase())
    || user?.userType === 'admin'
    || Boolean(managerAccess?.isOwner || managerAccess?.fullBranchAccess);
  const canSendLoanReminders = canRead && (hasDedicatedLoanPermission || hasLoanAdminAccess);
  const canPay = canPerform('SALES_CREDIT_NOTES', 'pay');
  const canCreateLoan = canPerform('SALES_CUSTOMER_LOANS', 'create');
  const canApproveLoan = canPerform('SALES_CUSTOMER_LOANS', 'approve');
  const canDisburseLoan = canPerform('SALES_CUSTOMER_LOANS', 'disburse');
  const canCancelLoan = canPerform('SALES_CUSTOMER_LOANS', 'cancel');
  const canCreateMora = canPerform('SALES_CLIENTS', 'create');
  const canEditMora = canPerform('SALES_CLIENTS', 'edit');
  const canEditConfiguration = canPerform('SALES_CREDIT_NOTES', 'edit');

  const loansQuery = useTenantQuery<any>(
    ['sales', 'customer-loans', tenantId, selectedBranchId || 'all-branches', normalizedSearch, status, page, pageSize],
    (signal) => customerLoansService.getAll({
      ...(normalizedSearch ? { search: normalizedSearch } : {}),
      ...(status !== 'ALL' ? { status } : {}),
      ...(selectedBranchId ? { branchId: selectedBranchId } : {}),
      page,
      pageSize,
    }, signal),
    { enabled: Boolean(!isCreatingLoan && enabled && canRead && tenantId), onError: (error) => toast.error(error.message || 'No se pudieron cargar los préstamos.') },
  );
  const loanData = loansQuery.data || {};
  const loans = readList(loanData) as CustomerLoan[];
  const pagination = loanData.meta || {};
  const summary = loanData.summary || {};
  const totalPages = Math.max(1, Number(pagination.totalPages || 1));
  const customerLookup = useTenantQuery<any[]>(
    ['sales', 'customer-loan-customer-picker', tenantId, customerSearchDebounced],
    async (signal) => readList(await customersService.getLookup({ search: customerSearchDebounced || undefined, status: 'ACTIVE', page: 1, pageSize: 60 }, signal)),
    { enabled: Boolean(isCreatingLoan && canCreateLoan && tenantId), onError: (error) => toast.error(error.message || 'No se pudieron cargar los clientes.') },
  );
  const detailQuery = useTenantQuery<any>(
    ['sales', 'customer-loan-detail', tenantId, selectedLoanRow?.id],
    async (signal) => customerLoansService.getById(String(selectedLoanRow?.id || ''), signal),
    { enabled: Boolean(!isCreatingLoan && enabled && selectedLoanRow?.id), onError: (error) => toast.error(error.message || 'No se pudo cargar el préstamo.') },
  );
  const detail = detailQuery.data || selectedLoanRow;
  const customer = detail?.customer || selectedLoanRow?.customer;
  const customerOptions = useMemo(() => {
    const options = (customerLookup.data || []).map((item: any) => ({
      value: String(item.id),
      label: getCustomerDisplayName(item) || 'Cliente',
      description: getCustomerPickerDescription(item),
    }));
    if (createCustomer && !options.some((option) => option.value === String(createCustomer.id))) {
      options.unshift({
        value: String(createCustomer.id),
        label: getCustomerDisplayName(createCustomer) || 'Cliente',
        description: getCustomerPickerDescription(createCustomer),
      });
    }
    return options;
  }, [customerLookup.data, createCustomer]);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['tenant-module', tenantId, 'sales', 'customer-loans'] });
    await queryClient.invalidateQueries({ queryKey: ['tenant-module', tenantId, 'sales', 'customer-loan-detail'] });
    onRefresh?.();
  };
  const openDetail = (row: CustomerLoan) => setSelectedLoanRow(row);
  const openPayment = (loan: any = detail) => {
    if (!loan) return;
    setPaymentTarget({
      id: loan.id,
      kind: 'CUSTOMER_LOAN',
      number: loan.invoice?.number || loan.number,
      total: loan.total,
      balance: loan.invoice?.balance ?? loan.balance,
      amountPaid: loan.invoice?.amountPaid,
      currency: loan.currency || loan.invoice?.currency,
      exchangeRate: loan.exchangeRate || loan.invoice?.exchangeRate,
      customerId: loan.customerId,
      customer: loan.customer || customer,
      invoice: loan.invoice,
      planEnabled: loan.planEnabled,
      nextInstallment: loan.nextInstallment,
    });
  };

  const runLoanAction = async (action: 'approve' | 'disburse' | 'cancel') => {
    if (!detail?.id) return;
    try {
      if (action === 'cancel' && !window.confirm('¿Cancelar este préstamo antes del desembolso?')) return;
      if (action === 'approve') await customerLoansService.approve(detail.id);
      if (action === 'disburse') await customerLoansService.disburse(detail.id);
      if (action === 'cancel') await customerLoansService.cancel(detail.id);
      toast.success(action === 'approve' ? 'Préstamo aprobado' : action === 'disburse' ? 'Préstamo desembolsado y activado' : 'Préstamo cancelado');
      await invalidate();
      const updated = await customerLoansService.getById(detail.id);
      setSelectedLoanRow(updated);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo actualizar el estado del préstamo');
    }
  };

  const selectCustomerForLoan = (customerId: string) => {
    if (!customerId) {
      setCreateCustomer(null);
      setCustomerSearch('');
      return;
    }
    const selected = (customerLookup.data || []).find((item: any) => String(item.id) === customerId);
    if (!selected && String(createCustomer?.id || '') !== customerId) return;
    const customerToSelect = selected || createCustomer;
    if (!customerToSelect) return;
    setCreateCustomer(customerToSelect as Customer);
    setCustomerSearch('');
    void customersService.getById(String(customerToSelect.id)).then((fullCustomer) => setCreateCustomer((current) => current?.id === customerToSelect.id ? fullCustomer as Customer : current)).catch(() => undefined);
  };

  const closeLoanCreation = () => {
    setCreateCustomer(null);
    setCreateCustomerOpen(false);
    setCustomerSearch('');
  };

  if (!enabled || !canRead) return null;

  if ((createCustomerOpen || createCustomer) && canCreateLoan) return <CustomerLoansPanel
    customerId={String(createCustomer?.id || '')}
    customerName={getCustomerDisplayName(createCustomer)}
    customerOptions={customerOptions}
    customerSearchPending={customerLookup.isPending}
    customerSearchError={customerLookup.isError}
    customerSearchEmpty={!customerLookup.isPending && !customerLookup.isError && customerOptions.length === 0}
    onCustomerChange={selectCustomerForLoan}
    onCustomerSearchChange={setCustomerSearch}
    moraTypeId={createCustomer?.moraTypeId}
    moraType={createCustomer?.moraType as any}
    enabled={enabled}
    canCreateLoan
    canCreateMora={canCreateMora}
    canEditMora={canEditMora}
    fullPageCreate
    onCreateCancel={closeLoanCreation}
    onUpdated={() => { closeLoanCreation(); void invalidate(); }}
  />;

  return <section className="min-w-0 max-w-full space-y-5 overflow-x-hidden" aria-label="Préstamos a clientes">
    <header className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-3"><div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Banknote className="size-6" /></div><div className="min-w-0"><h1 className="nh-module-title break-words">Préstamos a clientes</h1><p className="text-xs text-muted-foreground">Cartera, cuotas, mora y desembolsos por sucursal.</p></div></div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {canRead && <Button type="button" variant="outline" onClick={() => setRemindersOpen(true)} className="h-10 rounded-xl px-4"><Bell className="mr-2 size-4" /> Avisos pendientes</Button>}
        <CustomerCreditSettingsButton canEdit={canEditConfiguration} />
        {canCreateLoan && <Button type="button" onClick={() => { setCreateCustomer(null); setCustomerSearch(''); setCreateCustomerOpen(true); }} className="h-10 rounded-xl px-4"><Plus className="mr-2 size-4" /> Nuevo préstamo</Button>}
      </div>
    </header>

    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SalesKpiCard title="Contratos totales" icon={Banknote} value={Number(summary.totalContracts ?? pagination.total ?? 0).toLocaleString('es-NI')} />
      <SalesKpiCard title="Contratos activos" icon={CalendarClock} value={Number(summary.activeContracts ?? 0).toLocaleString('es-NI')} />
      <SalesKpiCard title="Saldo pendiente" icon={Wallet} value={currencyRows(summary.outstandingByCurrency, baseCurrency)} />
      <SalesKpiCard title="Saldo vencido" icon={AlertTriangle} value={currencyRows(summary.overdueByCurrency, baseCurrency)} tone={(summary.overdueByCurrency || []).some((row: any) => Number(row.amount) > 0) ? 'bad' : 'default'} />
    </div>

    <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm sm:p-5">
      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Buscar por cliente o número de préstamo…" className="h-10 max-w-full pl-10" /></div>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:min-w-[360px]"><Label className="sr-only" htmlFor="customer-loan-status">Estado</Label><Select value={status} onValueChange={(value) => { setStatus(value); setPage(1); }}><SelectTrigger id="customer-loan-status" className="max-w-full"><SelectValue placeholder="Todos los estados" /></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los estados</SelectItem><SelectItem value="DRAFT">Borradores</SelectItem><SelectItem value="APPROVED">Aprobados</SelectItem><SelectItem value="ACTIVE">Activos</SelectItem><SelectItem value="OVERDUE">Activos (atrasados)</SelectItem><SelectItem value="PAID">Pagados</SelectItem><SelectItem value="CANCELLED">Cancelados</SelectItem></SelectContent></Select><p className="flex items-center text-xs text-muted-foreground">{Number(pagination.total || 0).toLocaleString('es-NI')} contratos</p></div>
      </div>
    </Card>

    <Card className="min-w-0 overflow-hidden rounded-2xl border-border/60 bg-card shadow-sm">
      {loansQuery.isPending ? <div role="status" className="p-10 text-center text-sm text-muted-foreground">Cargando préstamos…</div> : loansQuery.isError ? <div role="alert" className="flex flex-col items-center gap-3 p-10 text-center text-sm text-destructive"><p>No se pudo cargar la cartera.</p><Button type="button" variant="outline" onClick={() => void loansQuery.refetch()}>Reintentar</Button></div> : !loans.length ? <div className="p-10 text-center"><Banknote className="mx-auto size-8 text-muted-foreground/40" /><p className="mt-2 text-sm font-bold">Sin préstamos para mostrar</p><p className="mt-1 text-xs text-muted-foreground">Cambia los filtros o registra un préstamo nuevo.</p></div> : <div className="sales-responsive-table max-w-full overflow-x-auto">
        <Table className="min-w-[860px]">
          <TableHeader><TableRow><TableHead>Préstamo</TableHead><TableHead>Cliente</TableHead><TableHead>Fecha</TableHead><TableHead>Estado</TableHead><TableHead>Saldo</TableHead><TableHead>Próxima cuota</TableHead><TableHead>Vencido</TableHead><TableHead><span className="sr-only">Acciones</span></TableHead></TableRow></TableHeader>
          <TableBody>{loans.map((loan: any) => {
            const balance = Number(loan.invoice?.balance ?? loan.balance ?? 0);
            const rawStatus = String(loan.status || (balance <= 0.01 ? 'PAID' : 'ACTIVE')).toUpperCase();
            const loanStatus = ['PENDING', 'CREDIT', 'ISSUED', 'PARTIAL', 'OVERDUE'].includes(rawStatus) ? (balance <= 0.01 ? 'PAID' : 'ACTIVE') : rawStatus;
            return <TableRow key={loan.id} className="cursor-pointer" onClick={() => openDetail(loan)} tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDetail(loan); } }}>
              <TableCell className="font-semibold text-primary">{loan.invoice?.number || loan.number || '—'}</TableCell>
              <TableCell className="max-w-[240px] whitespace-normal break-words">{loan.customer?.name || 'Cliente'}</TableCell>
              <TableCell className="whitespace-nowrap">{loan.invoice?.date ? formatCivilDateTime(loan.invoice.date, loan.disbursedAt || loan.createdAt) : formatDateEs(loan.disbursedAt || loan.createdAt, true)}</TableCell>
              <TableCell><Badge variant="outline" className={statusClass[loanStatus] || statusClass.ACTIVE}>{loanStatus === 'ACTIVE' && Number(loan.overdueBalance || 0) > 0.01 ? 'Activo (Atrasado)' : statusLabel[loanStatus] || loanStatus}</Badge></TableCell>
              <TableCell className="font-black tabular-nums">{formatCurrencyAmount(balance, loan.currency || baseCurrency)}</TableCell>
              <TableCell>{loan.nextInstallment ? `${localDate(loan.nextInstallment.dueDate)} · ${formatCurrencyAmount(loan.nextInstallment.remainingAmount, loan.currency || baseCurrency)}` : '—'}</TableCell>
              <TableCell className="font-semibold text-rose-600 dark:text-rose-400">{formatCurrencyAmount(loan.overdueBalance || 0, loan.currency || baseCurrency)}</TableCell>
              <TableCell><SalesActionTooltip label="Abrir préstamo"><Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Ver préstamo ${loan.invoice?.number || loan.number || ''}`} onClick={(event) => { event.stopPropagation(); openDetail(loan); }}><Eye className="size-4" /></Button></SalesActionTooltip></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </div>}
      {!loansQuery.isPending && !loansQuery.isError && totalPages > 1 && <div className="flex items-center justify-between gap-3 border-t border-border/50 px-4 py-3"><p className="text-xs text-muted-foreground">Página {page} de {totalPages}</p><div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loansQuery.isFetching}><ChevronLeft className="size-4" /> Anterior</Button><Button type="button" variant="outline" size="sm" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page >= totalPages || loansQuery.isFetching}>Siguiente <ChevronRight className="size-4" /></Button></div></div>}
    </Card>

    <Sheet open={Boolean(selectedLoanRow)} onOpenChange={(open) => !open && setSelectedLoanRow(null)}>
      <SheetContent side="right" className="flex h-[100dvh] w-[min(100vw,900px)] max-w-full flex-col overflow-hidden p-0">
        <SheetHeader className="shrink-0 border-b border-border/50 p-5 pr-12"><SheetTitle className="nh-section-title text-left">Detalle del préstamo</SheetTitle></SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {detailQuery.isPending ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Cargando detalle…</p> : detailQuery.isError ? <p role="alert" className="p-8 text-center text-sm text-destructive">No se pudo cargar el detalle del préstamo.</p> : detail && <div className="min-w-0 space-y-4">
            <Card className="min-w-0 rounded-2xl border-border/60 bg-card p-4 shadow-sm sm:p-5">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Cliente</p>
              <div className="mt-2 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0"><h3 className="break-words text-base font-bold text-foreground">{customer?.name || 'Cliente'}</h3><p className="mt-1 break-words text-xs text-muted-foreground">{customer?.phone || customer?.contactPhone || customer?.email || 'Sin datos de contacto'}</p></div>
                <div className="flex shrink-0 flex-wrap gap-2"><Badge variant="outline" className={statusClass[String(detail.status || 'ACTIVE').toUpperCase()] || statusClass.ACTIVE}>{String(detail.status || 'ACTIVE').toUpperCase() === 'ACTIVE' && Number(detail.overdueBalance || 0) > 0.01 ? 'Activo (Atrasado)' : statusLabel[String(detail.status || 'ACTIVE').toUpperCase()] || detail.status}</Badge><Badge variant="outline">Código: {customer?.code || '—'}</Badge></div>
              </div>
              <SalesActionTooltips documentLabel="préstamo"><div className="mt-4 flex flex-wrap gap-2">
                {detail.status === 'DRAFT' && canApproveLoan && <Button type="button" size="sm" className="rounded-lg" onClick={() => void runLoanAction('approve')}><CheckCircle2 className="mr-2 size-4" />Aprobar</Button>}
                {detail.status === 'APPROVED' && canDisburseLoan && <Button type="button" size="sm" className="rounded-lg" onClick={() => void runLoanAction('disburse')}><CircleDollarSign className="mr-2 size-4" />Desembolsar</Button>}
                {['DRAFT', 'APPROVED'].includes(String(detail.status || '').toUpperCase()) && canCancelLoan && <Button type="button" size="sm" variant="outline" className="rounded-lg text-destructive" onClick={() => void runLoanAction('cancel')}><Ban className="mr-2 size-4" />Anular</Button>}
              </div></SalesActionTooltips>
            </Card>
            <CustomerLoansPanel customerId={detail.customerId} customerName={getCustomerDisplayName(customer) || 'Cliente'} moraTypeId={customer?.moraTypeId} moraType={customer?.moraType} enabled={enabled && Boolean(detail.customerId)} canCreateLoan={false} canCreateMora={canCreateMora} canEditMora={canEditMora} canRegisterPayment={canPay} onRegisterPayment={(loan) => openPayment(loan)} detailMode onUpdated={() => void invalidate()} focusLoanId={detail.id} />
          </div>}
        </div>
      </SheetContent>
    </Sheet>

    <CustomerCreditPaymentDialog target={paymentTarget} open={Boolean(paymentTarget)} onOpenChange={(open) => !open && setPaymentTarget(null)} onPaid={() => { setPaymentTarget(null); void invalidate(); }} />
    <CustomerCreditRemindersDialog
      open={remindersOpen}
      onOpenChange={setRemindersOpen}
      view="LOAN"
      canSend={canSendLoanReminders}
    />
  </section>;
}
