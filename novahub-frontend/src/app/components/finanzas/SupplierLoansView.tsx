import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, CheckCircle2, ChevronDown, ChevronLeft, ChevronUp, CircleDollarSign, Plus, Search, Settings2 } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { getApiErrorMessage } from '../../services/api';
import { CustomerCreditCalendarSelector } from '../ventas/CustomerCreditCalendarSelector';
import { CustomerCreditSettingsButton } from '../ventas/CustomerCreditSettingsButton';
import { supplierLoansService } from '../../services/finanzas.service';
import { contabilidadService } from '../../services/contabilidad.service';
import { BankAccountSelect } from '../ui/BankAccountSelect';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Combobox } from '../ui/Combobox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CustomerCreditPlanEditor } from '../ventas/CustomerCreditPlanEditor';
import { CustomerCreditInstallmentSchedule } from '../ventas/CustomerCreditInstallmentSchedule';
import { calculateCustomerCreditPlanEstimate, type CustomerCreditFrequency, type CustomerCreditManualInstallmentDraft, type CustomerCreditPlanCalculationMode } from '../../utils/customerCreditInstallmentPlan';
import { roundCurrencyNumber } from '../../utils/currency';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrency } from '../../contexts/CurrencyContext';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';
import { formatDateEs } from '../../utils/dateFormat';

type BranchOption = { id: string; name: string; code?: string };
type SupplierOption = { id: string; code: string; name: string; isCreditor?: boolean };
type SupplierLoanInterestMode = 'NONE' | 'FIXED_AMOUNT' | 'PERCENTAGE';
type LoanInstallment = {
  id: string; sequence: number; dueDate: string; principal: number | string; interest: number | string;
  principalPaid?: number | string; interestPaid?: number | string; status: string; payments?: any[];
};
type SupplierLoan = {
  id: string; number: string; status: string; principal: number | string; interestAmount: number | string;
  interestMode?: SupplierLoanInterestMode; interestRate?: number | string | null;
  currency: string; loanDate: string; branchId: string; supplier: SupplierOption; branch?: BranchOption;
  installments: LoanInstallment[]; notes?: string | null; financialIncome?: { number: string } | null;
};
type ManualDraft = CustomerCreditManualInstallmentDraft;

const WEEKDAYS = [
  { value: 1, label: 'Lunes' }, { value: 2, label: 'Martes' }, { value: 3, label: 'Miércoles' },
  { value: 4, label: 'Jueves' }, { value: 5, label: 'Viernes' }, { value: 6, label: 'Sábado' }, { value: 7, label: 'Domingo' },
];
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Borrador', APPROVED: 'Aprobado', ACTIVE: 'Activo', PAID: 'Pagado', CANCELLED: 'Anulado' };
const statusVariant = (status: string) => status === 'ACTIVE' || status === 'PAID' ? 'default' : status === 'APPROVED' ? 'secondary' : status === 'CANCELLED' ? 'destructive' : 'outline';
const today = () => new Date().toISOString().slice(0, 10);
const emptyManualInstallment = (): ManualDraft => ({ dueDate: '', totalAmount: '', interestAmount: '0' });
const asNumber = (value: unknown) => Number(value || 0);
const dateOnly = (value: unknown) => String(value || '').slice(0, 10);

function installmentBalances(installment: LoanInstallment) {
  const principalPaid = installment.payments?.filter((payment) => !payment.reversedAt).reduce((sum, payment) => sum + asNumber(payment.principalAmount), 0)
    ?? asNumber(installment.principalPaid);
  const interestPaid = installment.payments?.filter((payment) => !payment.reversedAt).reduce((sum, payment) => sum + asNumber(payment.interestAmount), 0)
    ?? asNumber(installment.interestPaid);
  return {
    principalPaid,
    interestPaid,
    principalDue: Math.max(0, asNumber(installment.principal) - principalPaid),
    interestDue: Math.max(0, asNumber(installment.interest) - interestPaid),
  };
}

export function SupplierLoansView({ branchId, branches = [] }: { branchId?: string | null; branches?: BranchOption[] }) {
  const { user, canPerform, selectedBranchId } = useAuth();
  const { baseCurrency, exchangeRate, formatExplicitAmount } = useCurrency();
  const queryClient = useQueryClient();
  const tenantId = String(user?.clientTenantId || user?.tenantId || '');
  const activeBranchId = String(branchId || selectedBranchId || user?.branchId || (branches.length === 1 ? branches[0].id : branches.length === 0 ? tenantId : '') || '');
  const canCreate = canPerform('FINANCIAL_SUPPLIER_LOANS', 'create');
  const canApprove = canPerform('FINANCIAL_SUPPLIER_LOANS', 'approve');
  const canDisburse = canPerform('FINANCIAL_SUPPLIER_LOANS', 'disburse');
  const canPay = canPerform('FINANCIAL_SUPPLIER_LOANS', 'pay');
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<{ installment: LoanInstallment; currency: string; loanNumber: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState({
    supplierId: '', loanDate: today(), singleDueDate: '',
    principal: '', interestMode: 'NONE' as SupplierLoanInterestMode, interestValue: '', currency: baseCurrency as 'NIO' | 'USD', exchangeRate: String(exchangeRate || 1),
    scheduleEnabled: false, calculationMode: 'AMOUNT' as CustomerCreditPlanCalculationMode,
    frequency: 'WEEKLY' as CustomerCreditFrequency, firstInstallmentDate: '', finalDueDate: '', installmentAmount: '',
    manualInstallments: [emptyManualInstallment()], excludedWeekdays: [] as number[], excludedDates: [] as string[], holidayIds: [] as string[],
    paymentMethod: 'CASH' as 'CASH' | 'TRANSFER' | 'CHECK' | 'CARD', bankAccountId: '', notes: '',
  });

  const loansQuery = useQuery({
    queryKey: ['finance', 'supplier-loans', tenantId, activeBranchId || 'scoped'],
    queryFn: ({ signal }) => supplierLoansService.getAll({ branchId: activeBranchId || undefined }, signal),
    enabled: Boolean(tenantId), staleTime: 30_000, refetchOnWindowFocus: false,
  });
  const suppliersQuery = useQuery({
    queryKey: ['finance', 'supplier-loan-suppliers', tenantId],
    queryFn: ({ signal }) => supplierLoansService.getSuppliers(signal),
    enabled: Boolean(createOpen && canCreate && tenantId), staleTime: 5 * 60_000,
  });
  const { excludedDates } = form;
  const interestValue = asNumber(form.interestValue);
  const interest = form.interestMode === 'NONE' ? 0
    : form.interestMode === 'PERCENTAGE'
      ? roundCurrencyNumber(asNumber(form.principal) * interestValue / 100)
      : roundCurrencyNumber(interestValue);
  const estimate = useMemo(() => form.scheduleEnabled ? calculateCustomerCreditPlanEstimate({
    principal: asNumber(form.principal), interest, calculationMode: form.calculationMode, frequency: form.frequency,
    firstInstallmentDate: form.calculationMode === 'MANUAL' ? undefined : form.firstInstallmentDate,
    installmentAmount: form.installmentAmount, finalDueDate: form.finalDueDate,
    manualInstallments: form.manualInstallments, excludedWeekdays: form.excludedWeekdays, excludedDates,
  }) : null, [form.scheduleEnabled, form.principal, interest, form.calculationMode, form.frequency, form.firstInstallmentDate, form.installmentAmount, form.finalDueDate, form.manualInstallments, form.excludedWeekdays, excludedDates]);
  const loans = Array.isArray(loansQuery.data) ? loansQuery.data as SupplierLoan[] : [];
  const searchedLoans = useMemo(() => loans.filter((loan) => {
    const matchesSearch = `${loan.number} ${loan.supplier?.name || ''} ${loan.supplier?.code || ''}`.toLowerCase().includes(search.trim().toLowerCase());
    return matchesSearch && (statusFilter === 'ALL' || loan.status === statusFilter);
  }), [loans, search, statusFilter]);
  const summary = useMemo(() => loans.reduce((result, loan) => {
    const installments = loan.installments || [];
    const outstanding = installments.reduce((total, installment) => {
      const balance = installmentBalances(installment);
      return total + balance.principalDue + balance.interestDue;
    }, 0);
    if (loan.status === 'ACTIVE') result.outstanding += outstanding;
    if (loan.status === 'ACTIVE') result.active += 1;
    return result;
  }, { outstanding: 0, active: 0 }), [loans]);

  const invalidateLoans = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['finance', 'supplier-loans'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'supplier-loan-payables'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'income'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'dashboard-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-kpi-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-lookup'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-kpi-filtered-rows'] }),
  ]);

  const resetForm = () => setForm({
    supplierId: '', loanDate: today(), singleDueDate: '',
    principal: '', interestMode: 'NONE', interestValue: '', currency: baseCurrency as 'NIO' | 'USD', exchangeRate: String(exchangeRate || 1),
    scheduleEnabled: false, calculationMode: 'AMOUNT', frequency: 'WEEKLY', firstInstallmentDate: '', finalDueDate: '', installmentAmount: '',
    manualInstallments: [emptyManualInstallment()], excludedWeekdays: [], excludedDates: [], holidayIds: [], paymentMethod: 'CASH', bankAccountId: '', notes: '',
  });

  const updateManualInstallment = (index: number, field: keyof ManualDraft, value: string) => setForm((current) => ({
    ...current,
    manualInstallments: current.manualInstallments.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: value } : row),
  }));

  const saveLoan = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.supplierId) return toast.error('Selecciona el proveedor acreedor.');
    if (asNumber(form.principal) <= 0) return toast.error('El monto del préstamo debe ser mayor que cero.');
    if (form.scheduleEnabled && (!estimate || !estimate.isValid)) return toast.error(estimate?.validationErrors[0] || 'Completa el plan de pagos.');
    if (!form.scheduleEnabled && !form.singleDueDate) return toast.error('Selecciona la fecha de vencimiento.');
    if (form.paymentMethod !== 'CASH' && !form.bankAccountId) return toast.error('Selecciona la cuenta bancaria del desembolso.');
    const actionToken = beginNotificationAction();
    try {
      const scheduleMode = form.scheduleEnabled ? form.calculationMode : 'SINGLE';
      const schedule = form.scheduleEnabled ? estimate!.schedule : [{ dueDate: form.singleDueDate, principal: asNumber(form.principal), interest }];
      await supplierLoansService.create({
        branchId: activeBranchId || undefined, supplierId: form.supplierId, loanDate: form.loanDate,
        principal: asNumber(form.principal), interestMode: form.interestMode,
        interestRate: form.interestMode === 'PERCENTAGE' ? interestValue : undefined,
        interestAmount: interest, currency: form.currency,
        exchangeRate: Number(form.exchangeRate || 1), scheduleMode,
        ...(form.scheduleEnabled && form.calculationMode !== 'MANUAL' ? {
          frequency: form.frequency, firstInstallmentDate: form.firstInstallmentDate,
          ...(form.calculationMode === 'AMOUNT' ? { installmentAmount: asNumber(form.installmentAmount) } : { finalDueDate: form.finalDueDate }),
        } : { firstInstallmentDate: form.scheduleEnabled ? schedule[0]?.dueDate : form.singleDueDate }),
        ...(form.scheduleEnabled && form.calculationMode === 'MANUAL' ? {
          manualInstallments: schedule.map((row) => ({ dueDate: row.dueDate, principal: Number(row.principalAmount), interest: Number(row.interestAmount) })),
        } : {}),
        excludedWeekdays: form.scheduleEnabled && form.calculationMode !== 'MANUAL' ? form.excludedWeekdays : [],
        excludedDates: form.scheduleEnabled && form.calculationMode !== 'MANUAL' ? excludedDates : [],
        paymentMethod: form.paymentMethod, bankAccountId: form.paymentMethod === 'CASH' ? undefined : form.bankAccountId,
        notes: form.notes.trim() || undefined,
      });
      toast.success('Préstamo guardado como borrador. Apruébalo y registra el desembolso para pasarlo a Cuentas por Pagar.');
      completeNotificationAction(actionToken);
      setCreateOpen(false);
      resetForm();
      await invalidateLoans();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo guardar el préstamo.'));
      failNotificationAction(actionToken);
    }
  };

  const transitionLoan = async (loan: SupplierLoan, action: 'approve' | 'disburse') => {
    setBusyId(loan.id);
    const token = beginNotificationAction();
    try {
      if (action === 'approve') await supplierLoansService.approve(loan.id);
      else await supplierLoansService.disburse(loan.id);
      toast.success(action === 'approve' ? 'Préstamo aprobado.' : 'Préstamo desembolsado y enviado a Cuentas por Pagar.');
      completeNotificationAction(token);
      await invalidateLoans();
    } catch (error) {
      toast.error(getApiErrorMessage(error, action === 'approve' ? 'No se pudo aprobar el préstamo.' : 'No se pudo desembolsar el préstamo.'));
      failNotificationAction(token);
    } finally { setBusyId(null); }
  };

  const manualDrafts = form.manualInstallments.length ? form.manualInstallments : [emptyManualInstallment()];
  const singleSchedule = asNumber(form.principal) > 0 && form.singleDueDate ? [{
    installmentNumber: 1, dueDate: form.singleDueDate, totalAmount: asNumber(form.principal) + interest,
    principalAmount: asNumber(form.principal), interestAmount: interest,
  }] : [];
  const supplierOptions = (Array.isArray(suppliersQuery.data) ? suppliersQuery.data : []) as SupplierOption[];
  const supplierSearchOptions = supplierOptions.map((supplier) => ({ label: supplier.name, value: supplier.id, description: supplier.code }));
  const paymentPlanSummary = form.scheduleEnabled
    ? estimate?.schedule.length
      ? `${form.calculationMode === 'MANUAL' ? 'A medida' : ({ DAILY: 'Diaria', WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' } as const)[form.frequency]} · ${estimate.schedule.length} ${estimate.schedule.length === 1 ? 'abono' : 'abonos'}`
      : 'Completa los datos para ver los abonos'
    : form.singleDueDate ? formatDateEs(form.singleDueDate) : 'Selecciona una fecha de vencimiento';

  return (
    <div className="min-w-0 space-y-5">
      {!createOpen ? <>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2"><CircleDollarSign className="size-5 text-primary" /><Badge variant="outline">Financiamiento recibido</Badge></div>
          <h2 className="text-xl font-black uppercase tracking-tight text-foreground sm:text-2xl">Préstamos de proveedores</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Registra el capital recibido, prepara el plan de pagos y controla cada abono en Cuentas por Pagar.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CustomerCreditSettingsButton canEdit={canCreate} />
          <SupplierLoanAccountingSettingsButton />
          {canCreate && <Button onClick={() => { resetForm(); setCreateOpen(true); }} className="shrink-0 gap-2"><Plus className="size-4" />Nuevo préstamo</Button>}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard label="Préstamos activos" value={String(summary.active)} icon={<Banknote className="size-4" />} />
        <SummaryCard label="Pendiente por pagar" value={formatExplicitAmount(summary.outstanding, baseCurrency)} icon={<AlertTriangle className="size-4" />} />
        <SummaryCard label="Préstamos registrados" value={String(loans.length)} icon={<CheckCircle2 className="size-4" />} />
      </div>

      <Card className="min-w-0 rounded-2xl border-border/50 shadow-sm">
        <CardHeader className="gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-sm font-black uppercase tracking-wide">Historial de préstamos</CardTitle>
          <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(220px,1fr)_180px]">
            <div className="relative min-w-0"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Buscar préstamo o proveedor" placeholder="Buscar préstamo o proveedor" value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" /></div>
            <Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Filtrar por estado"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los estados</SelectItem><SelectItem value="DRAFT">Borradores</SelectItem><SelectItem value="APPROVED">Aprobados</SelectItem><SelectItem value="ACTIVE">Activos</SelectItem><SelectItem value="PAID">Pagados</SelectItem></SelectContent></Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {loansQuery.isLoading ? <LoadingState /> : loansQuery.isError ? <ErrorState /> : searchedLoans.length === 0 ? <EmptyState /> : searchedLoans.map((loan) => {
            const expanded = expandedId === loan.id;
            const total = asNumber(loan.principal) + asNumber(loan.interestAmount);
            const remaining = (loan.installments || []).reduce((sum, installment) => {
              const balance = installmentBalances(installment);
              return sum + balance.principalDue + balance.interestDue;
            }, 0);
            return <Card key={loan.id} className="min-w-0 overflow-hidden rounded-xl border-border/50 bg-card shadow-none">
              <div className="flex min-w-0 flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="font-black text-foreground">{loan.number}</h3><Badge variant={statusVariant(loan.status) as any}>{STATUS_LABEL[loan.status] || loan.status}</Badge><span className="text-xs text-muted-foreground">{loan.branch?.name || 'Sucursal'}</span></div>
                  <p className="mt-1 truncate text-sm font-semibold text-foreground">{loan.supplier?.name || 'Proveedor'}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Registrado {formatDateEs(dateOnly(loan.loanDate))} · {loan.installments?.length || 0} cuotas · {loan.currency}</p>
                </div>
                <div className="grid grid-cols-2 gap-x-5 gap-y-1 text-right sm:grid-cols-3 lg:min-w-[360px]">
                  <MoneyValue label="Capital" amount={asNumber(loan.principal)} currency={loan.currency} format={formatExplicitAmount} />
                  <MoneyValue label="Interés" amount={asNumber(loan.interestAmount)} currency={loan.currency} format={formatExplicitAmount} />
                  <MoneyValue label={loan.status === 'ACTIVE' ? 'Pendiente' : 'Total'} amount={loan.status === 'ACTIVE' ? remaining : total} currency={loan.currency} format={formatExplicitAmount} strong />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canApprove && loan.status === 'DRAFT' && <Button size="sm" variant="outline" disabled={busyId === loan.id} onClick={() => transitionLoan(loan, 'approve')}>Aprobar</Button>}
                  {canDisburse && loan.status === 'APPROVED' && <Button size="sm" disabled={busyId === loan.id} onClick={() => transitionLoan(loan, 'disburse')}>Desembolsar</Button>}
                  <Button size="sm" variant="ghost" aria-expanded={expanded} aria-label={`${expanded ? 'Ocultar' : 'Ver'} plan de ${loan.number}`} onClick={() => setExpandedId(expanded ? null : loan.id)}>{expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}<span className="ml-1">Cuotas</span></Button>
                </div>
              </div>
              {expanded && <div className="border-t border-border/50 bg-muted/10 p-3 sm:p-4">
                {loan.status === 'APPROVED' && <p className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-200"><AlertTriangle className="mt-0.5 size-4 shrink-0" />El desembolso crea el ingreso vinculado y activa estas cuotas en Cuentas por Pagar.</p>}
                <InstallmentList loan={loan} canPay={canPay} onPay={(installment) => setPaymentTarget({ installment, currency: loan.currency, loanNumber: loan.number })} format={formatExplicitAmount} />
                {loan.notes && <p className="mt-3 whitespace-pre-wrap text-xs text-muted-foreground">{loan.notes}</p>}
              </div>}
            </Card>;
          })}
        </CardContent>
      </Card>
      </> : <section className="sales-document-editor min-w-0 max-w-full space-y-6 overflow-x-hidden animate-in slide-in-from-right duration-300" aria-label="Nuevo préstamo de proveedor">
        <header className="sales-document-header flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
            <Button type="button" variant="ghost" size="icon" aria-label="Volver a préstamos de proveedores" onClick={() => { setCreateOpen(false); resetForm(); }} className="shrink-0 rounded-full"><ChevronLeft className="size-5" /></Button>
            <div className="min-w-0">
              <h1 className="nh-module-title">Nuevo préstamo recibido</h1>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Se guardará como borrador; la aprobación y el desembolso se registran por separado</p>
            </div>
          </div>
          <div className="sales-document-actions flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="w-full rounded-xl px-6 sm:w-auto" onClick={() => { setCreateOpen(false); resetForm(); }}>Cancelar</Button>
            <Button type="submit" form="supplier-loan-create-form" disabled={suppliersQuery.isLoading || suppliersQuery.isError || loansQuery.isFetching} className="w-full rounded-xl px-6 sm:w-auto">Guardar</Button>
          </div>
        </header>
        <form id="supplier-loan-create-form" onSubmit={saveLoan} className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(280px,0.75fr)]">
          <Card className="min-w-0 rounded-2xl border-border/50 shadow-sm">
            <CardHeader className="pb-3"><CardTitle className="text-sm font-black uppercase tracking-wide">Datos del préstamo</CardTitle><p className="text-xs text-muted-foreground">El desembolso activará las cuotas y el registro contable correspondiente.</p></CardHeader>
            <CardContent className="space-y-5">
            <section className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Proveedor acreedor">
                <Combobox
                  id="supplier-loan-supplier-selector"
                  ariaLabel="Proveedor acreedor del préstamo"
                  required
                  options={supplierSearchOptions}
                  value={form.supplierId}
                  onChange={(supplierId) => setForm((current) => ({ ...current, supplierId }))}
                  placeholder={suppliersQuery.isLoading ? 'Cargando proveedores…' : 'Seleccionar proveedor'}
                  searchPlaceholder="Buscar por código o nombre…"
                  emptyMessage={supplierOptions.length ? 'No hay proveedores que coincidan con la búsqueda.' : 'No hay proveedores acreedores disponibles.'}
                  disabled={suppliersQuery.isLoading || suppliersQuery.isError}
                  className="h-8 text-xs"
                />
                {suppliersQuery.isError && <p role="alert" className="text-xs text-destructive">No se pudieron cargar los proveedores.</p>}
              </Field>
              <Field label="Fecha del préstamo"><Input type="date" value={form.loanDate} onChange={(event) => setForm((current) => ({ ...current, loanDate: event.target.value }))} required /></Field>
              <Field label="Monto recibido"><Input type="number" inputMode="decimal" min="0.01" step="0.01" currencyPrecision value={form.principal} onChange={(event) => setForm((current) => ({ ...current, principal: event.target.value }))} required /></Field>
              <Field label="Interés">
                <Select value={form.interestMode} onValueChange={(value) => setForm((current) => ({
                  ...current,
                  interestMode: value as SupplierLoanInterestMode,
                  interestValue: value === 'NONE' ? '' : current.interestValue,
                }))}>
                  <SelectTrigger aria-label="Tipo de interés"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Sin interés</SelectItem>
                    <SelectItem value="FIXED_AMOUNT">Monto fijo</SelectItem>
                    <SelectItem value="PERCENTAGE">Porcentaje único</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {form.interestMode !== 'NONE' && <Field label={form.interestMode === 'PERCENTAGE' ? 'Porcentaje sobre el principal (%)' : 'Monto de interés'}>
                <Input
                  type="number" inputMode="decimal" min="0" max={form.interestMode === 'PERCENTAGE' ? 100 : undefined}
                  step="0.01" currencyPrecision value={form.interestValue}
                  onChange={(event) => setForm((current) => ({ ...current, interestValue: event.target.value }))}
                  required
                />
              </Field>}
              <Field label="Moneda"><Select value={form.currency} onValueChange={(value) => setForm((current) => ({ ...current, currency: value as 'NIO' | 'USD', exchangeRate: value === baseCurrency ? '1' : String(exchangeRate || 1) }))}><SelectTrigger aria-label="Moneda"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="NIO">NIO · Córdoba</SelectItem><SelectItem value="USD">USD · Dólar</SelectItem></SelectContent></Select></Field>
              {form.currency !== baseCurrency && <Field label="Tasa de cambio"><Input type="number" inputMode="decimal" min="0.000001" step="0.000001" value={form.exchangeRate} onChange={(event) => setForm((current) => ({ ...current, exchangeRate: event.target.value }))} required /></Field>}
              <Field label="Se recibe en"><Select value={form.paymentMethod} onValueChange={(value) => setForm((current) => ({ ...current, paymentMethod: value as typeof current.paymentMethod, bankAccountId: value === 'CASH' ? '' : current.bankAccountId }))}><SelectTrigger aria-label="Medio de desembolso"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="CASH">Caja en efectivo</SelectItem><SelectItem value="TRANSFER">Transferencia bancaria</SelectItem><SelectItem value="CHECK">Cheque</SelectItem><SelectItem value="CARD">Tarjeta</SelectItem></SelectContent></Select></Field>
              {form.paymentMethod !== 'CASH' && <BankAccountSelect value={form.bankAccountId} onChange={(value) => setForm((current) => ({ ...current, bankAccountId: value }))} currency={form.currency} label="Cuenta bancaria de destino" />}
            </section>

            <Field label="Notas"><Input value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Condiciones u observaciones del préstamo" maxLength={2000} /></Field>
            </CardContent>
          </Card>
          <Card className="h-fit min-w-0 self-start rounded-2xl border-border/50 p-4 sm:p-5">
            <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Resumen financiero</p>
            <div className="mt-4 space-y-3">
              <div className="flex min-w-0 items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Principal recibido</span><span className="shrink-0 font-semibold tabular-nums">{formatExplicitAmount(asNumber(form.principal), form.currency)}</span></div>
              <div className="flex min-w-0 items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Interés</span><span className="shrink-0 font-semibold tabular-nums">{formatExplicitAmount(interest, form.currency)}</span></div>
              <div className="flex min-w-0 items-center justify-between gap-3 border-t border-border/50 pt-3 text-base"><span className="font-bold">Total por pagar</span><span className="shrink-0 font-black tabular-nums text-primary">{formatExplicitAmount(roundCurrencyNumber(asNumber(form.principal) + interest), form.currency)}</span></div>
              <div className="rounded-xl border border-border/50 bg-muted/20 p-3 text-xs"><p className="font-semibold text-foreground">{form.scheduleEnabled ? 'Plan de pagos' : 'Pago único'}</p><p className="mt-1 text-muted-foreground">{paymentPlanSummary}</p></div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">El saldo se enviará a Cuentas por Pagar al desembolsar. El interés se reconoce contablemente al registrar cada abono.</p>
            </div>
          </Card>
          <Card className="col-span-full min-w-0 rounded-2xl border-border/50 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-black uppercase tracking-wide">Plan de abonos</CardTitle>
              <p className="text-xs text-muted-foreground">Configura una fecha única, cuotas automáticas o un plan a medida.</p>
            </CardHeader>
            <CardContent>
              <section className="min-w-0 space-y-3 rounded-2xl border border-border/50 p-3 sm:p-4">
                {!form.scheduleEnabled ? <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(220px,260px)] sm:items-end">
                  <div className="flex items-start gap-2"><input id="supplier-loan-plan-enabled" type="checkbox" checked={form.scheduleEnabled} onChange={(event) => setForm((current) => ({ ...current, scheduleEnabled: event.target.checked }))} className="mt-1 size-4 accent-primary" /><div><Label htmlFor="supplier-loan-plan-enabled" className="cursor-pointer text-sm font-semibold">Definir un plan de pagos</Label><p className="mt-1 text-xs text-muted-foreground">Sin un plan, se genera una cuota única en la fecha de vencimiento.</p></div></div>
                  <Field label="Fecha de vencimiento"><Input type="date" value={form.singleDueDate} onChange={(event) => setForm((current) => ({ ...current, singleDueDate: event.target.value }))} required /></Field>
                </div> : <>
                  <CustomerCreditPlanEditor
                    idPrefix="supplier-loan"
                    enabled={form.scheduleEnabled}
                    onEnabledChange={(enabled) => setForm((current) => ({ ...current, scheduleEnabled: enabled }))}
                    calculationMode={form.calculationMode}
                    onCalculationModeChange={(calculationMode) => setForm((current) => ({ ...current, calculationMode }))}
                    frequency={form.frequency}
                    onFrequencyChange={(frequency) => setForm((current) => ({ ...current, frequency }))}
                    firstInstallmentDate={form.firstInstallmentDate}
                    onFirstInstallmentDateChange={(firstInstallmentDate) => setForm((current) => ({ ...current, firstInstallmentDate }))}
                    finalDueDate={form.finalDueDate}
                    onFinalDueDateChange={(finalDueDate) => setForm((current) => ({ ...current, finalDueDate }))}
                    installmentAmount={form.installmentAmount}
                    onInstallmentAmountChange={(installmentAmount) => setForm((current) => ({ ...current, installmentAmount }))}
                    estimate={estimate}
                    currency={form.currency}
                    formatAmount={(amount) => formatExplicitAmount(amount, form.currency)}
                    manualInstallments={manualDrafts}
                    onManualInstallmentChange={updateManualInstallment}
                    onAddManualInstallment={() => setForm((current) => ({ ...current, manualInstallments: [...current.manualInstallments, emptyManualInstallment()] }))}
                    onRemoveManualInstallment={(index) => setForm((current) => ({ ...current, manualInstallments: current.manualInstallments.filter((_, rowIndex) => rowIndex !== index) }))}
                  />
                  {form.calculationMode !== 'MANUAL' && <CustomerCreditCalendarSelector
                    excludedWeekdays={form.excludedWeekdays}
                    holidayIds={form.holidayIds}
                    onChange={(calendar) => setForm((current) => ({ ...current, ...calendar }))}
                  />}
                </>}
                {!form.scheduleEnabled && <CustomerCreditInstallmentSchedule
                  installments={singleSchedule} currency={form.currency} formatAmount={(amount) => formatExplicitAmount(amount, form.currency)}
                  principalAmount={asNumber(form.principal)} interestAmount={interest} totalAmount={asNumber(form.principal) + interest} finalDueDate={form.singleDueDate}
                />}
              </section>
            </CardContent>
          </Card>
        </form>
      </section>}

      <PaymentDialog
        key={paymentTarget?.installment.id || 'closed'}
        target={paymentTarget}
        onOpenChange={(open) => { if (!open) setPaymentTarget(null); }}
        onSaved={invalidateLoans}
      />
    </div>
  );
}

function SupplierLoanAccountingSettingsButton() {
  const { canPerform } = useAuth();
  const canEdit = canPerform('ACCOUNTING_CONFIG', 'edit');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [liabilityCode, setLiabilityCode] = useState('');
  const [interestExpenseCode, setInterestExpenseCode] = useState('');

  useEffect(() => {
    if (!open || !canEdit) return;
    let active = true;
    setLoading(true);
    void Promise.all([contabilidadService.getConfig(), contabilidadService.getChartOfAccounts()])
      .then(([configResponse, accountsResponse]) => {
        if (!active) return;
        const unwrap = (value: any) => value?.data?.data ?? value?.data ?? value;
        const configValue = unwrap(configResponse);
        const config = configValue?.config || configValue || {};
        const mappings = config.accountMappings?.supplierLoan || {};
        const mappingCode = (value: unknown) => String(Array.isArray(value) ? value[0] || '' : value || '');
        setLiabilityCode(mappingCode(mappings.liability));
        setInterestExpenseCode(mappingCode(mappings.interestExpense));
        const accountValue = unwrap(accountsResponse);
        const roots = Array.isArray(accountValue) ? accountValue : Array.isArray(accountValue?.items) ? accountValue.items : [];
        const flattened: any[] = [];
        const visit = (items: any[]) => items.forEach((account) => {
          flattened.push(account);
          if (Array.isArray(account.children)) visit(account.children);
        });
        visit(roots);
        setAccounts(flattened.filter((account) => !account.children?.length && account.isActive !== false && account.acceptsPostings !== false));
      })
      .catch((error: any) => toast.error(getApiErrorMessage(error, 'No se pudo cargar la configuración contable.')))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, canEdit]);

  const save = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await contabilidadService.updateConfig({ accountMappingPatches: [
        { moduleId: 'supplierLoan', fieldKey: 'liability', value: liabilityCode },
        { moduleId: 'supplierLoan', fieldKey: 'interestExpense', value: interestExpenseCode },
      ] });
      toast.success('Cuentas contables de préstamos recibidos guardadas.');
      setOpen(false);
    } catch (error: any) {
      toast.error(getApiErrorMessage(error, 'No se pudieron guardar las cuentas contables.'));
    } finally { setSaving(false); }
  };

  if (!canEdit) return null;
  const optionsFor = (type: string) => accounts.filter((account) => String(account.type || '').toUpperCase() === type);
  const renderAccount = (label: string, type: 'LIABILITY' | 'EXPENSE', value: string, onChange: (code: string) => void) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value || '__UNCONFIGURED__'} onValueChange={(next) => onChange(next === '__UNCONFIGURED__' ? '' : next)}>
        <SelectTrigger><SelectValue placeholder="Seleccionar cuenta" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="__UNCONFIGURED__">Sin configurar</SelectItem>
          {optionsFor(type).map((account) => <SelectItem key={account.code} value={String(account.code)}>{account.code} · {account.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  return <>
    <Button type="button" variant="outline" onClick={() => setOpen(true)} className="h-10 gap-2 rounded-xl px-4 text-[10px] font-black uppercase tracking-widest"><Settings2 className="size-4" /> Cuentas contables</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl sm:max-w-xl">
        <DialogHeader><DialogTitle>Cuentas contables de préstamos recibidos</DialogTitle><DialogDescription>Configura las cuentas que se usarán al desembolsar el préstamo y al pagar el interés de cada cuota. Si Contabilidad está activa, las operaciones esperarán esta configuración.</DialogDescription></DialogHeader>
        {loading ? <p role="status" className="py-6 text-sm text-muted-foreground">Cargando cuentas contables…</p> : <div className="grid gap-4 sm:grid-cols-2">
          {renderAccount('Pasivo por préstamos de proveedores', 'LIABILITY', liabilityCode, setLiabilityCode)}
          {renderAccount('Gasto por intereses', 'EXPENSE', interestExpenseCode, setInterestExpenseCode)}
        </div>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancelar</Button><Button type="button" onClick={() => void save()} disabled={loading || saving}>{saving ? 'Guardando…' : 'Guardar configuración'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

export function SupplierLoanPayablesPanel({ branchId, readOnly = false }: { branchId?: string | null; readOnly?: boolean }) {
  const { user, canPerform } = useAuth();
  const { formatExplicitAmount } = useCurrency();
  const queryClient = useQueryClient();
  const tenantId = String(user?.clientTenantId || user?.tenantId || '');
  const scopedBranchId = branchId || undefined;
  const canPay = !readOnly && canPerform('FINANCIAL_SUPPLIER_LOANS', 'pay');
  const canRead = canPerform('FINANCIAL_SUPPLIER_LOANS', 'read') || canPerform('FINANCIAL_PAYABLES', 'read');
  const query = useQuery({
    queryKey: ['finance', 'supplier-loan-payables', tenantId, scopedBranchId || 'scoped'],
    queryFn: ({ signal }) => supplierLoansService.getPayables({ branchId: scopedBranchId }, signal),
    enabled: Boolean(tenantId && canRead), staleTime: 30_000, refetchOnWindowFocus: false,
  });
  const [paymentTarget, setPaymentTarget] = useState<{ installment: any; currency: string; loanNumber: string } | null>(null);
  const invalidate = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['finance', 'supplier-loan-payables'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'supplier-loans'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'income'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'dashboard-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-kpi-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-lookup'] }),
    queryClient.invalidateQueries({ queryKey: ['purchases', 'suppliers-kpi-filtered-rows'] }),
  ]);
  const rows = Array.isArray(query.data) ? query.data : [];
  if (!canRead) return null;
  if (query.isLoading) return <p className="rounded-xl border border-border/50 p-4 text-sm text-muted-foreground">Cargando cuotas de préstamos…</p>;
  if (query.isError) return <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">No se pudieron cargar los préstamos pendientes.</p>;
  return <>
    <Card className="min-w-0 rounded-2xl border-border/50 shadow-sm">
      <CardHeader className="pb-3"><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle className="text-sm font-black uppercase tracking-wide">Cuotas de préstamos de proveedores</CardTitle><Badge variant="outline">{rows.length} pendientes</Badge></div><p className="text-xs text-muted-foreground">{readOnly ? 'Saldo informativo de préstamos recibidos, incluido en este módulo de Cuentas por Pagar.' : 'Registra aquí los abonos; el mismo historial aparece en Préstamos de proveedores.'}</p></CardHeader>
      <CardContent>
        {rows.length === 0 ? <div className="rounded-xl border border-dashed border-border/60 p-6 text-center text-sm text-muted-foreground">No hay cuotas activas pendientes de pago.</div> : <div className="space-y-2">
          {rows.map((row: any) => <div key={row.id} className="grid min-w-0 gap-3 rounded-xl border border-border/50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(120px,auto)_auto] sm:items-center">
            <div className="min-w-0"><p className="truncate text-sm font-bold">{row.loan?.supplier?.name || 'Proveedor'} · {row.loan?.number}</p><p className="mt-1 text-xs text-muted-foreground">Cuota {row.sequence} · vence {formatDateEs(dateOnly(row.dueDate))} · {row.loan?.branch?.name || 'Sucursal'}</p></div>
            <div className="sm:text-right"><p className="text-[10px] font-bold uppercase text-muted-foreground">Pendiente</p><p className="font-black tabular-nums">{formatExplicitAmount(asNumber(row.outstandingPrincipal) + asNumber(row.outstandingInterest), row.loan?.currency || 'NIO')}</p></div>
            {canPay && <Button size="sm" onClick={() => setPaymentTarget({ installment: row, currency: row.loan?.currency || 'NIO', loanNumber: row.loan?.number })}>Registrar abono</Button>}
          </div>)}
        </div>}
      </CardContent>
    </Card>
    {!readOnly && <PaymentDialog key={paymentTarget?.installment.id || 'closed'} target={paymentTarget} onOpenChange={(open) => { if (!open) setPaymentTarget(null); }} onSaved={invalidate} />}
  </>;
}

function InstallmentList({ loan, canPay, onPay, format }: { loan: SupplierLoan; canPay: boolean; onPay: (installment: LoanInstallment) => void; format: (amount: number, currency: any) => string }) {
  if (!loan.installments?.length) return <p className="text-xs text-muted-foreground">No hay cuotas en este préstamo.</p>;
  return <div className="max-h-[420px] min-w-0 overflow-auto rounded-xl border border-border/50">
    <table className="w-full min-w-[680px] text-xs">
      <thead className="sticky top-0 z-10 bg-muted/95 text-left"><tr><th className="p-2.5">Cuota</th><th className="p-2.5">Vence</th><th className="p-2.5 text-right">Capital</th><th className="p-2.5 text-right">Interés</th><th className="p-2.5 text-right">Pendiente</th><th className="p-2.5">Estado</th><th className="p-2.5" /></tr></thead>
      <tbody>{loan.installments.map((installment) => {
        const balance = installmentBalances(installment);
        const outstanding = balance.principalDue + balance.interestDue;
        const status = outstanding <= 0.01 ? 'PAID' : balance.principalPaid + balance.interestPaid > 0 ? 'PARTIAL' : installment.status;
        return <tr key={installment.id} className="border-t border-border/40">
          <td className="p-2.5 font-bold">{installment.sequence}</td><td className="p-2.5 whitespace-nowrap">{formatDateEs(dateOnly(installment.dueDate))}</td>
          <td className="p-2.5 text-right tabular-nums">{format(asNumber(installment.principal), loan.currency)}</td><td className="p-2.5 text-right tabular-nums">{format(asNumber(installment.interest), loan.currency)}</td>
          <td className="p-2.5 text-right font-bold tabular-nums">{format(outstanding, loan.currency)}</td><td className="p-2.5"><Badge variant={status === 'PAID' ? 'default' : status === 'PARTIAL' ? 'secondary' : 'outline'}>{status === 'PAID' ? 'Pagada' : status === 'PARTIAL' ? 'Parcial' : 'Pendiente'}</Badge></td>
          <td className="p-2.5 text-right">{canPay && loan.status === 'ACTIVE' && outstanding > 0.01 && <Button size="sm" variant="outline" className="h-7" onClick={() => onPay(installment)}>Abonar</Button>}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function PaymentDialog({ target, onOpenChange, onSaved }: { target: { installment: any; currency: string; loanNumber: string } | null; onOpenChange: (open: boolean) => void; onSaved: () => Promise<unknown> }) {
  const { formatExplicitAmount } = useCurrency();
  const installment = target?.installment;
  const balance = installment ? installmentBalances(installment) : { principalDue: 0, interestDue: 0 };
  const totalDue = balance.principalDue + balance.interestDue;
  const [amount, setAmount] = useState(() => String(Number(totalDue.toFixed(2))));
  const [paidAt, setPaidAt] = useState(today());
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'TRANSFER' | 'CHECK' | 'CARD'>('CASH');
  const [bankAccountId, setBankAccountId] = useState('');
  const [saving, setSaving] = useState(false);

  const handleOpenChange = (open: boolean) => {
    onOpenChange(open);
  };
  const pay = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || !installment) return;
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return toast.error('El abono debe ser mayor que cero.');
    if (numericAmount > totalDue + 0.01) return toast.error('El abono no puede superar el saldo de la cuota.');
    if (paymentMethod !== 'CASH' && !bankAccountId) return toast.error('Selecciona la cuenta bancaria de salida.');
    setSaving(true);
    const token = beginNotificationAction();
    try {
      await supplierLoansService.pay(installment.id, {
        amount: numericAmount, paidAt, paymentMethod,
        bankAccountId: paymentMethod === 'CASH' ? undefined : bankAccountId,
        idempotencyKey: globalThis.crypto?.randomUUID?.() || `supplier-loan-${installment.id}-${Date.now()}`,
      });
      toast.success('Abono registrado. El interés se reconoció en este pago.');
      completeNotificationAction(token);
      handleOpenChange(false);
      await onSaved();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo registrar el abono.'));
      failNotificationAction(token);
    } finally { setSaving(false); }
  };

  return <Dialog open={Boolean(target)} onOpenChange={handleOpenChange}>
    <DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>Registrar abono</DialogTitle><DialogDescription>Préstamo {target?.loanNumber} · cuota {installment?.sequence}</DialogDescription></DialogHeader>
      <form onSubmit={pay} className="min-w-0 space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/50 bg-muted/20 p-3 text-sm"><div><p className="text-[10px] font-bold uppercase text-muted-foreground">Capital pendiente</p><p className="font-bold">{target && formatExplicitAmount(balance.principalDue, target.currency as any)}</p></div><div><p className="text-[10px] font-bold uppercase text-muted-foreground">Interés pendiente</p><p className="font-bold">{target && formatExplicitAmount(balance.interestDue, target.currency as any)}</p></div></div>
        <Field label={`Monto del abono (${target?.currency || 'NIO'})`}><Input type="number" inputMode="decimal" min="0.01" max={totalDue} step="0.01" currencyPrecision value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
        <Field label="Fecha del pago"><Input type="date" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} required /></Field>
        <Field label="Sale de"><Select value={paymentMethod} onValueChange={(value) => { setPaymentMethod(value as typeof paymentMethod); if (value === 'CASH') setBankAccountId(''); }}><SelectTrigger aria-label="Medio del pago"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="CASH">Caja en efectivo</SelectItem><SelectItem value="TRANSFER">Transferencia</SelectItem><SelectItem value="CHECK">Cheque</SelectItem><SelectItem value="CARD">Tarjeta</SelectItem></SelectContent></Select></Field>
        {paymentMethod !== 'CASH' && <BankAccountSelect value={bankAccountId} onChange={setBankAccountId} currency={target?.currency} label="Cuenta bancaria de salida" />}
        <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">El sistema aplica el abono primero a los intereses pendientes y después al capital. El asiento se genera en la misma operación cuando Contabilidad está conectada.</p>
        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row"><Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>Cancelar</Button><Button type="submit" disabled={saving || !amount}>{saving ? 'Registrando…' : 'Confirmar abono'}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function SummaryCard({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return <Card className="min-w-0 rounded-2xl border-border/50 shadow-sm"><CardContent className="flex min-w-0 items-center justify-between gap-3 p-4"><div className="min-w-0"><p className="truncate text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</p><p className="mt-1 truncate text-xl font-black tabular-nums text-foreground">{value}</p></div><div className="rounded-xl bg-primary/10 p-2.5 text-primary">{icon}</div></CardContent></Card>;
}

function MoneyValue({ label, amount, currency, format, strong = false }: { label: string; amount: number; currency: string; format: (amount: number, currency: any) => string; strong?: boolean }) {
  return <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p><p className={`mt-0.5 truncate tabular-nums ${strong ? 'text-sm font-black text-foreground' : 'text-xs font-semibold text-foreground/85'}`}>{format(amount, currency)}</p></div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-1.5"><Label className="text-xs font-semibold">{label}</Label>{children}</div>;
}

function LoadingState() { return <div role="status" className="rounded-xl border border-border/50 p-8 text-center text-sm text-muted-foreground">Cargando préstamos de proveedores…</div>; }
function ErrorState() { return <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">No se pudieron cargar los préstamos. Intenta actualizar la vista.</div>; }
function EmptyState() { return <div className="rounded-xl border border-dashed border-border/60 p-8 text-center"><CircleDollarSign className="mx-auto size-8 text-muted-foreground/50" /><p className="mt-2 text-sm font-semibold">No hay préstamos que mostrar</p><p className="mt-1 text-xs text-muted-foreground">Los préstamos recibidos aparecerán aquí al registrarlos.</p></div>; }
