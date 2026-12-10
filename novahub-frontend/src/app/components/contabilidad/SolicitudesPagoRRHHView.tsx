import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Banknote,
  Bell,
  Check,
  CheckCircle2,
  Clock3,
  FileCheck2,
  Gift,
  GraduationCap,
  Inbox,
  Loader2,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  Split,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from '@/app/services/toast';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { BankAccountSelect } from '../ui/BankAccountSelect';
import { formatDateOnly, formatInstantDate } from '../../utils/dateFormat';
import { CurrencySelector } from '../ui/CurrencySelector';
import { cn } from '../ui/utils';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrency } from '../../contexts/CurrencyContext';
import { hrService } from '../../services/hr.service';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';
import { useNotificationDomainRefresh } from '../../hooks/useNotificationDomainRefresh';
import { hasPaymentReferenceField, isBankPaymentMethod, requiresPaymentReference } from '../../utils/paymentMethods';
import { getPaymentLineDocumentAmount } from '../../utils/paymentSettlement';
import { getCurrencyDecimalPlaces } from '../../utils/currency';
import { employeePaymentMethodLabel, employeePaymentMethodOptions } from '../../utils/employeePaymentMethod';

type PaymentRequest = {
  id: string;
  requestType: 'PAYROLL' | 'TRAINING' | 'BENEFIT' | string;
  workflow?: 'ACCOUNTING' | 'HR_INTERNAL' | string;
  canContinueInternally?: boolean;
  internalBlockReason?: string;
  sourceId: string;
  amount: number | string;
  currency?: string;
  exchangeRate?: number | string;
  baseAmount?: number | string;
  status: string;
  requestedAt?: string;
  approvedAt?: string;
  paidAt?: string;
  rejectionReason?: string | null;
  source?: any;
  payments?: any[];
  conceptAllocations?: PaymentConceptAllocation[];
};

type PaymentConceptAllocation = {
  id: string;
  amountBase: number | string;
  paidBaseAmount?: number | string;
  balance: {
    conceptKey: string;
    periodStart: string;
    periodEnd: string;
    frequency: string;
    currency?: string;
  };
};

const payrollConceptLabels: Record<string, string> = {
  NET_PAY: 'Neto del empleado', COMMISSIONS: 'Comisiones', INSS_LABORAL: 'INSS laboral',
  IR: 'IR', INSS_PATRONAL: 'INSS patronal', INATEC: 'INATEC',
  DEDUCTIONS: 'Deducciones a terceros', THIRTEENTH_MONTH: 'Décimo tercer mes',
  VACATION_PROVISION: 'Vacaciones', INDEMNITY: 'Indemnización',
};

const payrollFrequencyLabels: Record<string, string> = { WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual' };

type PaymentLine = { method: string; amount: string; currency: 'NIO' | 'USD'; exchangeRate: number; bankAccountId?: string; employeePaymentAccountId?: string; otherPaymentDetails?: string; reference?: string };

const statusMeta: Record<string, { label: string; className: string; icon: typeof Clock3 }> = {
  PENDING: { label: 'Pendiente de aprobación', className: 'bg-amber-500/10 text-amber-600 border-amber-500/20', icon: Clock3 },
  APPROVED: { label: 'Aprobada · por pagar', className: 'bg-sky-500/10 text-sky-600 border-sky-500/20', icon: BadgeCheck },
  PARTIAL: { label: 'Pago parcial · saldo pendiente', className: 'bg-orange-500/10 text-orange-600 border-orange-500/20', icon: Split },
  PAID: { label: 'Pagada', className: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20', icon: CheckCircle2 },
  REJECTED: { label: 'Rechazada', className: 'bg-rose-500/10 text-rose-600 border-rose-500/20', icon: XCircle },
};

const typeMeta: Record<string, { label: string; icon: typeof ReceiptText; tint: string }> = {
  PAYROLL: { label: 'Nómina', icon: ReceiptText, tint: 'text-blue-500 bg-blue-500/10' },
  TRAINING: { label: 'Capacitación', icon: GraduationCap, tint: 'text-violet-500 bg-violet-500/10' },
  BENEFIT: { label: 'Beneficio', icon: Gift, tint: 'text-rose-500 bg-rose-500/10' },
};

const methods = [
  { value: 'TRANSFER', label: 'Transferencia' },
  { value: 'CASH', label: 'Efectivo' },
  { value: 'CARD', label: 'Tarjeta' },
  { value: 'CHECK', label: 'Cheque' },
];

const isBankMethod = (method: string) => isBankPaymentMethod(method, true);

function unwrap<T = any>(value: any): T {
  return value?.data && !Array.isArray(value.data) ? value.data : value;
}

function requestPermissionModule(requestType: string) {
  return requestType === 'PAYROLL' ? 'HR_PAYROLL' : requestType === 'TRAINING' ? 'HR_TRAINING' : 'HR_BENEFITS';
}

function sourceLabel(request: PaymentRequest) {
  const source = request.source;
  if (request.requestType === 'PAYROLL') {
    const employee = source?.employee ? `${source.employee.firstName || ''} ${source.employee.lastName || ''}`.trim() : 'Empleado';
    return `${employee} · ${source?.periodStart ? formatDateOnly(source.periodStart, 'es-NI') : 'Período'}`;
  }
  return request.requestType === 'TRAINING' ? source?.title || 'Capacitación' : source?.name || 'Beneficio';
}

function parsePaymentAmount(value: string | number) {
  const parsed = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatPaymentInput(value: string | number) {
  const raw = String(value ?? '').replace(/,/g, '').replace(/[^\d.]/g, '');
  if (!raw) return '';
  const [wholePart = '', decimalPart] = raw.split('.');
  const whole = Number(wholePart || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  return decimalPart === undefined ? whole : `${whole}.${decimalPart.slice(0, getCurrencyDecimalPlaces())}`;
}

export function SolicitudesPagoRRHHView({ workflow = 'ACCOUNTING' }: { workflow?: 'ACCOUNTING' | 'HR_INTERNAL' }) {
  const { canPerform, user } = useAuth();
  const { formatConvertedAmount, formatExplicitAmount, displayCurrency, baseCurrency, exchangeRate, toBaseAmount, convertBetweenCurrencies } = useCurrency();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [paymentRequest, setPaymentRequest] = useState<PaymentRequest | null>(null);
  const [paymentLines, setPaymentLines] = useState<PaymentLine[]>([]);
  const [conceptPaymentAmounts, setConceptPaymentAmounts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newRequestCount, setNewRequestCount] = useState(0);
  const knownRequestIdsRef = useRef<Set<string> | null>(null);
  const canContinueRequest = (request: PaymentRequest) => workflow !== 'HR_INTERNAL' || request.canContinueInternally !== false;
  const canApproveRequest = (request: PaymentRequest) => canContinueRequest(request) && canPerform(workflow === 'HR_INTERNAL' ? requestPermissionModule(request.requestType) : 'ACCOUNTING_HR_PAYMENT_REQUESTS', workflow === 'HR_INTERNAL' ? 'approvePayment' : 'approve');
  const canRejectRequest = (request: PaymentRequest) => canContinueRequest(request) && canPerform(workflow === 'HR_INTERNAL' ? requestPermissionModule(request.requestType) : 'ACCOUNTING_HR_PAYMENT_REQUESTS', workflow === 'HR_INTERNAL' ? 'rejectPayment' : 'reject');
  const canPayRequest = (request: PaymentRequest) => canPerform(workflow === 'HR_INTERNAL' ? requestPermissionModule(request.requestType) : 'ACCOUNTING_HR_PAYMENT_REQUESTS', workflow === 'HR_INTERNAL' ? 'registerPayment' : 'pay') && (workflow !== 'HR_INTERNAL' || request.canContinueInternally !== false);
  const canReadPaymentRequests = workflow === 'HR_INTERNAL'
    ? ['HR_PAYROLL', 'HR_TRAINING', 'HR_BENEFITS'].some((module) => canPerform(module, 'view'))
    : canPerform('ACCOUNTING_HR_PAYMENT_REQUESTS', 'view');
  const paymentCurrency = paymentLines[0]?.currency || displayCurrency;
  const paymentLineRate = (currency: 'NIO' | 'USD') => currency === baseCurrency ? 1 : Number(exchangeRate || 1);
  const paymentLine = (method: string, amount = '0', currency: 'NIO' | 'USD' = displayCurrency): PaymentLine => ({
    method,
    amount,
    currency,
    exchangeRate: paymentLineRate(currency),
    reference: '',
  });
  const activeEmployeePaymentAccounts = (paymentRequest?.source?.employee?.paymentAccounts || []).filter((account: any) => account.isActive);
  const preferredEmployeeMethodDetails = paymentRequest?.source?.employee?.preferredPaymentMethodOtherDetails || '';
  const primaryEmployeePaymentAccount = activeEmployeePaymentAccounts.find((account: any) => account.isPrimary) || activeEmployeePaymentAccounts[0] || null;
  const changePaymentLineMethod = (index: number, method: string) => {
    setPaymentLines((current) => current.map((item, i) => i === index ? {
      ...item,
      method,
      bankAccountId: '',
      reference: '',
      employeePaymentAccountId: method === 'TRANSFER' && paymentRequest?.requestType === 'PAYROLL' ? primaryEmployeePaymentAccount?.id || '' : '',
      otherPaymentDetails: method === 'OTHER' ? preferredEmployeeMethodDetails : '',
    } : item));
  };

  const query = useQuery({
    queryKey: ['hr-payment-requests', workflow, statusFilter, typeFilter],
    queryFn: async ({ signal }) => {
      const filters = { page: 1, pageSize: 200, status: statusFilter, requestType: typeFilter };
      const response: any = workflow === 'HR_INTERNAL'
        ? await hrService.getInternalPaymentRequests(filters, signal)
        : await hrService.getPaymentRequests(filters, signal);
      const body = unwrap<any>(response);
      return Array.isArray(body) ? body : body?.data || [];
    },
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    enabled: canReadPaymentRequests,
  });

  const requests = (query.data || []) as PaymentRequest[];
  useEffect(() => {
    if (query.isLoading) return;
    const currentIds = new Set(requests.map((request) => request.id));
    if (!knownRequestIdsRef.current) {
      knownRequestIdsRef.current = currentIds;
      return;
    }
    const added = requests.filter((request) => !knownRequestIdsRef.current?.has(request.id));
    knownRequestIdsRef.current = currentIds;
    if (added.length > 0) {
      setNewRequestCount((current) => current + added.length);
    }
  }, [query.isLoading, requests]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return requests;
    return requests.filter((request) => `${sourceLabel(request)} ${request.requestType} ${request.id}`.toLowerCase().includes(term));
  }, [requests, search]);

  const totals = useMemo(() => ({
    pending: requests.filter((r) => r.status === 'PENDING').length,
    approved: requests.filter((r) => r.status === 'APPROVED').length,
    partial: requests.filter((r) => r.status === 'PARTIAL').length,
    paid: requests.filter((r) => r.status === 'PAID').length,
    amount: requests.filter((r) => r.status !== 'PAID' && r.status !== 'REJECTED').reduce((sum, r) => sum + Math.max(0, Number(r.baseAmount || 0) - (r.payments || []).reduce((paid, payment) => paid + Number(payment.baseAmount || 0), 0)), 0),
  }), [requests]);

  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['hr-payment-requests'], refetchType: 'active' }),
    [queryClient],
  );
  useNotificationDomainRefresh({
    module: workflow === 'HR_INTERNAL' ? 'rh' : 'contabilidad',
    subModules: [workflow === 'HR_INTERNAL' ? 'solicitudes-pago-interno' : 'solicitudes-pago'],
    onRefresh: refresh,
    enabled: canReadPaymentRequests,
  });

  const runAction = async (id: string, action: () => Promise<any>, success: string, permitted: boolean) => {
    if (!permitted) return;
    setBusyId(id);
    const actionToken = beginNotificationAction();
    try {
      await action();
      toast.success(success);
      completeNotificationAction(actionToken);
      refresh();
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-obligation-summary'] });
      setPaymentRequest(null);
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || 'No se pudo completar la operación.';
      toast.error(Array.isArray(message) ? message.join(', ') : message);
      failNotificationAction(actionToken);
    } finally {
      setBusyId(null);
    }
  };

  const openPayment = (request: PaymentRequest) => {
    if (!canPayRequest(request)) return;
    const nextCurrency = displayCurrency;
    const sourceCurrency = request.currency === 'USD' ? 'USD' : 'NIO';
    const sourceRate = Number(request.exchangeRate || 1);
    const requestBase = Number(request.baseAmount || toBaseAmount(Number(request.amount || 0), sourceCurrency, sourceRate));
    const paidBase = (request.payments || []).reduce((sum, payment) => sum + Number(payment.baseAmount || 0), 0);
    const remainingRequestBase = Math.max(0, requestBase - paidBase);
    const nextRate = paymentLineRate(nextCurrency);
    const initialAmount = convertBetweenCurrencies(remainingRequestBase, baseCurrency, nextCurrency, 1, nextRate);

    setPaymentRequest(request);
    setConceptPaymentAmounts(Object.fromEntries((request.conceptAllocations || []).map((allocation) => [
      allocation.id,
      Math.max(0, Number(allocation.amountBase || 0) - Number(allocation.paidBaseAmount || 0)).toFixed(getCurrencyDecimalPlaces()),
    ])));
    const availableAccounts = request.source?.employee?.paymentAccounts?.filter((account: any) => account.isActive) || [];
    const primaryAccount = availableAccounts.find((account: any) => account.isPrimary) || availableAccounts[0];
    const preferredMethod = request.source?.employee?.preferredPaymentMethod;
    const isValidPayrollMethod = employeePaymentMethodOptions.some((method) => method.value === preferredMethod);
    const initialMethod = request.requestType === 'PAYROLL'
      ? isValidPayrollMethod ? preferredMethod : primaryAccount ? 'TRANSFER' : 'CASH'
      : workflow === 'HR_INTERNAL' ? 'CASH' : 'TRANSFER';
    setPaymentLines([{
      ...paymentLine(initialMethod, formatPaymentInput(initialAmount.toFixed(getCurrencyDecimalPlaces())), nextCurrency),
      bankAccountId: '',
      employeePaymentAccountId: request.requestType === 'PAYROLL' && initialMethod === 'TRANSFER' ? primaryAccount?.id || '' : '',
      otherPaymentDetails: initialMethod === 'OTHER' ? request.source?.employee?.preferredPaymentMethodOtherDetails || '' : '',
    }]);
  };

  const paymentTotalBase = paymentLines.reduce((sum, line) => sum + toBaseAmount(
    parsePaymentAmount(line.amount),
    line.currency,
    line.currency === baseCurrency ? 1 : Number(line.exchangeRate || exchangeRate),
  ), 0);
  const requestAmount = Number(paymentRequest?.amount || 0);
  const requestCurrency = paymentRequest?.currency === 'USD' ? 'USD' : 'NIO';
  const requestRate = Number(paymentRequest?.exchangeRate || 1);
  const requestTotalBase = Number(paymentRequest?.baseAmount || toBaseAmount(requestAmount, requestCurrency, requestRate));
  const requestPaidBase = paymentRequest?.payments?.reduce((sum, payment) => sum + Number(payment.baseAmount || 0), 0) || 0;
  const requestRemainingBase = Math.max(requestTotalBase - requestPaidBase, 0);
  const isPayrollPayment = paymentRequest?.requestType === 'PAYROLL';
  const paymentMethods = isPayrollPayment ? employeePaymentMethodOptions : methods;
  const hasPayrollConceptAllocations = Boolean(isPayrollPayment && paymentRequest?.conceptAllocations?.length);
  const conceptPaymentTotalBase = (paymentRequest?.conceptAllocations || []).reduce((sum, allocation) => sum + Math.max(0, Number(conceptPaymentAmounts[allocation.id] || 0)), 0);
  const conceptAllocationBalanced = !hasPayrollConceptAllocations || Math.abs(conceptPaymentTotalBase - paymentTotalBase) <= 0.01;
  const balanced = isPayrollPayment
    ? paymentTotalBase > 0 && paymentTotalBase <= requestRemainingBase + 0.01 && conceptAllocationBalanced
    : Math.abs(paymentTotalBase - requestRemainingBase) <= 0.01;
  const remainingBase = Math.max(requestRemainingBase - paymentTotalBase, 0);
  const excessBase = Math.max(paymentTotalBase - requestRemainingBase, 0);
  const formatNativeAmount = (amount: number, currency: string) => `${currency === 'USD' ? '$' : 'C$'} ${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: getCurrencyDecimalPlaces(), maximumFractionDigits: getCurrencyDecimalPlaces() })}`;

  const submitPayment = () => {
    if (!paymentRequest || !canPayRequest(paymentRequest)) return;
    if (!balanced) {
      toast.error(isPayrollPayment
        ? hasPayrollConceptAllocations && !conceptAllocationBalanced
          ? 'Distribuye el monto completo del abono entre los conceptos pendientes.'
          : `Registra un abono mayor que cero y no superior al saldo pendiente (${requestRemainingBase.toFixed(getCurrencyDecimalPlaces())} ${baseCurrency}).`
        : `Distribuye exactamente el saldo convertido de la solicitud (${requestRemainingBase.toFixed(getCurrencyDecimalPlaces())} ${baseCurrency}).`);
      return;
    }
    if (isPayrollPayment && paymentLines.some((line) => line.method === 'TRANSFER' && !line.employeePaymentAccountId)) {
      toast.error('Selecciona la cuenta destino activa del empleado para cada transferencia.');
      return;
    }
    if (isPayrollPayment && paymentLines.some((line) => line.method === 'OTHER' && !line.otherPaymentDetails?.trim())) {
      toast.error('Describe el otro método de pago de la nómina.');
      return;
    }
    if (workflow === 'ACCOUNTING' && paymentLines.some((line) => isBankMethod(line.method) && !line.bankAccountId)) {
      toast.error('Selecciona la cuenta bancaria global para cada transferencia, tarjeta o cheque.');
      return;
    }
    if (paymentLines.some((line) => requiresPaymentReference(line.method) && !line.reference?.trim())) {
      toast.error('La referencia es obligatoria para tarjeta, transferencia o cheque.');
      return;
    }
    runAction(
      paymentRequest.id,
      () => workflow === 'HR_INTERNAL'
        ? hrService.payInternalPaymentRequest(paymentRequest.id, paymentLines.map((line) => ({ ...line, amount: parsePaymentAmount(line.amount), bankAccountId: undefined })), paymentCurrency, hasPayrollConceptAllocations ? (paymentRequest.conceptAllocations || []).map((allocation) => ({ allocationId: allocation.id, amountBase: Math.max(0, Number(conceptPaymentAmounts[allocation.id] || 0)) })).filter((allocation) => allocation.amountBase > 0) : undefined)
        : hrService.payPaymentRequest(paymentRequest.id, paymentLines.map((line) => ({ ...line, amount: parsePaymentAmount(line.amount) })), paymentCurrency, hasPayrollConceptAllocations ? (paymentRequest.conceptAllocations || []).map((allocation) => ({ allocationId: allocation.id, amountBase: Math.max(0, Number(conceptPaymentAmounts[allocation.id] || 0)) })).filter((allocation) => allocation.amountBase > 0) : undefined),
      workflow === 'HR_INTERNAL' ? 'Pago registrado en Recursos Humanos.' : 'Pago registrado y asiento contable generado.',
      canPayRequest(paymentRequest),
    );
  };

  const metaForStatus = (status: string) => statusMeta[status] || statusMeta.PENDING;

  return (
    <div className="@container/pay-requests w-full min-w-0 max-w-full space-y-4">
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.13] via-card to-card p-4 shadow-sm sm:p-5">
        <div className="pointer-events-none absolute -right-10 -top-16 size-40 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1.5 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-primary">
              <Inbox className="size-4" /> {workflow === 'HR_INTERNAL' ? 'Autorización interna · RR. HH.' : 'Cola de autorización · RR. HH.'}
            </div>
            <h2 className="nh-module-title">Solicitudes de pago</h2>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-primary/15 bg-background/60 px-3 py-2 text-xs font-bold text-muted-foreground backdrop-blur">
              <ShieldAlert className="size-4 shrink-0 text-primary" />
              {displayCurrency} · abonos parciales
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="relative size-10 rounded-xl"
              aria-label={newRequestCount > 0 ? `${newRequestCount} nuevas solicitudes de pago` : 'Nuevas solicitudes de pago'}
              title="Nuevas solicitudes de pago"
              onClick={() => { setNewRequestCount(0); void query.refetch(); }}
            >
              <Bell className="size-4" />
              {newRequestCount > 0 && <Badge variant="destructive" className="absolute -right-1.5 -top-1.5 h-5 min-w-5 justify-center rounded-full px-1 text-[10px]">{newRequestCount > 9 ? '9+' : newRequestCount}</Badge>}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 @min-[18rem]/pay-requests:grid-cols-2 @min-[36rem]/pay-requests:grid-cols-3 @min-[64rem]/pay-requests:grid-cols-5">
        {[
          { label: 'Por aprobar', value: totals.pending, icon: Clock3, tone: 'text-amber-500 bg-amber-500/10' },
          { label: 'Aprobadas por pagar', value: totals.approved, icon: BadgeCheck, tone: 'text-sky-500 bg-sky-500/10' },
          { label: 'Con saldo pendiente', value: totals.partial, icon: Split, tone: 'text-orange-500 bg-orange-500/10' },
          { label: 'Pagadas', value: totals.paid, icon: CheckCircle2, tone: 'text-emerald-500 bg-emerald-500/10' },
          { label: 'Compromiso pendiente', value: formatConvertedAmount(totals.amount, baseCurrency as any), icon: Banknote, tone: 'text-primary bg-primary/10' },
        ].map((item) => (
          <Card key={item.label} className="min-w-0 rounded-2xl border-border/60 shadow-sm @min-[18rem]/pay-requests:last:col-span-2 @min-[64rem]/pay-requests:last:col-span-1">
            <CardContent className="flex h-full items-start gap-2 p-3 [&:last-child]:pb-3">
              <div className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', item.tone)}><item.icon className="size-4" /></div>
              <div className="min-w-0"><p className="wrap-break-word text-[11px] font-bold leading-tight text-muted-foreground">{item.label}</p><p className="mt-1 wrap-break-word text-base font-black tabular-nums">{item.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-2 rounded-2xl border border-border/60 bg-card/70 p-3 @min-[19.5rem]/pay-requests:grid-cols-2 @min-[47rem]/pay-requests:grid-cols-[minmax(0,1fr)_11rem_12rem]">
        <div className="relative min-w-0 @min-[19.5rem]/pay-requests:col-span-2 @min-[47rem]/pay-requests:col-span-1 @min-[47rem]/pay-requests:max-w-sm">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar solicitudes" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar empleado, beneficio..." className="h-10 rounded-xl pl-9" />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger aria-label="Tipo de solicitud" className="h-10 w-full min-w-0 rounded-xl text-xs"><SelectValue placeholder="Todos los tipos" /></SelectTrigger>
          <SelectContent><SelectItem value="ALL">Todos los tipos</SelectItem><SelectItem value="PAYROLL">Nóminas</SelectItem><SelectItem value="BENEFIT">Beneficios</SelectItem><SelectItem value="TRAINING">Capacitaciones</SelectItem></SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Estado de la solicitud" className="h-10 w-full min-w-0 rounded-xl text-xs"><SelectValue placeholder="Todos los estados" /></SelectTrigger>
          <SelectContent><SelectItem value="ALL">Todos los estados</SelectItem><SelectItem value="PENDING">Por aprobar</SelectItem><SelectItem value="APPROVED">Por pagar</SelectItem><SelectItem value="PARTIAL">Pago parcial</SelectItem><SelectItem value="PAID">Pagadas</SelectItem><SelectItem value="REJECTED">Rechazadas</SelectItem></SelectContent>
        </Select>
      </div>

      <div className="space-y-3">
        {query.isLoading && <div className="flex items-center justify-center rounded-2xl border border-dashed border-border p-12 text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" /> Cargando solicitudes...</div>}
        {!query.isLoading && query.isError && <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-8 text-center text-sm text-rose-600">No se pudieron cargar las solicitudes de {workflow === 'HR_INTERNAL' ? 'Recursos Humanos' : 'Contabilidad'}.</div>}
        {!query.isLoading && !query.isError && filtered.length === 0 && <div className="rounded-2xl border border-dashed border-border p-12 text-center"><Inbox className="mx-auto size-10 text-muted-foreground/30" /><p className="mt-3 text-sm font-bold">No hay solicitudes en esta bandeja</p><p className="mt-1 text-xs text-muted-foreground">{workflow === 'HR_INTERNAL' ? 'Las solicitudes asignadas al circuito interno aparecerán aquí.' : 'Las solicitudes con costo aparecerán aquí cuando RR. HH. las envíe a Contabilidad.'}</p></div>}
        {filtered.map((request) => {
          const type = typeMeta[request.requestType] || typeMeta.BENEFIT;
          const status = metaForStatus(request.status);
          const payrollEmployee = request.requestType === 'PAYROLL' ? request.source?.employee : null;
          const payrollAccount = payrollEmployee?.primaryPaymentAccount;
          const TypeIcon = type.icon;
          const StatusIcon = status.icon;
          const paidBase = (request.payments || []).reduce((sum, payment) => sum + Number(payment.baseAmount || 0), 0);
          const balanceBase = Math.max(Number(request.baseAmount || 0) - paidBase, 0);
          const routingLabel = workflow === 'HR_INTERNAL'
            ? request.workflow === 'HR_INTERNAL' ? 'Gestionada en RR. HH.' : !request.canContinueInternally ? 'Pendiente en Contabilidad' : null
            : null;
          return (
            <Card key={request.id} className="min-w-0 rounded-2xl border-border/60 shadow-sm transition-[border-color,box-shadow] hover:border-primary/25 hover:shadow-md">
              <CardContent className="p-3 [&:last-child]:pb-3 sm:p-4 sm:[&:last-child]:pb-4">
                <div className="grid min-w-0 items-start gap-3 @min-[30rem]/pay-requests:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)] @min-[60rem]/pay-requests:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)_minmax(0,auto)] @min-[60rem]/pay-requests:items-center">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', type.tint)}><TypeIcon className="size-4" /></div>
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-xs font-bold text-muted-foreground">{type.label}</span>
                        {routingLabel && <Badge variant="outline" className="max-w-full whitespace-normal text-[10px]">{routingLabel}</Badge>}
                      </div>
                      <p className="mt-0.5 wrap-anywhere text-base leading-snug font-black">{sourceLabel(request)}</p>
                      {payrollEmployee && <div className="mt-1 min-w-0 text-[11px] text-muted-foreground"><p>Método preferido: <span className="font-semibold text-foreground">{employeePaymentMethodLabel(payrollEmployee.preferredPaymentMethod)}</span>{payrollEmployee.preferredPaymentMethod === 'OTHER' && payrollEmployee.preferredPaymentMethodOtherDetails ? ` · ${payrollEmployee.preferredPaymentMethodOtherDetails}` : ''}</p>{payrollAccount && <p className="break-words">Destino: {payrollAccount.bankName} · {payrollAccount.accountType} · {payrollAccount.accountNumber} · {payrollAccount.currency}{payrollAccount.holderName ? ` · Titular: ${payrollAccount.holderName}` : ''}</p>}{payrollEmployee.preferredPaymentMethod === 'TRANSFER' && !payrollAccount && <p className="text-amber-600">Falta una cuenta destino activa.</p>}</div>}
                      <p className="mt-1 text-xs text-muted-foreground">Solicitada {request.requestedAt ? formatInstantDate(request.requestedAt, user?.clientTenant?.timeZone) : '—'}</p>
                    </div>
                  </div>
                  <div className="min-w-0 @min-[30rem]/pay-requests:text-right">
                    <p className="text-xs font-bold text-muted-foreground">Monto solicitado</p>
                    <p className="mt-0.5 wrap-anywhere text-lg font-black tabular-nums text-primary">{formatConvertedAmount(Number(request.amount || 0), request.currency as any, Number(request.exchangeRate || 1))}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs tabular-nums text-muted-foreground @min-[30rem]/pay-requests:justify-end">
                      <span className="wrap-anywhere">Pagado: {formatNativeAmount(paidBase, baseCurrency)}</span>
                      <span className="wrap-anywhere">Saldo: {formatNativeAmount(balanceBase, baseCurrency)}</span>
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border/60 pt-2 [&_button]:min-h-10 @min-[30rem]/pay-requests:col-span-2 @min-[60rem]/pay-requests:col-span-1 @min-[60rem]/pay-requests:justify-end @min-[60rem]/pay-requests:border-0 @min-[60rem]/pay-requests:pt-0">
                    <Badge variant="outline" className={cn('max-w-full gap-1 rounded-md px-2.5 py-1.5 text-xs leading-tight font-bold whitespace-normal', status.className)}><StatusIcon className="size-3.5 shrink-0" /> {status.label}</Badge>
                    {request.status === 'PENDING' && canApproveRequest(request) && <Button size="sm" className="rounded-xl" disabled={busyId === request.id} onClick={() => runAction(request.id, () => workflow === 'HR_INTERNAL' ? hrService.approveInternalPaymentRequest(request.id) : hrService.approvePaymentRequest(request.id), 'Solicitud aprobada.', canApproveRequest(request))}><Check className="mr-1.5 size-4" /> Aprobar</Button>}
                    {request.status === 'PENDING' && canRejectRequest(request) && <Button size="sm" variant="outline" className="rounded-xl text-rose-600 hover:bg-rose-500/10" disabled={busyId === request.id} onClick={() => { if (!canRejectRequest(request)) return; const reason = window.prompt('Motivo del rechazo (opcional):') || `Rechazada por ${workflow === 'HR_INTERNAL' ? 'Recursos Humanos' : 'Contabilidad'}`; runAction(request.id, () => workflow === 'HR_INTERNAL' ? hrService.rejectInternalPaymentRequest(request.id, reason) : hrService.rejectPaymentRequest(request.id, reason), 'Solicitud rechazada.', canRejectRequest(request)); }}><X className="mr-1.5 size-4" /> Rechazar</Button>}
                    {(request.status === 'APPROVED' || request.status === 'PARTIAL') && canPayRequest(request) && <Button size="sm" className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90" disabled={busyId === request.id} onClick={() => openPayment(request)}><Banknote className="mr-1.5 size-4" /> {workflow === 'HR_INTERNAL' ? 'Registrar pago' : 'Registrar abono'}</Button>}
                    {request.status === 'PAID' && <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600"><FileCheck2 className="size-4" /> {workflow === 'HR_INTERNAL' ? 'Pagada' : 'Contabilizada'}</span>}
                  </div>
                </div>
                {workflow === 'HR_INTERNAL' && request.waitingForAccounting && request.internalBlockReason && <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{request.internalBlockReason}</div>}
                {request.rejectionReason && <div className="mt-4 rounded-xl border border-rose-500/15 bg-rose-500/5 px-3 py-2 text-xs text-rose-600"><span className="font-black">Motivo:</span> {request.rejectionReason}</div>}
                {request.requestType === 'PAYROLL' && request.payments?.length > 0 && <div className="mt-3 min-w-0 rounded-xl border border-border/50 bg-muted/20 p-3"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Pagos registrados</p><div className="mt-2 space-y-2">{request.payments.map((payment: any) => <div key={payment.id} className="min-w-0 break-words text-xs"><span className="font-semibold">{employeePaymentMethodLabel(payment.method)}</span>{payment.otherPaymentDetails ? ` · ${payment.otherPaymentDetails}` : ''}{payment.employeePaymentAccount && <span className="text-muted-foreground"> · Destino: {payment.employeePaymentAccount.bankName} · {payment.employeePaymentAccount.accountNumber} · {payment.employeePaymentAccount.currency}</span>}<span className="ml-1 text-muted-foreground">· {formatNativeAmount(Number(payment.amount || 0), payment.currency || 'NIO')}</span></div>)}</div></div>}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={Boolean(paymentRequest)} onOpenChange={(open) => !open && setPaymentRequest(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-2xl">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Split className="size-5 text-primary" /> {paymentRequest?.requestType === 'PAYROLL' && workflow === 'ACCOUNTING' ? 'Registrar abono' : 'Registrar pago'}</DialogTitle><DialogDescription>{paymentRequest ? `${sourceLabel(paymentRequest)} · Saldo pendiente ${formatNativeAmount(requestRemainingBase, baseCurrency)}` : ''}</DialogDescription></DialogHeader>
          <div className="space-y-3 py-2">
             <div className="rounded-xl border border-primary/15 bg-primary/5 p-3 text-xs text-muted-foreground">{isPayrollPayment ? 'Revisa el método preferido del empleado y confirma la cuenta destino si pagas por transferencia. Puedes cambiar el método en este pago.' : 'Distribuye el pago entre efectivo, transferencia, tarjeta o cheque.'} Los montos se registran en la moneda elegida y se convierten con la tasa global; cada abono no puede superar el saldo pendiente.<span className="mt-1 block font-bold text-foreground">Saldo equivalente en la moneda de la solicitud: {formatExplicitAmount(convertBetweenCurrencies(requestRemainingBase, baseCurrency, requestCurrency, 1, requestRate), requestCurrency)}</span></div>
             {hasPayrollConceptAllocations && (
               <div className="min-w-0 space-y-3 rounded-xl border border-border p-3">
                 <div>
                   <p className="text-xs font-black uppercase tracking-widest">Conceptos que se liquidan</p>
                   <p className="mt-1 text-[11px] text-muted-foreground">Distribuye el monto completo del abono. Los conceptos sin monto mantienen su saldo pendiente.</p>
                 </div>
                 {(paymentRequest?.conceptAllocations || []).map((allocation) => {
                   const outstanding = Math.max(0, Number(allocation.amountBase || 0) - Number(allocation.paidBaseAmount || 0));
                   const period = `${formatDateOnly(allocation.balance.periodStart, 'es-NI')} – ${formatDateOnly(allocation.balance.periodEnd, 'es-NI')}`;
                   return (
                     <div key={allocation.id} className="grid min-w-0 grid-cols-1 items-center gap-2 rounded-lg bg-muted/30 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(7rem,10rem)]">
                       <div className="min-w-0">
                         <p className="break-words text-xs font-bold">{payrollConceptLabels[allocation.balance.conceptKey] || allocation.balance.conceptKey}</p>
                         <p className="break-words text-[10px] text-muted-foreground">{payrollFrequencyLabels[allocation.balance.frequency] || allocation.balance.frequency} · {period} · pendiente {formatNativeAmount(outstanding, baseCurrency)}</p>
                       </div>
                       <Input
                         type="number"
                         min="0"
                         max={outstanding}
                         step="0.01"
                         inputMode="decimal"
                         aria-label={`Monto pagado de ${payrollConceptLabels[allocation.balance.conceptKey] || allocation.balance.conceptKey}`}
                         value={conceptPaymentAmounts[allocation.id] ?? '0'}
                         onChange={(event) => setConceptPaymentAmounts((current) => ({ ...current, [allocation.id]: event.target.value }))}
                         onBlur={() => setConceptPaymentAmounts((current) => ({ ...current, [allocation.id]: Math.min(outstanding, Math.max(0, Number(current[allocation.id] || 0))).toFixed(getCurrencyDecimalPlaces()) }))}
                         className="h-9 min-w-0 text-right text-xs tabular-nums"
                        currencyPrecision/>
                     </div>
                   );
                 })}
                 <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs', conceptAllocationBalanced ? 'bg-emerald-500/5 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
                   <span>Conceptos distribuidos</span>
                   <span className="font-black tabular-nums">{formatNativeAmount(conceptPaymentTotalBase, baseCurrency)} / {formatNativeAmount(paymentTotalBase, baseCurrency)}</span>
                 </div>
               </div>
             )}
             {paymentLines.map((line, index) => <div key={`${index}-${line.method}`} className="rounded-xl border border-border/60 p-3"><div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_minmax(7rem,10rem)_auto] sm:items-start"><div><p className="mb-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Método</p><Select value={line.method} onValueChange={(value) => changePaymentLineMethod(index, value)}><SelectTrigger className="h-9 rounded-lg text-xs"><SelectValue /></SelectTrigger><SelectContent>{paymentMethods.map((method) => <SelectItem key={method.value} value={method.value}>{method.label}</SelectItem>)}</SelectContent></Select></div><CurrencySelector value={line.currency} baseCurrency={baseCurrency} exchangeRate={exchangeRate} label="Moneda" onChange={(nextCurrency) => setPaymentLines((current) => current.map((item, i) => { if (i !== index) return item; const previousRate = item.currency === baseCurrency ? 1 : Number(item.exchangeRate || exchangeRate); const nextRate = paymentLineRate(nextCurrency); return { ...item, amount: formatPaymentInput(convertBetweenCurrencies(parsePaymentAmount(item.amount), item.currency, nextCurrency, previousRate, nextRate).toFixed(getCurrencyDecimalPlaces())), currency: nextCurrency, exchangeRate: nextRate, bankAccountId: '' }; }))} /><div><p className="mb-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Monto ({line.currency})</p><Input type="text" inputMode="decimal" min="0" step="0.01" value={line.amount} onChange={(event) => { const raw = event.target.value.replace(/,/g, ''); const decimals = getCurrencyDecimalPlaces(); if (!new RegExp(`^\\d*(?:\\.\\d{0,${decimals}})?$`).test(raw)) return; setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, amount: formatPaymentInput(raw) } : item)); }} onBlur={(event) => setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, amount: parsePaymentAmount(event.target.value).toFixed(getCurrencyDecimalPlaces()).replace(/\B(?=(\d{3})+(?!\d))/g, ',') } : item))} className="h-9 rounded-lg text-xs tabular-nums" currencyPrecision /></div><Button variant="ghost" size="icon" className="size-9 text-rose-500 sm:mt-[19px]" disabled={paymentLines.length === 1} onClick={() => setPaymentLines((current) => current.filter((_, i) => i !== index))} aria-label="Eliminar medio de pago"><Trash2 className="size-4" /></Button></div>{line.currency !== requestCurrency && <p className="mt-1 text-[10px] font-bold text-muted-foreground">Equivalente solicitud: {formatExplicitAmount(getPaymentLineDocumentAmount(line, requestCurrency, requestRate, baseCurrency, convertBetweenCurrencies), requestCurrency)}</p>}{workflow === 'ACCOUNTING' && isBankMethod(line.method) && <BankAccountSelect currency={line.currency} value={line.bankAccountId} onChange={(value) => setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, bankAccountId: value } : item))} label="Cuenta bancaria global" className="mt-3" />}{isPayrollPayment && line.method === 'TRANSFER' && <div className="mt-3 min-w-0 space-y-1.5"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Cuenta destino del empleado</p>{activeEmployeePaymentAccounts.length ? <Select value={line.employeePaymentAccountId || ''} onValueChange={(value) => setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, employeePaymentAccountId: value } : item))}><SelectTrigger className="h-9 w-full min-w-0 rounded-lg text-xs"><SelectValue placeholder="Selecciona cuenta del empleado" /></SelectTrigger><SelectContent>{activeEmployeePaymentAccounts.map((account: any) => <SelectItem key={account.id} value={account.id}>{account.bankName} · {account.accountNumber} · {account.currency}{account.isPrimary ? ' · Principal' : ''}</SelectItem>)}</SelectContent></Select> : <p className="text-xs text-amber-600">No hay cuentas destino activas en la ficha del empleado.</p>}</div>}{isPayrollPayment && line.method === 'OTHER' && <div className="mt-3 space-y-1.5"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Detalle de otro método *</p><Input value={line.otherPaymentDetails || ''} maxLength={180} onChange={(event) => setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, otherPaymentDetails: event.target.value } : item))} placeholder="Describe cómo se realizó el pago" className="h-9 text-xs" /></div>}{hasPaymentReferenceField(line.method) &&  <div className="mt-3"><p className="mb-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Referencia *</p><Input value={line.reference || ''} onChange={(event) => setPaymentLines((current) => current.map((item, i) => i === index ? { ...item, reference: event.target.value } : item))} placeholder="Transferencia, voucher o cheque..." required={requiresPaymentReference(line.method)} className="h-9 text-xs" /></div>}</div>)}
            <Button variant="outline" className="w-full rounded-xl border-dashed" onClick={() => setPaymentLines((current) => [...current, paymentLine('CASH')])}><Plus className="mr-2 size-4" /> Agregar otro medio</Button>
            <div className={cn('rounded-xl border px-4 py-3', balanced ? 'border-primary/20 bg-primary/5' : 'border-amber-500/20 bg-amber-500/5')}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Monto aplicado (base)</p><p className="mt-1 text-base font-black tabular-nums">{formatNativeAmount(paymentTotalBase, baseCurrency)}</p></div>
                <div><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{excessBase > 0.01 ? 'Vuelto por dar' : remainingBase > 0.01 ? 'Pendiente' : 'Saldo cubierto'}</p><p className={cn('mt-1 text-base font-black tabular-nums', balanced ? 'text-primary' : excessBase > 0.01 ? 'text-emerald-600' : 'text-amber-600')}>{formatNativeAmount(excessBase > 0.01 ? excessBase : remainingBase, baseCurrency)}</p></div>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">{workflow === 'HR_INTERNAL' ? 'Saldo antes del pago' : 'Saldo contable antes del abono'}: <span className="font-bold text-foreground">{formatNativeAmount(requestRemainingBase, baseCurrency)}</span></p>
            </div>
          </div>
          <DialogFooter><Button variant="outline" className="rounded-xl" onClick={() => setPaymentRequest(null)} disabled={busyId === paymentRequest?.id}>Cancelar</Button><Button className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90" disabled={!paymentRequest || !canPayRequest(paymentRequest) || !balanced || busyId === paymentRequest?.id || paymentLines.some((line) => requiresPaymentReference(line.method) && !line.reference?.trim()) || (isPayrollPayment && paymentLines.some((line) => line.method === 'TRANSFER' && !line.employeePaymentAccountId)) || (isPayrollPayment && paymentLines.some((line) => line.method === 'OTHER' && !line.otherPaymentDetails?.trim())) || (workflow === 'ACCOUNTING' && paymentLines.some((line) => isBankMethod(line.method) && !line.bankAccountId))} onClick={submitPayment}>{busyId === paymentRequest?.id ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Banknote className="mr-2 size-4" />} {workflow === 'HR_INTERNAL' ? 'Registrar pago' : 'Confirmar y contabilizar'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
