import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BadgeDollarSign, CheckCircle2, FileText, MessageCircle, PackageCheck, PackageSearch, RotateCcw, Search, Truck } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Button } from '../ui/button';
import { RequiredReasonField } from '../ui/RequiredReasonField';
import { Badge } from '../ui/badge';
import { Input } from '../ui/input';
import { Card } from '../ui/card';
import { Combobox } from '../ui/Combobox';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '../ui/sheet';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '../ui/table';
import { getApiErrorMessage } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useNotificationDomainRefresh } from '../../hooks/useNotificationDomainRefresh';
import type { NotificationDomainRefreshDetail } from '../../services/notification-domain-refresh';
import { beginNotificationAction, completeNotificationAction } from '../../services/notification-action-coordinator';
import { publicLinkUrl } from '../../services/public-access.service';
import { customersService } from '../../services/ventas.service';
import { getCustomerDisplayName, getCustomerPickerDescription } from '../../utils/customer-display';
import { buildCustomerWhatsAppUrl } from '../ventas/WhatsAppActionButton';
import {
  logisticsService,
  type BillingAvailableResult,
  type BillingAlertsResult,
  type BillingConfirmInput,
  type BillingPreviewResult,
  type BillingConfirmResult,
  type BillingReversalPreview,
  type BillingCancelResult,
  type ReceivedPackage,
} from '../../services/logistics.service';
import { ExportMenu } from '../ui/ExportMenu';
import { generateConfiguredReportSectionsPDF } from '../../utils/pdfGenerator';
import { createReportWorkbook } from '../../utils/reportWorkbook';
import { buildDatedDownloadFileName } from '../../utils/exportFileNames';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';
import { getCurrencyDecimalPlaces } from '../../utils/currency';
import { firstReadable } from '../../utils/displayText';

const formatDate = (value?: string | Date) => (value ? format(new Date(value), 'dd/MM/yyyy', { locale: es }) : '');
const today = () => format(new Date(), 'yyyy-MM-dd');

function billingPreviewKey(input: BillingConfirmInput, visiblePackageIds: string[]) {
  return JSON.stringify({
    customerId: input.customerId || '',
    customerName: input.customerName?.trim() || '',
    date: input.date,
    dueDate: input.dueDate || '',
    packageIds: [...input.packageIds].sort(),
    rates: Object.fromEntries(Object.entries(input.rates || {}).sort(([a], [b]) => a.localeCompare(b))),
    replacesInvoiceId: input.replacesInvoiceId || '',
    visiblePackageIds: [...visiblePackageIds].sort(),
  });
}

type SubView = 'available' | 'delivery' | 'traceability';

export function Billing() {
  const { canPerform, user } = useAuth();
  const canReadBilling = canPerform('TRACKING_BILLING', 'view');
  const canBillPackages = canPerform('TRACKING_BILLING', 'bill');
  const canDeliverPackages = canPerform('TRACKING_BILLING', 'deliver');
  const canIssueCreditNote = canPerform('TRACKING_BILLING', 'issue');
  const canCancelBilling = canPerform('TRACKING_BILLING', 'cancel');
  const canSendInvoice = canPerform('TRACKING_BILLING', 'send');
  const [sub, setSub] = useState<SubView>('available');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<BillingAvailableResult | null>(null);
  const [alerts, setAlerts] = useState<BillingAlertsResult | null>(null);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rates, setRates] = useState<Record<string, number>>({});
  const [defaultRate, setDefaultRate] = useState('0');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customers, setCustomers] = useState<Array<{ id: string; name: string; companyName?: string | null; contactName?: string | null; contacts?: Array<{ name?: string | null }>; code?: string }>>([]);
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState('');
  const [preview, setPreview] = useState<BillingPreviewResult | null>(null);
  const [preparedBillingInput, setPreparedBillingInput] = useState<BillingConfirmInput | null>(null);
  const [preparedBillingKey, setPreparedBillingKey] = useState<string | null>(null);
  const [lastCustomerId, setLastCustomerId] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<BillingConfirmResult | null>(null);

  const [deliverable, setDeliverable] = useState<ReceivedPackage[]>([]);
  const [deliverSel, setDeliverSel] = useState<Set<string>>(new Set());
  const [deliverNote, setDeliverNote] = useState('');
  const [delivering, setDelivering] = useState(false);
  const [trace, setTrace] = useState<{ available: ReceivedPackage[]; billed: ReceivedPackage[]; delivered: ReceivedPackage[] } | null>(null);
  const [traceName, setTraceName] = useState('');

  // Reversión / nota de crédito (Bloque 6)
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalPreview, setReversalPreview] = useState<BillingReversalPreview | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalReasonAttempted, setReversalReasonAttempted] = useState(false);
  const [reversalBusy, setReversalBusy] = useState(false);
  const [reversalResult, setReversalResult] = useState<BillingCancelResult | null>(null);
  const [replacementCtx, setReplacementCtx] = useState<{ invoiceId: string; customerName: string; packageIds: string[]; rates: Record<string, number> } | null>(null);
  const [creditNoteBusy, setCreditNoteBusy] = useState(false);

  const clearPreparedPreview = useCallback(() => {
    setPreview(null);
    setPreparedBillingInput(null);
    setPreparedBillingKey(null);
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!canReadBilling) return;
    try {
      setLoading(true);
      const [avail, al] = await Promise.all([
        logisticsService.billingAvailable({ page, pageSize, search: search || undefined }),
        logisticsService.billingAlerts(),
      ]);
      setData(avail);
      setAlerts(al);
    } catch (error) {
      if (!silent) toast.error(getApiErrorMessage(error, 'No se pudieron cargar los paquetes disponibles'));
    } finally {
      setLoading(false);
    }
  }, [canReadBilling, page, pageSize, search]);

  const loadDeliverable = useCallback(async () => {
    if (!canReadBilling) return;
    try {
      const res = await logisticsService.listReceivedPackages({ page: 1, pageSize: 200 });
      setDeliverable(res.items.filter((p) => p.saleStatus === 'BILLED'));
    } catch {
      setDeliverable([]);
    }
  }, [canReadBilling]);

  const refreshBillingFromNotification = useCallback(async (_notification: NotificationDomainRefreshDetail) => {
    await load(true);
    if (sub === 'delivery') await loadDeliverable();
  }, [load, loadDeliverable, sub]);

  useNotificationDomainRefresh({
    module: 'tracking',
    subModules: ['billing', 'packages', 'reception', 'reconciliation', 'batches'],
    onRefresh: refreshBillingFromNotification,
    enabled: canReadBilling,
  });

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    customersService.getAllLookup()
      .then((response: any) => {
        const payload = response?.data ?? response;
        const list = Array.isArray(payload) ? payload : payload?.items || payload?.rows || [];
        setCustomers(list.filter((customer: any) => customer?.id && customer?.name).map((customer: any) => ({ id: customer.id, name: customer.name, companyName: customer.companyName, contactName: customer.contactName, contacts: customer.contacts, code: customer.code })));
      })
      .catch(() => setCustomers([]));
  }, []);

  useEffect(() => {
    if (!canReadBilling || sub !== 'delivery') return;
    void loadDeliverable();
  }, [canReadBilling, loadDeliverable, sub]);

  const toggle = useCallback((id: string) => {
    clearPreparedPreview();
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, [clearPreparedPreview]);

  const toggleDeliver = useCallback((id: string) => {
    setDeliverSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const selectedPackages = useMemo(() => data?.items.filter((p) => selected.has(p.id)) ?? [], [data, selected]);
  const selectedWeight = useMemo(() => selectedPackages.reduce((s, p) => s + p.billableWeight, 0), [selectedPackages]);
  const billingInput = useMemo<BillingConfirmInput>(() => {
    const packageIds = [...selected].sort();
    const selectedRates = Object.fromEntries(packageIds
      .filter((id) => rates[id] !== undefined)
      .map((id) => [id, rates[id]]));
    return {
      ...(customerId ? { customerId } : {}),
      ...(customerName ? { customerName } : {}),
      date,
      ...(dueDate ? { dueDate } : {}),
      packageIds,
      ...(Object.keys(selectedRates).length ? { rates: selectedRates } : {}),
      ...(replacementCtx?.invoiceId ? { replacesInvoiceId: replacementCtx.invoiceId } : {}),
    };
  }, [customerId, customerName, date, dueDate, selected, rates, replacementCtx]);
  const currentBillingPreviewKey = billingPreviewKey(billingInput, selectedPackages.map((pkg) => pkg.id));
  const isBillingPreviewCurrent = Boolean(
    preview
    && preparedBillingInput
    && preparedBillingKey === currentBillingPreviewKey
    && selectedPackages.length === billingInput.packageIds.length
    && preview.lines.length === billingInput.packageIds.length,
  );
  const selectedAmount = useMemo(
    () => selectedPackages.reduce((s, p) => s + Number(rates[p.id] ?? (defaultRate || 0)) * p.billableWeight, 0),
    [selectedPackages, rates, defaultRate],
  );

  const applyDefaultRate = useCallback(() => {
    clearPreparedPreview();
    const r = Number(defaultRate) || 0;
    setRates((prev) => {
      const next = { ...prev };
      for (const p of selectedPackages) next[p.id] = r;
      return next;
    });
  }, [clearPreparedPreview, defaultRate, selectedPackages]);

  const runPreview = useCallback(async () => {
    if (!canReadBilling) return;
    if (selected.size === 0) { toast.error('Selecciona al menos un paquete'); return; }
    if (selectedPackages.length !== selected.size) {
      setSelected(new Set());
      clearPreparedPreview();
      toast.error('La selección cambió de página o filtro. Selecciona nuevamente los paquetes visibles.');
      return;
    }
    setBusy(true);
    clearPreparedPreview();
    const request = billingInput;
    const requestKey = billingPreviewKey(request, selectedPackages.map((pkg) => pkg.id));
    try {
      const p = await logisticsService.billingPreview(request);
      setPreview(p);
      setPreparedBillingInput(request);
      setPreparedBillingKey(requestKey);
      setLastCustomerId(p.customer?.id || '');
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo preparar la factura'));
    } finally {
      setBusy(false);
    }
  }, [canReadBilling, selected, selectedPackages, clearPreparedPreview, billingInput]);

  const sendWhatsApp = useCallback(async () => {
    if (!canSendInvoice) return;
    if (!result || !lastCustomerId) { toast.error('No hay cliente registrado para la factura'); return; }
    try {
      const link = await logisticsService.billingShareInvoice({ invoiceId: result.invoice.id });
      const url = publicLinkUrl(link.path);
      let phone = '';
      try {
        const cust: any = await customersService.getLookupById(lastCustomerId, undefined, 'TRACKING_WHATSAPP');
        phone = String(cust?.phone || '');
      } catch { /* sin teléfono: se abre la lista de chats */ }
      const text = `Hola, te compartimos tu factura ${result.invoice.number} de NovaHub: ${url}`;
      const whatsappUrl = buildCustomerWhatsAppUrl(phone, text);
      if (!whatsappUrl) { toast.error('El cliente no tiene un teléfono E.164 válido para WhatsApp.'); return; }
      window.open(whatsappUrl, '_blank');
      toast.success('Factura lista para enviar por WhatsApp');
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo generar el enlace de la factura'));
    }
  }, [canSendInvoice, result, lastCustomerId]);

  const confirm = useCallback(async () => {
    if (!canBillPackages || !preview || !preparedBillingInput) return;
    if (!isBillingPreviewCurrent) {
      clearPreparedPreview();
      toast.error('La factura cambió desde la vista previa. Prepara nuevamente antes de emitirla.');
      return;
    }
    setConfirming(true);
    const actionToken = beginNotificationAction();
    try {
      const res = await logisticsService.billingConfirm({
        ...preparedBillingInput,
        customerId: preview.customer.id,
        customerName: preview.customer.name,
        packageIds: preview.lines.map((l) => l.packageId),
      });
      setResult(res);
      clearPreparedPreview();
      setSelected(new Set());
      setReplacementCtx(null);
      toast.success(`Factura ${res.invoice.number} emitida por ${res.billedPackages} paquete(s)`);
      void load();
    } catch (error) {
      clearPreparedPreview();
      setSelected(new Set());
      void load(true);
      toast.error(getApiErrorMessage(error, 'No se pudo confirmar la factura'));
    } finally {
      completeNotificationAction(actionToken);
      setConfirming(false);
    }
  }, [canBillPackages, preview, preparedBillingInput, isBillingPreviewCurrent, clearPreparedPreview, load]);

  const reset = useCallback(() => {
    setResult(null);
    clearPreparedPreview();
    setSelected(new Set());
    setRates({});
    setCustomerId('');
    setCustomerName('');
    setDate(today());
    setDueDate('');
  }, [clearPreparedPreview]);

  const deliver = useCallback(async () => {
    if (!canDeliverPackages) return;
    if (deliverSel.size === 0) { toast.error('Selecciona al menos un paquete facturado'); return; }
    setDelivering(true);
    const actionToken = beginNotificationAction();
    try {
      const res = await logisticsService.deliverPackages({ packageIds: [...deliverSel], note: deliverNote || undefined });
      toast.success(`${res.delivered} paquete(s) entregado(s)`);
      setDeliverSel(new Set());
      setDeliverNote('');
      setDeliverable((prev) => prev.filter((p) => !deliverSel.has(p.id)));
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo registrar la entrega'));
    } finally {
      completeNotificationAction(actionToken);
      setDelivering(false);
    }
  }, [canDeliverPackages, deliverSel, deliverNote]);

  const runTrace = useCallback(async (name?: string) => {
    const target = (name ?? traceName).trim();
    if (!target) { toast.error('Ingresa el nombre del cliente'); return; }
    try {
      const res = await logisticsService.billingByCustomer(target);
      setTrace(res);
      setTraceName(target);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo consultar el cliente'));
    }
  }, [traceName]);

  const openReversal = useCallback(async (invoiceId: string) => {
    if (!canReadBilling) return;
    setReversalOpen(true);
    setReversalPreview(null);
    setReversalResult(null);
    setReversalReason('');
    setReversalReasonAttempted(false);
    try {
      setReversalPreview(await logisticsService.billingReversalPreview(invoiceId));
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo preparar la reversión'));
      setReversalOpen(false);
    }
  }, [canReadBilling]);

  const confirmCancel = useCallback(async () => {
    if (!canCancelBilling || !reversalPreview) return;
    if (!reversalReason.trim()) { setReversalReasonAttempted(true); return; }
    setReversalBusy(true);
    const actionToken = beginNotificationAction();
    try {
      const res = await logisticsService.billingCancel({ invoiceId: reversalPreview.invoice.id, reason: reversalReason.trim() });
      setReversalResult(res);
      toast.success(`Venta ${res.reversal.invoiceNumber} anulada; ${res.restoredPackages} paquete(s) disponibles`);
      if (res.reversal.journalReversalPending) {
        toast.info('La reversión contable quedó pendiente y se reintentará cuando Ventas→Contabilidad esté activa.');
      }
      void load();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo anular la venta'));
    } finally {
      completeNotificationAction(actionToken);
      setReversalBusy(false);
    }
  }, [canCancelBilling, reversalPreview, reversalReason, load]);

  const rebillAfterReversal = useCallback(async () => {
    if (!canBillPackages || !reversalResult) return;
    try {
      const replacement = await logisticsService.billingReplacement(reversalResult.reversal.invoiceId);
      const pkgIds = replacement.packages.map((p) => p.id);
      const preRates = Object.fromEntries(replacement.packages.map((p) => [p.id, p.rate]));
      setReplacementCtx({ invoiceId: replacement.originalInvoice.id, customerName: replacement.customer?.name || '', packageIds: pkgIds, rates: preRates });
      clearPreparedPreview();
      setSelected(new Set(pkgIds));
      setRates(preRates);
      setCustomerName(replacement.customer?.name || '');
      setDate(replacement.date ? format(new Date(replacement.date), 'yyyy-MM-dd') : today());
      setDueDate(replacement.dueDate ? format(new Date(replacement.dueDate), 'yyyy-MM-dd') : '');
      setReversalOpen(false);
      setSub('available');
      toast.success('Paquetes precargados: corrige únicamente la tarifa y emite la factura');
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo preparar la refacturación'));
    }
  }, [canBillPackages, reversalResult, clearPreparedPreview]);

  const runCreditNote = useCallback(async () => {
    if (!canIssueCreditNote || !reversalPreview) return;
    setCreditNoteBusy(true);
    const actionToken = beginNotificationAction();
    try {
      const res = await logisticsService.billingCreditNote({ invoiceId: reversalPreview.invoice.id, reason: reversalReason.trim() || undefined });
      toast.success(`Nota de crédito ${res.creditNote.number} emitida (${res.packages.length} paquete(s))`);
      setReversalOpen(false);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'La nota de crédito requiere el flujo del módulo de Ventas'));
    } finally {
      completeNotificationAction(actionToken);
      setCreditNoteBusy(false);
    }
  }, [canIssueCreditNote, reversalPreview, reversalReason]);

  const summary = data?.summary;
  const customerOptions = useMemo(() => customers.map((customer) => ({
    label: getCustomerDisplayName(customer),
    value: customer.id,
    description: getCustomerPickerDescription(customer) || 'Cliente registrado',
  })), [customers]);
  const handleCustomerChange = useCallback((id: string) => {
    const customer = customers.find((item) => item.id === id);
    clearPreparedPreview();
    setCustomerId(id);
    setCustomerName(customer?.name || '');
    setSearch(customer?.name || '');
    setPage(1);
    setSelected(new Set());
  }, [clearPreparedPreview, customers]);

  const exportBilling = async (format: 'pdf' | 'xlsx', paperFormat: PdfDownloadFormat = 'letter') => {
    if (!canPerform('TRACKING_BILLING', 'export')) return;
    try {
      const response = await logisticsService.billingAvailable({ page: 1, pageSize: 5000, search: search || undefined, report: true, export: true });
      const rows = (response.items || []).map((pkg) => ({ Tracking: pkg.trackingCode || '—', Cliente: pkg.customerName || pkg.subagencyName || '—', 'Item / producto': (pkg as any).skuName || (pkg as any).item || '—', Bodega: pkg.warehouseValue || pkg.warehouseName || '—', 'Peso factura': pkg.supplierWeight ?? '—', 'Peso real': pkg.physicalWeight ?? '—', 'Peso cobrable': pkg.billableWeight ?? '—', Estado: (pkg as any).saleStatus || 'Disponible', Recibido: formatDate(pkg.receivedAt) || '—' }));
      if (format === 'xlsx') createReportWorkbook({ fileName: buildDatedDownloadFileName(['reporte_tracking_facturacion'], 'xlsx'), sheets: [{ name: 'Por facturar', rows }], filters: { Búsqueda: search || '—' } });
      else await generateConfiguredReportSectionsPDF({ targetKey: 'tracking.billing', title: 'Paquetes disponibles para facturar', tenantName: user?.tenantName || 'Mi Empresa', tenantLogo: user?.sessionBranding?.logo || null, sections: [{ id: 'billing', title: 'Paquetes disponibles para facturar', headers: Object.keys(rows[0] || { Mensaje: 'Sin registros para el alcance seleccionado' }), rows: rows.length ? rows.map((row) => Object.values(row) as Array<string | number>) : [['Sin registros para el alcance seleccionado']] }], format: paperFormat, fileName: buildDatedDownloadFileName(['reporte_tracking_facturacion'], 'pdf') });
      toast.success(`${format === 'pdf' ? 'PDF' : 'Excel'} exportado correctamente`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo exportar paquetes disponibles'));
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><BadgeDollarSign className="size-5" /></div>
          <div>
            <h1 className="nh-module-title">Disponibles para facturar y venta</h1>
            <p className="text-xs text-muted-foreground">Factura al cliente con el módulo de Ventas y registra la entrega.</p>
          </div>
        </div>
        <div className="flex overflow-hidden rounded-xl border border-border/60">
          {([
            { id: 'available', label: 'Por facturar' },
            { id: 'delivery', label: 'Entrega' },
            { id: 'traceability', label: 'Trazabilidad' },
          ] as Array<{ id: SubView; label: string }>).map((t) => (
            <button
              key={t.id}
              onClick={() => setSub(t.id)}
              className={`px-3 py-2 text-xs font-black uppercase tracking-widest ${sub === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {canPerform('TRACKING_BILLING', 'export') && <ExportMenu onPdf={(paperFormat) => void exportBilling('pdf', paperFormat)} onExcel={() => void exportBilling('xlsx')} pdfDescription="Reporte configurado de facturación" excelDescription="Todos los paquetes disponibles" />}
      </div>

      {alerts && alerts.alerts.length > 0 && (
        <Card className="rounded-2xl border-amber-300 bg-amber-50 p-4 shadow-sm dark:bg-amber-950/20">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <div className="text-xs">
              <p className="font-black text-amber-700 dark:text-amber-400">
                {alerts.alerts.length} paquete(s) sin facturar hace más de {alerts.notifyUnbilledAfterDays} días
              </p>
              <p className="mt-1 text-amber-700/80 dark:text-amber-400/80">
                {alerts.alerts.slice(0, 4).map((a) => `${a.trackingCode} (${a.customerName || 'sin cliente'}, ${a.daysPending}d)`).join(' · ')}
                {alerts.alerts.length > 4 ? ' · …' : ''}
              </p>
            </div>
          </div>
        </Card>
      )}

      {sub === 'available' && (
        <>
          <Card className="rounded-2xl border-primary/20 bg-gradient-to-br from-primary/5 to-transparent p-4 shadow-sm">
            <div className="flex flex-wrap items-end gap-3">
              <div className="relative min-w-56 flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input placeholder="Buscar por cliente, tracking, bodega…" value={search} onChange={(e) => { clearPreparedPreview(); setSelected(new Set()); setSearch(e.target.value); setPage(1); }} className="rounded-xl pl-9" />
              </div>
              <select value={pageSize} onChange={(e) => { clearPreparedPreview(); setSelected(new Set()); setPageSize(Number(e.target.value)); setPage(1); }} className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-semibold">
                {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} por página</option>)}
              </select>
              <Badge variant="outline" className="rounded-lg text-[11px]">
                {summary ? `${summary.packages} paquetes · ${summary.billableWeight.toFixed(2)} lb` : ''}
              </Badge>
            </div>
          </Card>

          <Card className="overflow-hidden rounded-2xl border-border/60 shadow-sm" data-tour="log-billing-table">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  <TableHead className="text-[10px] font-black uppercase tracking-widest">Tracking</TableHead>
                  <TableHead className="text-[10px] font-black uppercase tracking-widest">Cliente</TableHead>
                  <TableHead className="text-[10px] font-black uppercase tracking-widest">Item / producto</TableHead>
                  <TableHead className="text-[10px] font-black uppercase tracking-widest">Bodega</TableHead>
                  <TableHead className="text-right text-[10px] font-black uppercase tracking-widest">Peso factura</TableHead>
                  <TableHead className="text-right text-[10px] font-black uppercase tracking-widest">Peso real</TableHead>
                  <TableHead className="text-right text-[10px] font-black uppercase tracking-widest">Peso cobrable</TableHead>
                  <TableHead className="text-[10px] font-black uppercase tracking-widest">Tarifa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={9} className="py-10 text-center text-xs text-muted-foreground">Cargando…</TableCell></TableRow>
                ) : (data?.items.length ?? 0) === 0 ? (
                  <TableRow><TableCell colSpan={9} className="py-10 text-center">
                    <PackageSearch className="mx-auto size-8 text-muted-foreground/40" />
                    <p className="mt-2 text-sm font-bold">Sin paquetes por facturar</p>
                    <p className="text-xs text-muted-foreground">Los paquetes que pasaron compra y no fueron facturados aparecen aquí.</p>
                  </TableCell></TableRow>
                ) : data!.items.map((p) => (
                  <TableRow key={p.id} className={selected.has(p.id) ? 'bg-primary/5' : ''}>
                    <TableCell>
                      <input type="checkbox" aria-label={`Seleccionar ${p.trackingCode}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="size-4 accent-primary" />
                    </TableCell>
                    <TableCell className="font-mono text-xs font-bold text-primary">{p.trackingCode}</TableCell>
                    <TableCell className="text-xs font-semibold">{p.customerName || p.subagencyName || '—'}</TableCell>
                    <TableCell className="text-xs">{p.skuName || p.sku || '—'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.warehouseValue || p.warehouseName || '—'}</TableCell>
                    <TableCell className="text-right text-xs">{p.supplierWeight ?? '—'} {p.supplierWeight != null ? p.weightUnit : ''}</TableCell>
                    <TableCell className="text-right text-xs">{p.physicalWeight} {p.weightUnit}</TableCell>
                    <TableCell className="text-right text-xs font-black">{p.billableWeight} {p.weightUnit}</TableCell>
                    <TableCell>
                      <Input
                        type="number" min={0} step="0.01"
                        value={rates[p.id] ?? (p.salePrice ?? 0)}
                        onChange={(e) => { clearPreparedPreview(); setRates((prev) => ({ ...prev, [p.id]: Number(e.target.value) })); }}
                        className="h-8 w-24 rounded-lg text-right text-xs" currencyPrecision />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {data && data.total > pageSize && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Página {data.page} de {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="rounded-lg" disabled={data.page <= 1} onClick={() => { clearPreparedPreview(); setSelected(new Set()); setPage((p) => p - 1); }}>Anterior</Button>
                <Button variant="outline" size="sm" className="rounded-lg" disabled={data.page * data.pageSize >= data.total} onClick={() => { clearPreparedPreview(); setSelected(new Set()); setPage((p) => p + 1); }}>Siguiente</Button>
              </div>
            </div>
          )}

          <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm" data-tour="log-billing-form">
            <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
              <FileText className="size-4 text-primary" /> Nueva factura · {selectedPackages.length} paquete(s) · {selectedWeight.toFixed(2)} lb · ${selectedAmount.toFixed(getCurrencyDecimalPlaces())}
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Cliente / agencia</label>
                <Combobox value={customerId || customerName} onChange={(value) => {
                  clearPreparedPreview();
                  const customer = customers.find((item) => item.id === value);
                  if (customer) handleCustomerChange(value);
                  else { setCustomerId(''); setCustomerName(value); setSearch(value); setPage(1); setSelected(new Set()); }
                }} options={customerOptions} placeholder="Buscar cliente…" searchPlaceholder="Buscar cliente por nombre o código…" emptyMessage="No se encontró; puedes buscar por tracking." allowCustomValue className="h-10 rounded-xl text-xs" contentClassName="min-w-[320px]" />
                {customerId && <p className="mt-1 text-[10px] font-semibold text-emerald-600">Paquetes del cliente cargados en la tabla</p>}
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fecha</label>
                <Input type="date" value={date} onChange={(e) => { clearPreparedPreview(); setDate(e.target.value); }} className="rounded-xl text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Vence</label>
                <Input type="date" value={dueDate} onChange={(e) => { clearPreparedPreview(); setDueDate(e.target.value); }} className="rounded-xl text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Tarifa por libra</label>
                <div className="flex gap-1">
                  <Input type="number" min={0} step="0.01" value={defaultRate} onChange={(e) => { clearPreparedPreview(); setDefaultRate(e.target.value); }} className="rounded-xl text-xs" currencyPrecision />
                  <Button variant="outline" size="sm" className="rounded-lg text-xs" onClick={applyDefaultRate} disabled={selectedPackages.length === 0}>Aplicar</Button>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {canReadBilling && <Button className="rounded-xl text-xs" onClick={runPreview} disabled={busy || selected.size === 0}>
                <FileText className="size-4" /> {busy ? 'Preparando…' : 'Preparar factura'}
              </Button>}
              <Button variant="outline" className="rounded-xl text-xs" onClick={() => { clearPreparedPreview(); setSelected(new Set()); }} disabled={selected.size === 0}>Limpiar selección</Button>
            </div>
          </Card>

          {isBillingPreviewCurrent && preview && (
            <Card className="rounded-2xl border-primary/30 bg-primary/5 p-4 shadow-sm" data-tour="log-billing-preview">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-primary"><CheckCircle2 className="size-4" /> Resumen de factura</h3>
                <Badge variant="outline" className="rounded-lg text-[11px]">Cliente: {preview.customer.name}</Badge>
              </div>
              <div className="mt-3 space-y-1 text-xs">
                {preview.lines.map((l) => (
                  <div key={l.packageId} className="flex items-center justify-between gap-2 rounded-lg bg-background/60 px-2 py-1">
                    <span className="font-mono font-bold text-primary">{l.trackingCode}</span>
                    <span className="text-muted-foreground">{l.billableWeight} lb × ${l.rate.toFixed(2)}</span>
                    <span className="font-black">${l.amount.toFixed(getCurrencyDecimalPlaces())}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-border/50 pt-2 font-black">
                  <span>Total</span>
                  <span className="text-primary">${preview.totalAmount.toFixed(getCurrencyDecimalPlaces())}</span>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {canBillPackages && <Button className="rounded-xl text-xs" onClick={confirm} disabled={confirming || !isBillingPreviewCurrent} data-tour="log-billing-confirm">
                  {confirming ? 'Confirmando…' : `Emitir factura (${preview.packageCount})`}
                </Button>}
                <Button variant="outline" className="rounded-xl text-xs" onClick={reset}>Nueva factura</Button>
              </div>
            </Card>
          )}

          {result && (
            <Card className="rounded-2xl border-emerald-300 bg-emerald-50 p-4 shadow-sm dark:bg-emerald-950/20">
              <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-600"><CheckCircle2 className="size-4" /> Factura emitida</h3>
              <p className="mt-2 text-sm">
                Factura <b>{result.invoice.number}</b> por <b>${Number(result.invoice.total || 0).toFixed(getCurrencyDecimalPlaces())}</b> con <b>{result.billedPackages}</b> paquete(s). Usa la pestaña <b>Entrega</b> para registrar la salida.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {canSendInvoice && <Button className="rounded-xl text-xs" onClick={() => void sendWhatsApp()} disabled={!lastCustomerId}>
                  <MessageCircle className="size-4" /> Enviar factura por WhatsApp
                </Button>}
                <Button variant="outline" className="rounded-xl text-xs" onClick={reset}>Nueva factura</Button>
              </div>
            </Card>
          )}
        </>
      )}

      {sub === 'delivery' && (
        <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm" data-tour="log-billing-deliver">
          <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
            <Truck className="size-4 text-primary" /> Paquetes facturados por entregar · {deliverable.length}
          </h3>
          {deliverable.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">No hay paquetes facturados pendientes de entrega.</p>
          ) : (
            <>
              <div className="mt-3 max-h-96 overflow-y-auto rounded-xl border border-border/50">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      {canDeliverPackages && <TableHead className="w-10"></TableHead>}
                      <TableHead className="text-[10px] font-black uppercase tracking-widest">Tracking</TableHead>
                      <TableHead className="text-[10px] font-black uppercase tracking-widest">Cliente</TableHead>
                      <TableHead className="text-right text-[10px] font-black uppercase tracking-widest">Importe</TableHead>
                      <TableHead className="text-[10px] font-black uppercase tracking-widest">Factura</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deliverable.map((p) => (
                      <TableRow key={p.id} className={deliverSel.has(p.id) ? 'bg-primary/5' : ''}>
                        {canDeliverPackages && <TableCell>
                          <input type="checkbox" aria-label={`Entregar ${p.trackingCode}`} checked={deliverSel.has(p.id)} onChange={() => toggleDeliver(p.id)} className="size-4 accent-primary" />
                        </TableCell>}
                        <TableCell className="font-mono text-xs font-bold text-primary">{p.trackingCode}</TableCell>
                        <TableCell className="text-xs font-semibold">{p.customerName || '—'}</TableCell>
                        <TableCell className="text-right text-xs font-black">${(p.saleAmount ?? 0).toFixed(getCurrencyDecimalPlaces())}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{p.saleInvoiceNumber || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {canDeliverPackages && <Input value={deliverNote} onChange={(e) => setDeliverNote(e.target.value)} placeholder="Observación de entrega (opcional)" className="max-w-sm rounded-xl text-xs" />}
                {canDeliverPackages && <Button className="rounded-xl text-xs" onClick={deliver} disabled={delivering || deliverSel.size === 0}>
                  <PackageCheck className="size-4" /> {delivering ? 'Entregando…' : `Entregar (${deliverSel.size})`}
                </Button>}
              </div>
            </>
          )}
        </Card>
      )}

      {sub === 'traceability' && (
        <Card className="rounded-2xl border-border/60 bg-card p-4 shadow-sm">
          <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground">
            <PackageSearch className="size-4 text-primary" /> Trazabilidad por cliente
          </h3>
          <div className="mt-3 flex max-w-md gap-2">
            <Input value={traceName} onChange={(e) => setTraceName(e.target.value)} placeholder="Nombre del cliente, ej. Andrea Rosales" className="rounded-xl text-xs" onKeyDown={(e) => { if (e.key === 'Enter') runTrace(); }} />
            <Button className="rounded-xl text-xs" onClick={() => runTrace()}><Search className="size-4" /> Consultar</Button>
          </div>
          {trace && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {([
                { key: 'available', label: 'Disponibles', tone: 'text-sky-500' },
                { key: 'billed', label: 'Facturados', tone: 'text-violet-500' },
                { key: 'delivered', label: 'Entregados', tone: 'text-emerald-500' },
              ] as const).map((g) => (
                <div key={g.key} className="rounded-xl border border-border/50 bg-muted/20 p-3">
                  <p className={`text-[10px] font-black uppercase tracking-widest ${g.tone}`}>{g.label} · {trace[g.key].length}</p>
                  <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                    {trace[g.key].length === 0 && <p className="text-xs text-muted-foreground">Sin registros.</p>}
                    {trace[g.key].map((p) => (
                      <div key={p.id} className="rounded-lg bg-background/70 px-2 py-1 text-[11px]">
                        <span className="font-mono font-bold text-primary">{p.trackingCode}</span>
                        <span className="text-muted-foreground"> · {p.saleInvoiceNumber || '—'}</span>
                        <div className="text-[10px] text-muted-foreground">
                          {p.billableWeight} lb{p.saleAmount != null ? ` · $${p.saleAmount.toFixed(getCurrencyDecimalPlaces())}` : ''}{p.deliveredAt ? ` · ${formatDate(p.deliveredAt)}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {trace && trace.billed.length > 0 && (
            <div className="mt-4 rounded-xl border border-border/50 bg-muted/20 p-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Facturas facturadas — reversión / nota de crédito
              </p>
              <div className="mt-2 space-y-1.5">
                {[...new Set(trace.billed.map((p) => p.saleInvoiceId).filter((id): id is string => Boolean(id)))].map((invoiceId) => {
                  const pkgs = trace.billed.filter((p) => p.saleInvoiceId === invoiceId);
                  return (
                    <div key={invoiceId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background/70 px-2 py-1.5 text-[11px]">
                      <span className="font-black text-primary">{firstReadable(pkgs[0]?.saleInvoiceNumber, invoiceId)}</span>
                      <span className="text-muted-foreground">{pkgs.length} paquete(s) · ${pkgs.reduce((s, p) => s + (p.saleAmount ?? 0), 0).toFixed(getCurrencyDecimalPlaces())}</span>
                      <div className="flex gap-1">
                        {canCancelBilling && <Button variant="outline" size="sm" className="h-7 rounded-lg text-[10px]" onClick={() => openReversal(invoiceId)}>
                          <RotateCcw className="size-3" /> Anular / Reversar
                        </Button>}
                        {canIssueCreditNote && <Button variant="outline" size="sm" className="h-7 rounded-lg text-[10px]" onClick={() => openReversal(invoiceId)}>
                          <FileText className="size-3" /> Nota de crédito
                        </Button>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      )}

      {reversalOpen && (
        <Sheet open={reversalOpen} onOpenChange={setReversalOpen}>
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2"><RotateCcw className="size-5 text-primary" /> Reversión de venta</SheetTitle>
              <SheetDescription>Reutiliza el proceso existente del ERP (anulación + reversión contable). El historial es inmutable.</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 py-4">
              {reversalResult ? (
                <Card className="rounded-2xl border-emerald-300 bg-emerald-50 p-4 shadow-sm dark:bg-emerald-950/20">
                  <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-emerald-600"><CheckCircle2 className="size-4" /> Venta anulada</h3>
                  <p className="mt-2 text-sm">
                    Factura <b>{reversalResult.reversal.invoiceNumber}</b> anulada por <b>{reversalResult.reversal.reversedBy || 'usuario'}</b>.
                    {reversalResult.restoredPackages} paquete(s) vuelven a <b>Disponibles para facturar</b>. El historial de la factura original se conserva.
                  </p>
                  {canBillPackages && <Button className="mt-3 rounded-xl text-xs" onClick={rebillAfterReversal}>
                    <PackageCheck className="size-4" /> Corregir y volver a facturar
                  </Button>}
                </Card>
              ) : reversalPreview ? (
                <>
                  {reversalPreview.requiresAuthorizedFlow && (
                    <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950/20 dark:text-amber-400">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Hay paquetes entregados: la reversión simple no está permitida; se requiere un flujo administrativo autorizado.
                    </p>
                  )}
                  <div className="rounded-2xl border border-border/50 bg-muted/20 p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-black">{reversalPreview.invoice.number}</p>
                      <Badge variant="outline" className="rounded-lg text-[10px]">{reversalPreview.invoice.status}</Badge>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div><p className="text-[10px] font-black uppercase text-muted-foreground">Total</p><p className="font-black">${reversalPreview.invoice.total.toFixed(getCurrencyDecimalPlaces())}</p></div>
                      <div><p className="text-[10px] font-black uppercase text-muted-foreground">Pagado</p><p className="font-black">${reversalPreview.invoice.amountPaid.toFixed(getCurrencyDecimalPlaces())}</p></div>
                      <div><p className="text-[10px] font-black uppercase text-muted-foreground">Saldo CxC</p><p className="font-black">${reversalPreview.invoice.balance.toFixed(getCurrencyDecimalPlaces())}</p></div>
                    </div>
                    <div className="mt-2 space-y-1">
                      {reversalPreview.packages.map((p) => (
                        <div key={p.id} className="flex items-center justify-between rounded-lg bg-background/60 px-2 py-1 text-[11px]">
                          <span className="font-mono font-bold text-primary">{p.trackingCode}</span>
                          <span className="text-muted-foreground">{p.billableWeight} lb · ${(p.saleAmount ?? 0).toFixed(getCurrencyDecimalPlaces())}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <RequiredReasonField id="tracking-billing-cancel-reason" label="Razón de la anulación" value={reversalReason} onChange={setReversalReason} attempted={reversalReasonAttempted} placeholder="Ej.: tarifa incorrecta en la factura" />
                </>
              ) : (
                <p className="py-6 text-center text-xs text-muted-foreground">Cargando…</p>
              )}
            </div>
            {!reversalResult && reversalPreview && (
              <SheetFooter className="flex-row justify-end gap-2 border-t border-border/50 px-5 py-3">
                {canIssueCreditNote && <Button type="button" variant="outline" className="rounded-xl text-xs" onClick={runCreditNote} disabled={creditNoteBusy || !reversalPreview.invoice}>
                  <FileText className="size-4" /> {creditNoteBusy ? 'Generando…' : 'Nota de crédito'}
                </Button>}
                {canCancelBilling && <Button type="button" className="rounded-xl text-xs" onClick={confirmCancel} disabled={reversalBusy || !reversalPreview.reversable}>
                  {reversalBusy ? 'Anulando…' : 'Anular y reversar'}
                </Button>}
              </SheetFooter>
            )}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
