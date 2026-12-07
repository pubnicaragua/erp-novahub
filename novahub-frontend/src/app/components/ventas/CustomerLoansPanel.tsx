import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CalendarDays, ChevronDown, ChevronLeft, CircleDollarSign, Clock3, FileText, Loader2, Plus, Save, Settings2, Printer } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { DateField } from '../ui/DateField';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Combobox } from '../ui/Combobox';
import { BankAccountSelect } from '../ui/BankAccountSelect';
import { cajaService } from '../../services/caja.service';
import { customerCreditCalendarService, customerLoansService, customersService } from '../../services/ventas.service';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { toast } from '@/app/services/toast';
import { getCustomerLoanMoraActions } from '../../utils/customer-loan-permissions';
import { getCurrencyDecimalPlaces, roundCurrencyNumber } from '../../utils/currency';
import { calculateCustomerCreditPlanEstimate, type CustomerCreditManualInstallmentDraft, type CustomerCreditPlanInstallment } from '../../utils/customerCreditInstallmentPlan';
import { CustomerCreditInstallmentSchedule } from './CustomerCreditInstallmentSchedule';
import { generateCustomerCreditInstallmentReport } from '../../utils/customerCreditInstallmentReport';
import { generateCustomerDebtStatementReport } from '../../utils/customerDebtStatementReport';
import { CustomerCreditCalendarSelector } from './CustomerCreditCalendarSelector';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { cn } from '../ui/utils';

type MoraType = { id: string; name: string; description: string; isActive: boolean };
type LoanFrequency = 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
type CustomerLoan = {
  id: string;
  principal: number | string;
  interest: number | string;
  principalBalance?: number | string;
  interestBalance?: number | string;
  installmentAmount?: number | string | null;
  planEnabled?: boolean;
  firstInstallmentDate?: string | null;
  installments?: Array<{ id: string; installmentNumber: number; dueDate: string; totalAmount: number | string; principalAmount: number | string; interestAmount: number | string; principalPaid: number | string; interestPaid: number | string; remainingAmount?: number | string; status?: string }>;
  nextInstallment?: { dueDate: string; remainingAmount: number | string } | null;
  overdueBalance?: number | string;
  paymentHistory?: Array<any>;
  total: number | string;
  frequency: LoanFrequency | null;
  planCalculationMode?: 'AMOUNT' | 'DEADLINE' | 'MANUAL' | null;
  dueDate: string;
  currency: string;
  moraTypeNameSnapshot?: string | null;
  moraTypeDescriptionSnapshot?: string | null;
  invoice: { id: string; number: string; date: string; dueDate?: string | null; total: number | string; amountPaid: number | string; balance: number | string; currency: string; status: string };
};
const loanFrequencyLabels: Record<LoanFrequency, string> = {
  DAILY: 'Diaria',
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
};
type CashSessionOption = { id: string; registerId: string; registerName: string; sessionName: string };
type LoanCurrency = 'NIO' | 'USD';
const emptyManualInstallment = (): CustomerCreditManualInstallmentDraft => ({ dueDate: '', totalAmount: '', interestAmount: '' });
const emptyInstallmentSchedule: CustomerCreditPlanInstallment[] = [];

const unwrap = (response: any) => response?.data?.data ?? response?.data ?? response;
const unwrapList = (response: any): any[] => {
  const value = unwrap(response);
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  return [];
};
const money = (value: unknown, currency: string) => new Intl.NumberFormat('es-NI', {
  style: 'currency', currency: String(currency || 'NIO').toUpperCase(), maximumFractionDigits: getCurrencyDecimalPlaces(),
}).format(Number(value || 0));
const localDate = (value?: string | null) => {
  if (!value) return 'Sin fecha';
  const raw = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(Number(raw.slice(0, 4)), Number(raw.slice(5, 7)) - 1, Number(raw.slice(8, 10)))
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? 'Sin fecha' : new Intl.DateTimeFormat('es-NI', { dateStyle: 'medium' }).format(date);
};

interface CustomerLoansPanelProps {
  customerId: string;
  customerName: string;
  customerOptions?: Array<{ label: string; value: string; description?: string }>;
  customerSearchPending?: boolean;
  customerSearchError?: boolean;
  customerSearchEmpty?: boolean;
  onCustomerChange?: (customerId: string) => void;
  onCustomerSearchChange?: (search: string) => void;
  moraTypeId?: string | null;
  moraType?: MoraType | null;
  enabled: boolean;
  canCreateLoan: boolean;
  canCreateMora: boolean;
  canEditMora: boolean;
  onUpdated?: () => void;
  onMoraTypeUpdated?: (moraType: MoraType | null) => void;
  onReady?: () => void;
  initialCreateOpen?: boolean;
  dialogOnly?: boolean;
  focusLoanId?: string | null;
  detailMode?: boolean;
  canRegisterPayment?: boolean;
  onRegisterPayment?: (loan: CustomerLoan) => void;
  fullPageCreate?: boolean;
  onCreateCancel?: () => void;
  onRequestCreatePage?: () => void;
}

export function CustomerLoansPanel({ customerId, customerName, customerOptions = [], customerSearchPending = false, customerSearchError = false, customerSearchEmpty = false, onCustomerChange, onCustomerSearchChange, moraTypeId, moraType, enabled, canCreateLoan, canCreateMora, canEditMora, onUpdated, onMoraTypeUpdated, onReady, initialCreateOpen = false, dialogOnly = false, focusLoanId, detailMode = false, canRegisterPayment = false, onRegisterPayment, fullPageCreate = false, onCreateCancel, onRequestCreatePage }: CustomerLoansPanelProps) {
  const { baseCurrency } = useCurrency();
  const { user, selectedBranchId } = useAuth();
  const { themeConfig } = useTheme();
  const queryClient = useQueryClient();
  const tenantId = String(user?.clientTenantId || user?.tenantId || '');
  const loansQueryKey = useMemo(() => ['sales', 'customer-loans', tenantId, selectedBranchId || 'all-branches', customerId] as const, [tenantId, selectedBranchId, customerId]);
  const loansQuery = useInfiniteQuery({
    queryKey: loansQueryKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => customersService.getCustomerLoansPage(customerId, { limit: 50, cursor: pageParam || undefined }, signal),
    getNextPageParam: (page) => page.hasMore ? page.nextCursor || undefined : undefined,
    enabled: Boolean(!fullPageCreate && enabled && tenantId && customerId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const moraTypesQuery = useQuery({
    queryKey: ['sales', 'customer-loan-mora-types', tenantId],
    queryFn: customersService.getLoanMoraTypes,
    enabled: Boolean(!fullPageCreate && enabled && tenantId && customerId),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const loans = loansQuery.data?.pages.flatMap((page) => page.data) as CustomerLoan[] | undefined || [];
  const moraTypes = unwrapList(moraTypesQuery.data) as MoraType[];
  const moraActions = getCustomerLoanMoraActions(canCreateMora, canEditMora);
  const loading = loansQuery.isPending || moraTypesQuery.isPending;
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const loanCreateActive = fullPageCreate || createOpen;
  const [moraOpen, setMoraOpen] = useState(false);
  const [moraFormOpen, setMoraFormOpen] = useState(false);
  const [editingMora, setEditingMora] = useState<MoraType | null>(null);
  const [moraName, setMoraName] = useState('');
  const [moraDescription, setMoraDescription] = useState('');
  const [assignedMoraTypeId, setAssignedMoraTypeId] = useState(moraTypeId || '');
  const [moraTypeSelection, setMoraTypeSelection] = useState(moraTypeId || '');
  const readyReported = useRef(false);
  const initialCreateHandled = useRef(false);
  const [form, setForm] = useState<{
    principal: string; interest: string; interestMode: 'NONE' | 'FIXED_AMOUNT' | 'PERCENTAGE'; frequency: LoanFrequency;
    dueDate: string; firstInstallmentDate: string; planCalculationMode: 'AMOUNT' | 'DEADLINE' | 'MANUAL';
    planEnabled: boolean; installmentAmount: string; manualInstallments: CustomerCreditManualInstallmentDraft[];
    excludedWeekdays: number[]; holidayIds: string[];
    currency: LoanCurrency; disbursementSource: 'CASH' | 'BANK';
    cashRegisterSessionId: string; bankAccountId: string; notes: string;
  }>({
    principal: '', interest: '', interestMode: 'NONE', frequency: 'WEEKLY' as LoanFrequency, dueDate: '', firstInstallmentDate: '', planCalculationMode: 'AMOUNT', planEnabled: false, installmentAmount: '', manualInstallments: [emptyManualInstallment()], excludedWeekdays: [], holidayIds: [],
    currency: baseCurrency as LoanCurrency, disbursementSource: 'CASH',
    cashRegisterSessionId: '', bankAccountId: '', notes: '',
  });
  const deferredLoanInstallmentAmount = useDebouncedValue(form.installmentAmount);

  const loadLoans = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: loansQueryKey });
  }, [queryClient, loansQueryKey]);

  useEffect(() => {
    if (loansQuery.error) toast.error((loansQuery.error as any)?.message || 'No se pudo cargar el historial de préstamos.');
  }, [loansQuery.error]);

  useEffect(() => {
    if (moraTypesQuery.error) toast.error((moraTypesQuery.error as any)?.message || 'No se pudieron cargar los tipos de mora.');
  }, [moraTypesQuery.error]);

  useEffect(() => {
    readyReported.current = false;
  }, [customerId, enabled]);

  useEffect(() => {
    if (!enabled || !initialCreateOpen || initialCreateHandled.current) return;
    initialCreateHandled.current = true;
    setCreateOpen(true);
  }, [enabled, initialCreateOpen]);

  useEffect(() => {
    if (!enabled || !focusLoanId || !loansQuery.isSuccess) return;
    const timer = window.setTimeout(() => document.getElementById(`customer-loan-${focusLoanId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => window.clearTimeout(timer);
  }, [enabled, focusLoanId, loansQuery.isSuccess, loansQuery.dataUpdatedAt]);

  useEffect(() => {
    if (!enabled || readyReported.current || !loansQuery.isSuccess || !moraTypesQuery.isSuccess) return;
    readyReported.current = true;
    onReady?.();
  }, [enabled, loansQuery.isSuccess, moraTypesQuery.isSuccess, loansQuery.dataUpdatedAt, moraTypesQuery.dataUpdatedAt, onReady]);

  useEffect(() => {
    const currentId = moraTypeId || '';
    setAssignedMoraTypeId(currentId);
    setMoraTypeSelection(currentId);
  }, [customerId, moraTypeId]);

  const cashSessionsQuery = useQuery({
    queryKey: ['caja', 'customer-loan-disbursement-sessions', tenantId, user?.id],
    queryFn: async () => {
      const registers = unwrapList(await cajaService.getRegisterLookup());
      const sessions = await Promise.all(registers.filter((item: any) => item.isActive !== false).map(async (register: any) => {
        try {
          const active = unwrap(await cajaService.getActiveSession(String(register.id)));
          const session = active?.session || active?.activeSession || active;
          const id = String(session?.id || session?.sessionId || '');
          if (!id || String(session?.status || 'OPEN').toUpperCase() !== 'OPEN') return null;
          return { id, registerId: String(register.id), registerName: String(register.name || register.code || 'Caja'), sessionName: String(session.name || session.number || '') } satisfies CashSessionOption;
        } catch { return null; }
      }));
      return sessions.filter((item): item is CashSessionOption => item !== null);
    },
    enabled: loanCreateActive && form.disbursementSource === 'CASH' && Boolean(tenantId),
  });
  const cashSessions = cashSessionsQuery.data ?? [];
  const holidaysQuery = useQuery({
    queryKey: ['sales', 'customer-credit-holidays', tenantId, selectedBranchId || 'all-branches'],
    queryFn: async () => unwrapList(await customerCreditCalendarService.listHolidays()) as Array<{ id: string; name: string; date: string }>,
    enabled: Boolean(loanCreateActive && enabled && tenantId),
    staleTime: 60_000,
  });
  const cashLoading = cashSessionsQuery.isFetching;
  const selectedCashSessionId = cashSessions.some((item) => item.id === form.cashRegisterSessionId)
    ? form.cashRegisterSessionId
    : cashSessions[0]?.id || '';

  useEffect(() => {
    if (cashSessionsQuery.error) toast.error((cashSessionsQuery.error as any)?.message || 'No se pudieron cargar las sesiones de Caja.');
  }, [cashSessionsQuery.error]);

  const pageSummary = loansQuery.data?.pages[0]?.summary;
  const loadedLoanCount = loansQuery.data?.pages.reduce((total, page) => total + page.data.length, 0) ?? loans.length;
  const totalLoanCount = pageSummary?.totalCount ?? (loansQuery.hasNextPage ? `${loadedLoanCount}+` : loadedLoanCount);
  const outstandingByCurrency = pageSummary?.outstandingByCurrency.reduce<Record<string, number>>((totals, item) => {
    totals[item.currency] = Number(item.amount || 0);
    return totals;
  }, {}) ?? loans.reduce<Record<string, number>>((totals, loan) => {
    const currency = String(loan.invoice?.currency || loan.currency || baseCurrency).toUpperCase();
    totals[currency] = (totals[currency] || 0) + Math.max(0, Number(loan.invoice?.balance || 0));
    return totals;
  }, {});
  const formInterest = form.interestMode === 'NONE' ? 0 : form.interestMode === 'PERCENTAGE'
    ? roundCurrencyNumber(Number(form.principal || 0) * Number(form.interest || 0) / 100)
    : roundCurrencyNumber(Number(form.interest || 0));
  const installmentPlanEstimate = useMemo(() => form.planEnabled
    ? calculateCustomerCreditPlanEstimate({
      principal: Number(form.principal || 0),
      interest: formInterest,
      frequency: form.frequency,
      firstInstallmentDate: form.firstInstallmentDate,
      calculationMode: form.planCalculationMode,
      installmentAmount: deferredLoanInstallmentAmount,
      finalDueDate: form.dueDate,
      manualInstallments: form.manualInstallments,
      excludedWeekdays: form.excludedWeekdays,
      excludedDates: (holidaysQuery.data || []).filter((holiday) => form.holidayIds.includes(holiday.id)).map((holiday) => String(holiday.date).slice(0, 10)),
    })
    : null, [form.planEnabled, form.principal, formInterest, form.frequency, form.firstInstallmentDate, form.planCalculationMode, deferredLoanInstallmentAmount, form.dueDate, form.manualInstallments, form.excludedWeekdays, form.holidayIds, holidaysQuery.data]);

  const printInstallmentPlan = async (input: {
    installments: CustomerCreditPlanInstallment[];
    principalAmount: number;
    interestAmount: number;
    currency: string;
    contractNumber: string;
    frequency?: LoanFrequency | null;
  }) => {
    const toastId = toast.loading('Preparando el reporte de abonos...');
    try {
      const report = await generateCustomerCreditInstallmentReport({
        tenantName: user?.sessionBranding?.name || themeConfig?.tenantName || user?.tenantName || 'Mi Empresa',
        tenantLogo: themeConfig?.logo || user?.sessionBranding?.logo,
        title: 'Plan de abonos del préstamo',
        customerName,
        contractNumber: input.contractNumber,
        currency: input.currency,
        frequencyLabel: input.frequency ? loanFrequencyLabels[input.frequency] || input.frequency : undefined,
        principalAmount: input.principalAmount,
        interestAmount: input.interestAmount,
        installments: input.installments,
      });
      if (!report) throw new Error('No se pudo generar el reporte.');
      toast.success('Reporte de abonos listo para imprimir o guardar como PDF.', { id: toastId });
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo preparar el reporte de abonos.', { id: toastId });
    }
  };
  const printDebtStatement = async (loan: CustomerLoan) => {
    const toastId = toast.loading('Preparando el estado actualizado de deuda…');
    try {
      const current = unwrap(await customerLoansService.getById(loan.id)) as CustomerLoan;
      const report = await generateCustomerDebtStatementReport({
        tenantName: user?.sessionBranding?.name || themeConfig?.tenantName || user?.tenantName || 'Mi Empresa',
        tenantLogo: themeConfig?.logo || user?.sessionBranding?.logo,
        customerName,
        contractNumber: current.invoice?.number || loan.invoice?.number || loan.id,
        currency: current.currency || loan.currency,
        total: Number(current.total || 0),
        amountPaid: Number(current.invoice?.amountPaid || 0),
        balance: Number(current.invoice?.balance || 0),
        overdueBalance: Number(current.overdueBalance || 0),
        installments: current.installments || [],
        paymentHistory: current.paymentHistory || [],
      });
      if (!report) throw new Error('No se pudo generar el estado de deuda.');
      toast.success('Estado de deuda listo para imprimir o guardar como PDF.', { id: toastId });
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo generar el estado de deuda.', { id: toastId });
    }
  };
  const resetLoanForm = () => setForm({
    principal: '', interest: '', interestMode: 'NONE', frequency: 'WEEKLY', dueDate: '', firstInstallmentDate: '', planCalculationMode: 'AMOUNT', planEnabled: false, installmentAmount: '', manualInstallments: [emptyManualInstallment()], excludedWeekdays: [], holidayIds: [],
    currency: baseCurrency as LoanCurrency, disbursementSource: 'CASH', cashRegisterSessionId: '', bankAccountId: '', notes: '',
  });

  const submitLoan = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customerId) { toast.error('Selecciona un cliente activo para continuar.'); return; }
    const currentInstallmentPlanEstimate = form.planEnabled
      ? calculateCustomerCreditPlanEstimate({
        principal: Number(form.principal || 0),
        interest: formInterest,
        frequency: form.frequency,
        firstInstallmentDate: form.firstInstallmentDate,
        calculationMode: form.planCalculationMode,
        installmentAmount: form.installmentAmount,
        finalDueDate: form.dueDate,
        manualInstallments: form.manualInstallments,
        excludedWeekdays: form.excludedWeekdays,
        excludedDates: (holidaysQuery.data || []).filter((holiday) => form.holidayIds.includes(holiday.id)).map((holiday) => String(holiday.date).slice(0, 10)),
      })
      : null;
    if (form.planEnabled && (!currentInstallmentPlanEstimate || !currentInstallmentPlanEstimate.isValid)) { toast.error(currentInstallmentPlanEstimate?.validationErrors[0] || 'Completa los datos del plan de abonos para calcular el vencimiento.'); return; }
    if (!form.planEnabled && !form.dueDate) { toast.error('Selecciona la fecha de vencimiento del préstamo.'); return; }
    if (form.disbursementSource === 'CASH' && !selectedCashSessionId) { toast.error('No hay una sesión abierta de Caja seleccionada.'); return; }
    if (form.disbursementSource === 'BANK' && !form.bankAccountId) { toast.error('Selecciona una cuenta bancaria.'); return; }
    setSaving(true);
    try {
      const key = globalThis.crypto?.randomUUID?.() || `loan-${customerId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      await customersService.createCustomerLoan(customerId, {
        principal: Number(form.principal), interest: Number(form.interest || 0), interestMode: form.interestMode,
        interestValue: Number(form.interest || 0), planEnabled: form.planEnabled,
        planCalculationMode: form.planCalculationMode,
        ...(form.planCalculationMode !== 'MANUAL' ? { installmentAmount: currentInstallmentPlanEstimate?.installmentAmount || Number(form.installmentAmount || 0), frequency: form.frequency } : {}),
        firstInstallmentDate: form.planEnabled ? currentInstallmentPlanEstimate?.firstInstallmentDate : undefined,
        excludedWeekdays: form.planEnabled && form.planCalculationMode !== 'MANUAL' ? form.excludedWeekdays : [],
        holidayIds: form.planEnabled && form.planCalculationMode !== 'MANUAL' ? form.holidayIds : [],
        manualInstallments: form.planEnabled && form.planCalculationMode === 'MANUAL'
          ? form.manualInstallments.map((item) => ({ dueDate: item.dueDate, totalAmount: Number(item.totalAmount), interestAmount: Number(item.interestAmount) }))
          : undefined,
        dueDate: form.planEnabled ? currentInstallmentPlanEstimate?.finalDueDate : form.dueDate, currency: form.currency,
        disbursementSource: form.disbursementSource,
        ...(form.disbursementSource === 'CASH' ? { cashRegisterSessionId: selectedCashSessionId } : { bankAccountId: form.bankAccountId }),
        notes: form.notes,
      }, key);
      toast.success('Préstamo guardado como borrador. Apruébalo y luego registra el desembolso.');
      setCreateOpen(false);
      resetLoanForm();
      await loadLoans();
      onUpdated?.();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo crear el préstamo.');
    } finally { setSaving(false); }
  };

  const saveCustomerMoraType = async () => {
    setSaving(true);
    try {
      const nextId = moraTypeSelection || '';
      await customersService.update(customerId, { moraTypeId: nextId || null });
      setAssignedMoraTypeId(nextId);
      onMoraTypeUpdated?.(nextId ? moraTypes.find((item) => item.id === nextId) || moraType || null : null);
      toast.success(nextId ? 'Clasificación de mora actualizada para el cliente.' : 'Clasificación de mora retirada del cliente.');
      onUpdated?.();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo actualizar la clasificación de mora.');
    } finally { setSaving(false); }
  };

  const openMoraForm = (item?: MoraType) => {
    setEditingMora(item || null);
    setMoraName(item?.name || '');
    setMoraDescription(item?.description || '');
    setMoraFormOpen(true);
  };

  const saveMoraType = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      if (editingMora) await customersService.updateLoanMoraType(editingMora.id, { name: moraName, description: moraDescription });
      else await customersService.createLoanMoraType({ name: moraName, description: moraDescription });
      toast.success(editingMora ? 'Tipo de mora actualizado.' : 'Tipo de mora creado.');
      setMoraFormOpen(false);
      await loadLoans();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo guardar el tipo de mora.');
    } finally { setSaving(false); }
  };

  const toggleMoraType = async (item: MoraType) => {
    try {
      await customersService.updateLoanMoraType(item.id, { isActive: !item.isActive });
      await loadLoans();
      toast.success(item.isActive ? 'Tipo de mora desactivado; su historial se conserva.' : 'Tipo de mora activado.');
    } catch (error: any) { toast.error(error?.response?.data?.message || error?.message || 'No se pudo cambiar el estado.'); }
  };

  const loanCreateForm = (
    <form id="customer-loan-form" onSubmit={submitLoan} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-principal" className="text-xs">Principal a prestar *</Label><Input id="loan-principal" type="number" min="0.01" step="0.01" required value={form.principal} onChange={(event) => setForm({ ...form, principal: event.target.value })} className="h-8 max-w-72 text-xs" currencyPrecision /></div>
      <div className="min-w-0 space-y-1.5"><Label className="text-xs">Interés opcional</Label><Select value={form.interestMode} onValueChange={(value) => setForm({ ...form, interestMode: value as typeof form.interestMode, interest: value === 'NONE' ? '' : form.interest })}><SelectTrigger className="h-8 max-w-72 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="NONE">Sin interés</SelectItem><SelectItem value="FIXED_AMOUNT">Monto fijo</SelectItem><SelectItem value="PERCENTAGE">Porcentaje único</SelectItem></SelectContent></Select></div>
      {form.interestMode !== 'NONE' && <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-interest" className="text-xs">{form.interestMode === 'PERCENTAGE' ? 'Porcentaje sobre el principal (%)' : 'Interés fijo'}</Label><Input id="loan-interest" type="number" min="0" max={form.interestMode === 'PERCENTAGE' ? 100 : undefined} step="0.01" required value={form.interest} onChange={(event) => setForm({ ...form, interest: event.target.value })} className="h-8 max-w-56 text-xs" currencyPrecision /></div>}
      <div className="min-w-0 space-y-3 rounded-xl border border-border/50 bg-muted/10 p-3 sm:col-span-2 sm:p-4">
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(210px,260px)] sm:items-center">
          <div className="flex min-w-0 items-start gap-2">
            <input id="loan-plan-enabled" type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={form.planEnabled} onChange={(event) => setForm({ ...form, planEnabled: event.target.checked })} />
            <div className="min-w-0">
              <Label htmlFor="loan-plan-enabled" className="cursor-pointer text-xs font-semibold">Definir un plan de abonos</Label>
              <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{form.planCalculationMode === 'MANUAL' ? 'Define las fechas, montos e intereses de cada abono.' : 'Calcula las cuotas automáticamente según el monto o la fecha final.'}</p>
            </div>
          </div>
          {form.planEnabled && <div className="min-w-0 space-y-1.5 sm:max-w-sm">
            <Label className="text-xs font-semibold">Método de cálculo *</Label>
            <Select value={form.planCalculationMode} onValueChange={(value) => setForm((current) => {
              const mode = value as typeof current.planCalculationMode;
              if (mode !== 'DEADLINE') return { ...current, planCalculationMode: mode };
              const firstDate = current.firstInstallmentDate || new Date().toISOString().split('T')[0];
              const requestedDate = installmentPlanEstimate?.finalDueDate || current.dueDate || firstDate;
              return { ...current, planCalculationMode: mode, dueDate: requestedDate >= firstDate ? requestedDate : firstDate };
            })}>
              <SelectTrigger className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="AMOUNT">Monto por abono</SelectItem><SelectItem value="DEADLINE">Fecha de vencimiento</SelectItem><SelectItem value="MANUAL">Manual</SelectItem></SelectContent>
            </Select>
          </div>}
        </div>
        {form.planEnabled && <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {form.planCalculationMode !== 'MANUAL' && <div className="min-w-0 space-y-1.5"><Label className="text-xs">Frecuencia de pago *</Label><Select value={form.frequency} onValueChange={(value) => setForm({ ...form, frequency: value as LoanFrequency })}><SelectTrigger className="h-8 max-w-56 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="DAILY">Diaria</SelectItem><SelectItem value="WEEKLY">Semanal</SelectItem><SelectItem value="BIWEEKLY">Quincenal</SelectItem><SelectItem value="MONTHLY">Mensual</SelectItem></SelectContent></Select></div>}
          {form.planCalculationMode !== 'MANUAL' && <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-first-installment" className="text-xs">Fecha del primer abono *</Label><DateField id="loan-first-installment" ariaLabel="Fecha del primer abono" ariaRequired minDate={new Date().toISOString().split('T')[0]} value={form.firstInstallmentDate} onChange={(firstDate) => setForm((current) => ({ ...current, firstInstallmentDate: firstDate, ...(current.planCalculationMode === 'DEADLINE' && firstDate && current.dueDate < firstDate ? { dueDate: firstDate } : {}) }))} className="h-8 max-w-56 text-xs" /></div>}
          {form.planCalculationMode === 'AMOUNT'
            ? <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-installment-amount" className="text-xs">Monto por abono *</Label><Input id="loan-installment-amount" type="number" min="0.01" step="0.01" required value={form.installmentAmount} onChange={(event) => setForm({ ...form, installmentAmount: event.target.value })} className="h-8 max-w-64 text-xs" currencyPrecision /></div>
            : form.planCalculationMode === 'DEADLINE' ? <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-final-due-date" className="text-xs">Fecha final de vencimiento *</Label><DateField id="loan-final-due-date" ariaLabel="Fecha final de vencimiento" ariaRequired minDate={form.firstInstallmentDate || new Date().toISOString().split('T')[0]} value={form.dueDate} onChange={(date) => setForm((current) => ({ ...current, dueDate: date }))} className="h-8 max-w-56 text-xs" /><p className="text-[10px] text-muted-foreground">El plan calcula cuántos abonos caben hasta esta fecha.</p></div> : null}
        </div>}
        {form.planEnabled && form.planCalculationMode !== 'MANUAL' && <CustomerCreditCalendarSelector
          excludedWeekdays={form.excludedWeekdays}
          holidayIds={form.holidayIds}
          onChange={(value) => setForm((current) => ({ ...current, excludedWeekdays: value.excludedWeekdays, holidayIds: value.holidayIds }))}
        />}
        {form.planEnabled && form.planCalculationMode === 'AMOUNT' && form.installmentAmount !== deferredLoanInstallmentAmount && <p className="text-[10px] text-muted-foreground" role="status" aria-live="polite">Actualizando el calendario con el monto nuevo…</p>}
        {form.planEnabled && installmentPlanEstimate && <div className="min-w-0"><CustomerCreditInstallmentSchedule
          installments={installmentPlanEstimate.schedule}
          currency={form.currency}
          formatAmount={(amount) => money(amount, form.currency)}
          principalAmount={installmentPlanEstimate.principalAmount}
          interestAmount={installmentPlanEstimate.interestAmount}
          totalAmount={installmentPlanEstimate.totalAmount}
          installmentAmount={installmentPlanEstimate.installmentAmount}
          finalDueDate={installmentPlanEstimate.finalDueDate}
          frequencyLabel={form.planCalculationMode === 'MANUAL' ? undefined : loanFrequencyLabels[form.frequency]}
          manualInstallments={form.planCalculationMode === 'MANUAL' ? form.manualInstallments : undefined}
          manualValidation={form.planCalculationMode === 'MANUAL' ? installmentPlanEstimate : undefined}
          onManualInstallmentChange={form.planCalculationMode === 'MANUAL' ? (index, field, value) => setForm((previous) => ({ ...previous, manualInstallments: previous.manualInstallments.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item) })) : undefined}
          onAddManualInstallment={form.planCalculationMode === 'MANUAL' ? () => setForm((previous) => ({ ...previous, manualInstallments: [...previous.manualInstallments, emptyManualInstallment()] })) : undefined}
          onRemoveManualInstallment={form.planCalculationMode === 'MANUAL' ? (index) => setForm((previous) => ({ ...previous, manualInstallments: previous.manualInstallments.filter((_, itemIndex) => itemIndex !== index) })) : undefined}
          onPrint={() => void printInstallmentPlan({ installments: installmentPlanEstimate.schedule, principalAmount: installmentPlanEstimate.principalAmount, interestAmount: installmentPlanEstimate.interestAmount, currency: form.currency, contractNumber: `Préstamo · ${customerName}`, frequency: form.planCalculationMode === 'MANUAL' ? null : form.frequency })}
          printDisabled={form.planCalculationMode === 'AMOUNT' && form.installmentAmount !== deferredLoanInstallmentAmount}
        /></div>}
        {!form.planEnabled && <div className="min-w-0 space-y-1.5"><Label htmlFor="loan-due-date" className="text-xs">Fecha de vencimiento *</Label><DateField id="loan-due-date" ariaLabel="Fecha de vencimiento del préstamo" ariaRequired value={form.dueDate} onChange={(date) => setForm({ ...form, dueDate: date })} className="h-8 max-w-56 text-xs" /></div>}
      </div>
       <div className="min-w-0 space-y-1.5"><Label className="text-xs">Moneda *</Label><Select value={form.currency} onValueChange={(value) => setForm({ ...form, currency: value as LoanCurrency, bankAccountId: '' })}><SelectTrigger className="h-8 max-w-48 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="NIO">Córdoba (NIO)</SelectItem><SelectItem value="USD">Dólar (USD)</SelectItem></SelectContent></Select></div>
       <div className="min-w-0 space-y-1.5 sm:col-span-2"><Label className="text-xs">Desembolso desde *</Label><Select value={form.disbursementSource} onValueChange={(value) => setForm({ ...form, disbursementSource: value as 'CASH' | 'BANK', cashRegisterSessionId: '', bankAccountId: '' })}><SelectTrigger className="h-8 max-w-56 text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="CASH">Caja</SelectItem><SelectItem value="BANK">Banco</SelectItem></SelectContent></Select></div>
       {form.disbursementSource === 'CASH' ? <div className="min-w-0 space-y-1.5 sm:col-span-2"><Label className="text-xs">Sesión abierta de Caja *</Label><Select value={selectedCashSessionId} onValueChange={(value) => setForm({ ...form, cashRegisterSessionId: value })} disabled={cashLoading || cashSessions.length === 0}><SelectTrigger className="h-8 max-w-lg text-xs"><SelectValue placeholder={cashLoading ? 'Buscando sesiones abiertas…' : 'Seleccionar sesión'} /></SelectTrigger><SelectContent>{cashSessions.map((item) => <SelectItem key={item.id} value={item.id}>{item.registerName}{item.sessionName ? ` · ${item.sessionName}` : ''}</SelectItem>)}</SelectContent></Select>{!cashLoading && cashSessions.length === 0 && <p className="text-[11px] text-destructive">No hay cajas con sesión abierta disponible.</p>}</div> : <BankAccountSelect className="min-w-0 max-w-lg sm:col-span-2" currency={form.currency} endpoint="/bank-accounts/payment-options" value={form.bankAccountId} onChange={(value) => setForm({ ...form, bankAccountId: value })} label="Cuenta bancaria de salida" showCommissionPercent={false} />}
      <div className="min-w-0 space-y-1.5 sm:col-span-2"><Label htmlFor="loan-notes" className="text-xs">Notas (opcional)</Label><Input id="loan-notes" maxLength={500} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Referencia o acuerdo de pago" className="h-8 text-xs" /></div>
      <p className="text-[11px] leading-relaxed text-muted-foreground sm:col-span-2">El principal más el interés debe caber en el límite de crédito disponible. La clasificación de mora se administra manualmente en la ficha del cliente.</p>
    </form>
  );
  const loanCreatePageForm = (
    <form id="customer-loan-page-form" onSubmit={submitLoan} className="min-w-0 space-y-4">
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,0.75fr)]">
        <Card className="h-fit min-w-0 rounded-2xl border-border/50" data-tour="sales-form-data">
          <section className="border-b border-border/50 p-4 sm:p-5">
            <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Cliente y condiciones</p>
            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(180px,0.75fr)]">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-customer-selector" className="text-xs">Cliente *</Label>
                <Combobox
                  id="loan-customer-selector"
                  ariaLabel="Cliente del préstamo"
                  required
                  options={customerOptions}
                  value={customerId}
                  onChange={(value) => onCustomerChange?.(value)}
                  onSearchChange={onCustomerSearchChange}
                  placeholder={customerSearchPending ? 'Cargando clientes…' : 'Seleccionar cliente'}
                  searchPlaceholder="Buscar por código, nombre o apellido…"
                  className="h-8 text-xs"
                />
                {customerSearchError && <p role="alert" className="text-[10px] text-destructive">No se pudieron cargar los clientes.</p>}
                {customerSearchEmpty && <p className="text-[10px] text-muted-foreground">No hay clientes activos que coincidan con la búsqueda.</p>}
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-currency-page" className="text-xs">Moneda *</Label>
                <Select value={form.currency} onValueChange={(value) => setForm({ ...form, currency: value as LoanCurrency, bankAccountId: '' })}>
                  <SelectTrigger id="loan-currency-page" className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="NIO">Córdoba (NIO)</SelectItem><SelectItem value="USD">Dólar (USD)</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-principal-page" className="text-xs">Monto a prestar *</Label>
                <Input id="loan-principal-page" type="number" min="0.01" step="0.01" required value={form.principal} onChange={(event) => setForm({ ...form, principal: event.target.value })} className="h-8 w-full text-xs" currencyPrecision />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-interest-mode-page" className="text-xs">Interés *</Label>
                <Select value={form.interestMode} onValueChange={(value) => setForm({ ...form, interestMode: value as typeof form.interestMode, interest: value === 'NONE' ? '' : form.interest })}>
                  <SelectTrigger id="loan-interest-mode-page" className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="NONE">Sin interés</SelectItem><SelectItem value="FIXED_AMOUNT">Monto fijo</SelectItem><SelectItem value="PERCENTAGE">Porcentaje único</SelectItem></SelectContent>
                </Select>
              </div>
              <div className={`min-w-0 space-y-1.5 ${form.interestMode === 'NONE' ? 'sm:col-span-2' : ''}`}>
                <Label htmlFor="loan-notes-page" className="text-xs">Notas (opcional)</Label>
                <Input id="loan-notes-page" maxLength={500} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Referencia o acuerdo de pago" className="h-8 text-xs" />
              </div>
              {form.interestMode !== 'NONE' && <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-interest-page" className="text-xs">{form.interestMode === 'PERCENTAGE' ? 'Porcentaje (%)' : 'Monto de interés'}</Label>
                <Input id="loan-interest-page" type="number" min="0" max={form.interestMode === 'PERCENTAGE' ? 100 : undefined} step="0.01" required value={form.interest} onChange={(event) => setForm({ ...form, interest: event.target.value })} className="h-8 w-full text-xs" currencyPrecision />
              </div>}
            </div>
          </section>

          <section className="border-b border-border/50 p-4 sm:p-5">
            <p className="mb-3 text-xs font-black uppercase tracking-widest text-muted-foreground">Origen del desembolso</p>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-disbursement-source-page" className="text-xs">Desembolsar desde *</Label>
                <Select value={form.disbursementSource} onValueChange={(value) => setForm({ ...form, disbursementSource: value as 'CASH' | 'BANK', cashRegisterSessionId: '', bankAccountId: '' })}>
                  <SelectTrigger id="loan-disbursement-source-page" className="h-8 max-w-56 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="CASH">Caja</SelectItem><SelectItem value="BANK">Banco</SelectItem></SelectContent>
                </Select>
              </div>
              {form.disbursementSource === 'CASH' ? <div className="min-w-0 space-y-1.5">
                <Label htmlFor="loan-cash-session-page" className="text-xs">Sesión de Caja *</Label>
                <Select value={selectedCashSessionId} onValueChange={(value) => setForm({ ...form, cashRegisterSessionId: value })} disabled={cashLoading || cashSessions.length === 0}>
                  <SelectTrigger id="loan-cash-session-page" className="h-8 max-w-lg text-xs"><SelectValue placeholder={cashLoading ? 'Buscando sesiones abiertas…' : 'Seleccionar sesión'} /></SelectTrigger>
                  <SelectContent>{cashSessions.map((item) => <SelectItem key={item.id} value={item.id}>{item.registerName}{item.sessionName ? ` · ${item.sessionName}` : ''}</SelectItem>)}</SelectContent>
                </Select>
                {!cashLoading && cashSessions.length === 0 && <p className="text-[11px] text-destructive">No hay cajas con sesión abierta disponible.</p>}
              </div> : <BankAccountSelect className="min-w-0 max-w-lg sm:col-span-2" currency={form.currency} endpoint="/bank-accounts/payment-options" value={form.bankAccountId} onChange={(value) => setForm({ ...form, bankAccountId: value })} label="Cuenta bancaria de salida" showCommissionPercent={false} />}
            </div>
          </section>

          <section className="space-y-4 p-4 sm:p-5">
            <label htmlFor="loan-plan-enabled-page" className="flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border border-border/50 bg-muted/10 p-3">
              <input id="loan-plan-enabled-page" type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={form.planEnabled} onChange={(event) => setForm({ ...form, planEnabled: event.target.checked })} />
              <span className="min-w-0"><span className="block text-xs font-semibold text-foreground">Definir un plan de abonos</span><span className="mt-1 block text-[10px] leading-relaxed text-muted-foreground">{form.planEnabled ? 'El plan aparecerá en una sección de ancho completo debajo.' : 'Opcional. Puedes configurar cuotas automáticas o definirlas manualmente.'}</span></span>
            </label>
            {!form.planEnabled && <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-due-date-page" className="text-xs">Fecha de vencimiento *</Label>
              <DateField id="loan-due-date-page" ariaLabel="Fecha de vencimiento del préstamo" ariaRequired value={form.dueDate} onChange={(date) => setForm({ ...form, dueDate: date })} className="h-8 max-w-56 text-xs" />
            </div>}
            <p className="text-[11px] leading-relaxed text-muted-foreground">El principal más el interés debe caber en el límite de crédito disponible. La clasificación de mora se administra manualmente en la ficha del cliente.</p>
          </section>
        </Card>

        <Card className="h-fit min-w-0 self-start rounded-2xl border-border/50 p-4 sm:p-5">
          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Resumen financiero</p>
          <div className="mt-4 space-y-3">
            <div className="flex min-w-0 items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Principal</span><span className="shrink-0 font-semibold tabular-nums">{money(Number(form.principal || 0), form.currency)}</span></div>
            <div className="flex min-w-0 items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Interés</span><span className="shrink-0 font-semibold tabular-nums">{money(formInterest, form.currency)}</span></div>
            <div className="flex min-w-0 items-center justify-between gap-3 border-t border-border/50 pt-3 text-base"><span className="font-bold">Total del contrato</span><span className="shrink-0 font-black tabular-nums text-primary">{money(roundCurrencyNumber(Number(form.principal || 0) + formInterest), form.currency)}</span></div>
            <div className="rounded-xl border border-border/50 bg-muted/20 p-3 text-xs"><p className="font-semibold text-foreground">{form.planEnabled ? 'Plan de abonos' : 'Pago único'}</p><p className="mt-1 text-muted-foreground">{form.planEnabled ? (form.planCalculationMode === 'MANUAL' ? `${form.manualInstallments.length} abono(s) definidos manualmente` : `${loanFrequencyLabels[form.frequency]} · ${installmentPlanEstimate?.schedule.length || 0} abonos`) : 'Una fecha de vencimiento'}</p></div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">El origen de desembolso queda preparado. El límite se valida al aprobar y el dinero sale de {form.disbursementSource === 'CASH' ? 'Caja' : 'Banco'} al activar el préstamo.</p>
          </div>
        </Card>
      </div>

      {form.planEnabled && <Card className="min-w-0 rounded-2xl border-border/50 p-4 sm:p-5">
        <div className="mb-4 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Plan de abonos</p><p className="mt-1 text-[11px] text-muted-foreground">{form.planCalculationMode === 'MANUAL' ? 'Define las fechas, los montos y el interés de cada abono.' : 'Calcula las cuotas por monto o fecha de vencimiento.'}</p></div>
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="loan-plan-calculation-mode-page" className="text-xs">Método de cálculo *</Label>
            <Select value={form.planCalculationMode} onValueChange={(value) => setForm((current) => {
              const mode = value as typeof current.planCalculationMode;
              if (mode !== 'DEADLINE') return { ...current, planCalculationMode: mode };
              const firstDate = current.firstInstallmentDate || new Date().toISOString().split('T')[0];
              const requestedDate = installmentPlanEstimate?.finalDueDate || current.dueDate || firstDate;
              return { ...current, planCalculationMode: mode, dueDate: requestedDate >= firstDate ? requestedDate : firstDate };
            })}>
              <SelectTrigger id="loan-plan-calculation-mode-page" className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="AMOUNT">Monto por abono</SelectItem><SelectItem value="DEADLINE">Fecha de vencimiento</SelectItem><SelectItem value="MANUAL">Manual</SelectItem></SelectContent>
            </Select>
          </div>
          {form.planCalculationMode !== 'MANUAL' && <>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-frequency-page" className="text-xs">Frecuencia de pago *</Label>
              <Select value={form.frequency} onValueChange={(value) => setForm({ ...form, frequency: value as LoanFrequency })}>
                <SelectTrigger id="loan-frequency-page" className="h-8 max-w-56 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="DAILY">Diaria</SelectItem><SelectItem value="WEEKLY">Semanal</SelectItem><SelectItem value="BIWEEKLY">Quincenal</SelectItem><SelectItem value="MONTHLY">Mensual</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-first-installment-page" className="text-xs">Fecha del primer abono *</Label>
              <DateField id="loan-first-installment-page" ariaLabel="Fecha del primer abono" ariaRequired minDate={new Date().toISOString().split('T')[0]} value={form.firstInstallmentDate} onChange={(firstDate) => setForm((current) => ({ ...current, firstInstallmentDate: firstDate, ...(current.planCalculationMode === 'DEADLINE' && firstDate && current.dueDate < firstDate ? { dueDate: firstDate } : {}) }))} className="h-8 max-w-56 text-xs" />
            </div>
            {form.planCalculationMode === 'AMOUNT' ? <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-installment-amount-page" className="text-xs">Monto por abono *</Label>
              <Input id="loan-installment-amount-page" type="number" min="0.01" step="0.01" required value={form.installmentAmount} onChange={(event) => setForm({ ...form, installmentAmount: event.target.value })} className="h-8 max-w-64 text-xs" currencyPrecision />
            </div> : <div className="min-w-0 space-y-1.5">
              <Label htmlFor="loan-final-due-date-page" className="text-xs">Fecha final de vencimiento *</Label>
              <DateField id="loan-final-due-date-page" ariaLabel="Fecha final de vencimiento" ariaRequired minDate={form.firstInstallmentDate || new Date().toISOString().split('T')[0]} value={form.dueDate} onChange={(date) => setForm((current) => ({ ...current, dueDate: date }))} className="h-8 max-w-56 text-xs" />
            </div>}
          </>}
        </div>
        {form.planCalculationMode !== 'MANUAL' && <div className="mt-4"><CustomerCreditCalendarSelector excludedWeekdays={form.excludedWeekdays} holidayIds={form.holidayIds} onChange={(value) => setForm((current) => ({ ...current, excludedWeekdays: value.excludedWeekdays, holidayIds: value.holidayIds }))} /></div>}
        {form.planCalculationMode === 'AMOUNT' && form.installmentAmount !== deferredLoanInstallmentAmount && <p className="mt-3 text-[10px] text-muted-foreground" role="status" aria-live="polite">Actualizando el calendario con el monto nuevo…</p>}
        {form.planCalculationMode === 'MANUAL' ? <div className="mt-4 min-w-0">
          <CustomerCreditInstallmentSchedule
            installments={installmentPlanEstimate?.schedule ?? emptyInstallmentSchedule}
            currency={form.currency}
            formatAmount={(amount) => money(amount, form.currency)}
            principalAmount={installmentPlanEstimate?.principalAmount ?? Number(form.principal || 0)}
            interestAmount={installmentPlanEstimate?.interestAmount ?? formInterest}
            totalAmount={installmentPlanEstimate?.totalAmount ?? roundCurrencyNumber(Number(form.principal || 0) + formInterest)}
            manualInstallments={form.manualInstallments}
            manualValidation={installmentPlanEstimate || undefined}
            onManualInstallmentChange={(index, field, value) => setForm((previous) => ({ ...previous, manualInstallments: previous.manualInstallments.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item) }))}
            onAddManualInstallment={() => setForm((previous) => ({ ...previous, manualInstallments: [...previous.manualInstallments, emptyManualInstallment()] }))}
            onRemoveManualInstallment={(index) => setForm((previous) => ({ ...previous, manualInstallments: previous.manualInstallments.filter((_, itemIndex) => itemIndex !== index) }))}
            onPrint={() => { if (installmentPlanEstimate) void printInstallmentPlan({ installments: installmentPlanEstimate.schedule, principalAmount: installmentPlanEstimate.principalAmount, interestAmount: installmentPlanEstimate.interestAmount, currency: form.currency, contractNumber: `Préstamo · ${customerName}`, frequency: null }); }}
            printDisabled={!installmentPlanEstimate?.isValid}
          />
        </div> : installmentPlanEstimate?.schedule.length ? <div className="mt-4 min-w-0">
          <CustomerCreditInstallmentSchedule
            installments={installmentPlanEstimate.schedule}
            currency={form.currency}
            formatAmount={(amount) => money(amount, form.currency)}
            principalAmount={installmentPlanEstimate.principalAmount}
            interestAmount={installmentPlanEstimate.interestAmount}
            totalAmount={installmentPlanEstimate.totalAmount}
            installmentAmount={installmentPlanEstimate.installmentAmount}
            finalDueDate={installmentPlanEstimate.finalDueDate}
            frequencyLabel={loanFrequencyLabels[form.frequency]}
            onPrint={() => void printInstallmentPlan({ installments: installmentPlanEstimate.schedule, principalAmount: installmentPlanEstimate.principalAmount, interestAmount: installmentPlanEstimate.interestAmount, currency: form.currency, contractNumber: `Préstamo · ${customerName}`, frequency: form.frequency })}
            printDisabled={form.planCalculationMode === 'AMOUNT' && form.installmentAmount !== deferredLoanInstallmentAmount}
          />
        </div> : <p className="mt-4 rounded-xl border border-dashed border-border/60 p-4 text-xs text-muted-foreground">Completa la frecuencia, las fechas y el monto para generar el calendario.</p>}
      </Card>}
    </form>
  );
  const loanSubmitDisabled = !customerId || saving || (form.disbursementSource === 'CASH' && cashLoading) || (!form.planEnabled && !form.dueDate) || (form.planEnabled && (!installmentPlanEstimate || !installmentPlanEstimate.isValid || (form.planCalculationMode === 'AMOUNT' && form.installmentAmount !== deferredLoanInstallmentAmount)));

  return (
    <section className={fullPageCreate ? 'sales-document-editor min-w-0 max-w-full space-y-6 overflow-x-hidden animate-in slide-in-from-right duration-300' : dialogOnly ? 'hidden' : 'min-w-0 space-y-4'} aria-label={fullPageCreate ? 'Nuevo préstamo' : 'Préstamos del cliente'}>
      {fullPageCreate ? <>
        <header className="sales-document-header flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
            <Button type="button" variant="ghost" size="icon" aria-label="Volver a préstamos" onClick={() => { setCreateOpen(false); onCreateCancel?.(); }} className="shrink-0 rounded-full"><ChevronLeft className="size-5" /></Button>
            <div className="min-w-0"><h1 className="nh-module-title">Nuevo Préstamo</h1><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Guarda el borrador; la aprobación y el desembolso son pasos separados</p></div>
          </div>
          <div className="sales-document-actions flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" className="w-full rounded-xl px-6 sm:w-auto" onClick={() => { setCreateOpen(false); onCreateCancel?.(); }}>Cancelar</Button>
            <Button type="submit" form="customer-loan-page-form" disabled={loanSubmitDisabled} className="w-full rounded-xl px-6 sm:w-auto">{saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Save className="mr-2 size-4" />} Guardar</Button>
          </div>
        </header>
        {loanCreatePageForm}
      </> : <>
      {!detailMode && <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm sm:p-5">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-foreground"><Banknote className="size-4 text-primary" /> Préstamos de {customerName}</h3>
            <p className="mt-1 text-[11px] text-muted-foreground">Cada préstamo conserva su factura, desembolso y saldo por separado.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {moraActions.canOpenCatalog && <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl text-xs" onClick={() => setMoraOpen(true)}><Settings2 className="size-3.5" /> Tipos de mora</Button>}
            {enabled && canCreateLoan && <Button type="button" size="sm" className="h-9 gap-1.5 rounded-xl text-xs" onClick={() => {
              if (onRequestCreatePage) onRequestCreatePage();
              else { resetLoanForm(); setCreateOpen(true); }
            }}><Plus className="size-3.5" /> Nuevo préstamo</Button>}
          </div>
        </div>
        {!enabled && <p className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">Los préstamos y sus recordatorios están ocultos mientras esta función esté desactivada. Los datos históricos se conservan.</p>}
      </Card>}

      {detailMode && <Card className="rounded-2xl border-border/60 bg-card p-3 shadow-sm sm:p-4">
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="min-w-0 rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Préstamos vigentes</p><p className="nh-indicator-value mt-1 text-xl text-foreground">{pageSummary?.activeCount ?? loans.filter((item) => Number(item.invoice?.balance || 0) > 0.01).length}</p></div>
          <div className="min-w-0 rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Préstamos totales</p><p className="nh-indicator-value mt-1 text-xl text-foreground">{totalLoanCount}</p></div>
          <div className="min-w-0 rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Saldo pendiente en préstamos</p><div className="mt-1 space-y-0.5">{Object.entries(outstandingByCurrency).length ? Object.entries(outstandingByCurrency).map(([currency, amount]) => <p key={currency} className="break-words text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">{money(amount, currency)}</p>) : <p className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">{money(0, baseCurrency)}</p>}</div></div>
        </div>
      </Card>}

      <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm sm:p-5">
        <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            {detailMode && <h3 className="text-xs font-black uppercase tracking-widest text-foreground">Tipo y configuración de mora</h3>}
            {detailMode && canEditMora && <Label htmlFor="customer-mora-type">Clasificación asignada al cliente</Label>}
            {!detailMode && (canEditMora ? <Label htmlFor="customer-mora-type">Clasificación de mora del cliente</Label> : <p className="text-xs font-medium text-muted-foreground">Clasificación de mora del cliente</p>)}
            {canEditMora ? (
              <Select value={moraTypeSelection || '__none__'} onValueChange={(value) => setMoraTypeSelection(value === '__none__' ? '' : value)}>
                <SelectTrigger id="customer-mora-type" className="max-w-full"><SelectValue placeholder="Sin clasificación asignada" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Sin clasificación asignada</SelectItem>
                  {moraType && !moraTypes.some((item) => item.id === moraType.id) && <SelectItem value={moraType.id} disabled={!moraType.isActive}>{moraType.name}{!moraType.isActive ? ' · Inactivo' : ''}</SelectItem>}
                  {moraTypes.map((item) => <SelectItem key={item.id} value={item.id} disabled={!item.isActive && item.id !== assignedMoraTypeId}>{item.name}{!item.isActive ? ' · Inactivo' : ''}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : (
              <div className="flex min-h-10 items-center gap-2 rounded-xl border border-border/50 bg-muted/20 px-3">
                <Badge variant="outline">{moraType?.name || moraTypes.find((item) => item.id === assignedMoraTypeId)?.name || 'Sin clasificación asignada'}</Badge>
                {moraType && !moraType.isActive && <Badge variant="outline" className="text-[9px]">Inactivo</Badge>}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-muted-foreground">Se asigna o cambia manualmente cuando el cliente deja de estar al día. No avanza automáticamente por días ni por vencimientos.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {detailMode && moraActions.canOpenCatalog && <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl text-xs" onClick={() => setMoraOpen(true)}><Settings2 className="size-3.5" /> Configurar moras</Button>}
            {canEditMora && <Button type="button" variant="outline" className="shrink-0 gap-2 rounded-xl" disabled={saving || moraTypeSelection === assignedMoraTypeId} onClick={() => void saveCustomerMoraType()}>{saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}Guardar clasificación</Button>}
          </div>
        </div>
      </Card>

      {!detailMode && <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm sm:p-5">
        <div className="mt-0 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Préstamos vigentes</p><p className="mt-1 text-lg font-black tabular-nums text-foreground">{pageSummary?.activeCount ?? loans.filter((item) => Number(item.invoice?.balance || 0) > 0.01).length}</p></div>
          <div className="rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Saldo pendiente por moneda</p><div className="mt-1 space-y-1">{Object.entries(outstandingByCurrency).length ? Object.entries(outstandingByCurrency).map(([currency, amount]) => <p key={currency} className="break-words text-lg font-black tabular-nums text-rose-600 dark:text-rose-400">{money(amount, currency)}</p>) : <p className="text-lg font-black tabular-nums text-rose-600 dark:text-rose-400">{money(0, baseCurrency)}</p>}</div></div>
        </div>
      </Card>}

      {detailMode && <div className="min-w-0 pt-1"><h3 className="nh-section-title">Historial de préstamos</h3><p className="mt-1 text-xs text-muted-foreground">Selecciona un préstamo para consultar su calendario, saldo y abonos.</p></div>}
      {loading ? <div className="flex items-center justify-center gap-2 rounded-2xl border border-border/50 p-8 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando préstamos…</div> : loans.length === 0 ? (
        <Card className="rounded-2xl border-dashed border-border/60 bg-muted/10 p-8 text-center"><Banknote className="mx-auto size-8 text-muted-foreground/40" /><p className="mt-2 text-sm font-bold text-foreground">Sin préstamos registrados</p><p className="mt-1 text-xs text-muted-foreground">Los préstamos nuevos aparecerán aquí con su factura y fecha de vencimiento.</p></Card>
      ) : (
        <div className="min-w-0 space-y-2">
          {loans.map((loan) => {
            const balance = Math.max(0, Number(loan.invoice?.balance || 0));
            const status = String(loan.invoice?.status || '').toUpperCase();
            return (
              <details key={loan.id} id={`customer-loan-${loan.id}`} open={focusLoanId === loan.id} className={cn('group min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm', focusLoanId === loan.id && 'ring-2 ring-primary/40')}>
                <summary className="flex min-w-0 cursor-pointer list-none flex-col items-stretch gap-2 px-3 py-3 outline-none transition-colors hover:bg-muted/20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1">
                    <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-foreground"><FileText className="size-4 shrink-0 text-primary" /><span className="min-w-0 break-all">Factura {loan.invoice?.number || '—'}</span></p>
                    <p className="mt-1 break-words text-[10px] text-muted-foreground">Desembolsado {localDate(loan.invoice?.date)} · Principal {money(loan.principal, loan.currency)}</p>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-start sm:gap-3">
                    <Badge variant="outline" className={balance > 0.01 ? 'shrink-0 border-amber-500/30 bg-amber-500/10 text-[9px] text-amber-700 dark:text-amber-300' : 'shrink-0 border-emerald-500/30 bg-emerald-500/10 text-[9px] text-emerald-700 dark:text-emerald-300'}>{balance > 0.01 ? (status === 'OVERDUE' ? 'Vencido' : 'Pendiente') : 'Liquidado'}</Badge>
                    <div className="text-right sm:min-w-28"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Saldo pendiente</p><p className="text-xs font-black tabular-nums text-rose-600 dark:text-rose-400">{money(balance, loan.currency)}</p></div>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                  </div>
                </summary>
                <div className="min-w-0 border-t border-border/50 p-3 sm:p-4">
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Principal</p><p className="mt-1 break-words font-bold tabular-nums">{money(loan.principal, loan.currency)}</p></div>
                  <div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Interés fijo</p><p className="mt-1 break-words font-bold tabular-nums">{money(loan.interest, loan.currency)}</p></div>
                  <div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground"><Clock3 className="size-3" /> Calendario</p><p className="mt-1 font-bold">{loan.planEnabled ? (loan.planCalculationMode === 'MANUAL' ? 'Manual' : loan.frequency ? loanFrequencyLabels[loan.frequency] : '—') : 'Vencimiento único'}</p></div>
                  {loan.planEnabled ? <><div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground"><CalendarDays className="size-3" /> Primer abono</p><p className="mt-1 font-bold">{localDate(loan.firstInstallmentDate || loan.installments?.[0]?.dueDate)}</p></div><div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground"><CalendarDays className="size-3" /> Vencimiento final</p><p className="mt-1 font-bold">{localDate(loan.installments?.[loan.installments.length - 1]?.dueDate || loan.dueDate || loan.invoice?.dueDate)}</p></div></> : <div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground"><CalendarDays className="size-3" /> Vencimiento</p><p className="mt-1 font-bold">{localDate(loan.dueDate || loan.invoice?.dueDate)}</p></div>}
                  {loan.installments?.length ? <><div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Saldo de capital</p><p className="mt-1 font-bold">{money(loan.principalBalance, loan.currency)}</p></div><div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Saldo de intereses</p><p className="mt-1 font-bold">{money(loan.interestBalance, loan.currency)}</p></div></> : null}
                </div>
                <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-border/40 bg-muted/20 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Próximo abono pendiente</p><p className="mt-1 font-bold">{loan.nextInstallment ? `${localDate(loan.nextInstallment.dueDate)} · ${money(loan.nextInstallment.remainingAmount, loan.currency)}` : 'Sin abonos pendientes'}</p></div>
                  <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2.5"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Saldo atrasado</p><p className="mt-1 font-bold text-rose-600 dark:text-rose-400">{money(loan.overdueBalance || 0, loan.currency)}</p></div>
                </div>
                <div className="mt-3 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  {loan.moraTypeNameSnapshot && <div className="min-w-0 rounded-xl border border-border/50 bg-muted/10 p-3"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Clasificación histórica guardada al emitir</p><p className="mt-1 break-words text-xs font-bold text-foreground">{loan.moraTypeNameSnapshot}</p>{loan.moraTypeDescriptionSnapshot && <p className="mt-1 break-words text-[11px] text-muted-foreground">{loan.moraTypeDescriptionSnapshot}</p>}</div>}
                  <div className="shrink-0 sm:ml-auto sm:text-right"><p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">Pendiente</p><p className="mt-1 text-sm font-black tabular-nums text-rose-600 dark:text-rose-400">{money(balance, loan.currency)}</p></div>
                </div>
                <p className="mt-3 text-[10px] text-muted-foreground">Total facturado: <span className="font-bold text-foreground">{money(loan.total, loan.currency)}</span> · Abonado: <span className="font-bold text-foreground">{money(loan.invoice?.amountPaid, loan.currency)}</span></p>
                <div className="mt-3 flex flex-wrap gap-2">{canRegisterPayment && balance > 0.01 && <Button type="button" size="sm" className="rounded-lg" onClick={() => onRegisterPayment?.(loan)}><CircleDollarSign className="mr-2 size-3.5" />Abonar</Button>}<Button type="button" size="sm" variant="outline" className="rounded-lg" onClick={() => void printDebtStatement(loan)}><Printer className="mr-2 size-3.5" />Imprimir estado</Button></div>
                {loan.installments?.length ? <details className="mt-3 rounded-xl border border-border/50 p-3"><summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest">Ver calendario ({loan.installments.length} cuotas)</summary><div className="mt-3"><CustomerCreditInstallmentSchedule
                  installments={loan.installments}
                  currency={loan.currency}
                  formatAmount={(amount) => money(amount, loan.currency)}
                  principalAmount={Number(loan.principal || 0)}
                  interestAmount={Number(loan.interest || 0)}
                  totalAmount={Number(loan.total || 0)}
                  installmentAmount={loan.installmentAmount == null ? undefined : Number(loan.installmentAmount)}
                  finalDueDate={loan.installments[loan.installments.length - 1]?.dueDate || loan.dueDate}
                  frequencyLabel={loan.frequency ? loanFrequencyLabels[loan.frequency] || loan.frequency : undefined}
                  onPrint={() => void printInstallmentPlan({ installments: loan.installments!, principalAmount: Number(loan.principal || 0), interestAmount: Number(loan.interest || 0), currency: loan.currency, contractNumber: loan.invoice?.number || loan.id, frequency: loan.frequency })}
                /></div></details> : null}
                {!!loan.paymentHistory?.length && <details className="mt-3 rounded-xl border border-border/50 p-3">
                  <summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest">Historial de abonos y auditoría ({loan.paymentHistory.length})</summary>
                  <div className="mt-3 space-y-2">{loan.paymentHistory.map((payment: any) => <article key={payment.id} className="min-w-0 rounded-lg border border-border/40 bg-muted/10 p-3">
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="break-words text-xs font-bold">{payment.number || 'Abono'}{payment.reversed ? ' · REVERTIDO' : ''} · {payment.method || 'Método no indicado'}</p><p className="mt-1 text-[10px] text-muted-foreground">Fecha del pago: {localDate(payment.paymentDate)} · Registrado: {payment.registeredAt ? new Date(payment.registeredAt).toLocaleString('es-NI') : '—'}{payment.reversedAt ? ` · Revertido: ${new Date(payment.reversedAt).toLocaleString('es-NI')}` : ''}</p><p className="break-words text-[10px] text-muted-foreground">Registró: {payment.registeredBy || 'Usuario no identificado'}{payment.reference ? ` · Referencia: ${payment.reference}` : ''}</p></div><p className="shrink-0 text-xs font-black tabular-nums">{money(payment.amount, payment.currency || loan.currency)}</p></div>
                    {!!payment.allocations?.length && <div className="mt-2 space-y-1 border-t border-border/40 pt-2">{payment.allocations.map((allocation: any, index: number) => <p key={`${payment.id}-${index}`} className="break-words text-[10px] text-muted-foreground">Cuota #{allocation.installmentNumber || '—'} · Capital {money(allocation.principalAmount, payment.currency || loan.currency)} · Interés {money(allocation.interestAmount, payment.currency || loan.currency)}{allocation.reversedAt ? ` · Asignación revertida ${new Date(allocation.reversedAt).toLocaleString('es-NI')}` : ''}</p>)}</div>}
                    {!!payment.auditEvents?.length && <ul className="mt-2 space-y-1 border-t border-border/40 pt-2">{payment.auditEvents.map((event: any, index: number) => <li key={`${payment.id}-audit-${index}`} className="break-words text-[10px] text-muted-foreground">{event.at ? new Date(event.at).toLocaleString('es-NI') : '—'} · {event.userName || event.userEmail || 'Sistema'} · {event.action}{event.description ? ` · ${event.description}` : ''}{event.metadata ? <pre className="mt-1 whitespace-pre-wrap break-all text-[9px]">{JSON.stringify(event.metadata)}</pre> : null}</li>)}</ul>}
                  </article>)}</div>
                </details>}
                </div>
              </details>
            );
          })}
        </div>
      )}
      {loansQuery.hasNextPage && <div className="flex justify-center"><Button type="button" variant="outline" onClick={() => loansQuery.fetchNextPage()} disabled={loansQuery.isFetchingNextPage} className="gap-2 rounded-xl">{loansQuery.isFetchingNextPage && <Loader2 className="size-4 animate-spin" />} Cargar más préstamos</Button></div>}
      </>}

      <Dialog open={createOpen && !fullPageCreate} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-6xl overflow-y-auto rounded-2xl p-4 sm:w-[calc(100%-2rem)] sm:p-6">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Banknote className="size-5 text-primary" /> Crear préstamo</DialogTitle><DialogDescription>Se guardará como borrador. Después podrás aprobarlo y registrar el desembolso por separado.</DialogDescription></DialogHeader>
          {loanCreateForm}
          <DialogFooter className="gap-2 sm:justify-end"><Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button><Button type="submit" form="customer-loan-form" disabled={loanSubmitDisabled}>{saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Save className="mr-2 size-4" />} Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={moraOpen} onOpenChange={setMoraOpen}>
        <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl sm:max-w-xl">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Settings2 className="size-5 text-primary" /> Tipos de mora</DialogTitle><DialogDescription>Define las clasificaciones que se asignan manualmente a la ficha del cliente cuando deja de estar al día. No se modifican automáticamente según la fecha.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            {moraTypes.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">{moraActions.canCreateType ? 'Aún no hay tipos de mora. Agrega uno para asignarlo manualmente a un cliente cuando corresponda.' : 'Aún no hay tipos de mora configurados para esta sucursal.'}</p>}
            {moraTypes.map((item) => <div key={item.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/50 bg-muted/10 p-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex items-center gap-2"><p className="break-words text-xs font-bold text-foreground">{item.name}</p><Badge variant="outline" className="shrink-0 text-[9px]">{item.isActive ? 'Activo' : 'Inactivo'}</Badge></div><p className="mt-1 break-words text-[11px] text-muted-foreground">{item.description}</p></div>{moraActions.canEditTypes && <div className="flex shrink-0 gap-2"><Button type="button" size="sm" variant="outline" className="h-8 rounded-lg text-[10px]" onClick={() => openMoraForm(item)}>Editar</Button><Button type="button" size="sm" variant="outline" className="h-8 rounded-lg text-[10px]" onClick={() => void toggleMoraType(item)}>{item.isActive ? 'Desactivar' : 'Activar'}</Button></div>}</div>)}
            {moraActions.canCreateType && <Button type="button" className="w-full gap-2 rounded-xl" onClick={() => openMoraForm()}><Plus className="size-4" /> Agregar tipo de mora</Button>}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setMoraOpen(false)}>Cerrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={moraFormOpen} onOpenChange={setMoraFormOpen}>
        <DialogContent className="w-[calc(100%-1rem)] rounded-2xl sm:max-w-md">
          <DialogHeader><DialogTitle>{editingMora ? 'Editar tipo de mora' : 'Agregar tipo de mora'}</DialogTitle><DialogDescription>La clasificación se asigna manualmente al cliente. Los datos históricos guardados en préstamos anteriores se conservan.</DialogDescription></DialogHeader>
          <form id="mora-type-form" onSubmit={saveMoraType} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="mora-name">Nombre *</Label><Input id="mora-name" required maxLength={80} value={moraName} onChange={(event) => setMoraName(event.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="mora-description">Explicación *</Label><textarea id="mora-description" required maxLength={500} value={moraDescription} onChange={(event) => setMoraDescription(event.target.value)} className="min-h-24 w-full max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
          </form>
          <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={() => setMoraFormOpen(false)}>Cancelar</Button><Button type="submit" form="mora-type-form" disabled={saving}>{saving && <Loader2 className="mr-2 size-4 animate-spin" />}Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
