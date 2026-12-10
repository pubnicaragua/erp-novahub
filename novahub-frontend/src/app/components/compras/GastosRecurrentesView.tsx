import { formatDateOnly } from '../../utils/dateFormat';
import { useMemo, useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus, Eye, Pencil, RotateCcw, TrendingDown, Clock, Ban, ChevronLeft, PlayCircle, PauseCircle } from 'lucide-react';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Combobox } from '../ui/Combobox';
import { recurringExpensesService } from '../../services/compras.service';
import type { RecurringExpenseSummary } from '../../services/compras.service';
import type { RecurringExpense, Supplier } from '../../types';
import type { SalesPaginationControls } from '../../types';
import { EditableDataTable, ColumnDef } from '../ui/EditableDataTable';
import { ViewLayoutSelect } from '../ui/ViewLayoutSelect';
import { toast } from '@/app/services/toast';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { RequiredReasonField } from '../ui/RequiredReasonField';
import { cn } from '../ui/utils';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { PurchaseKpiCard } from './PurchaseKpiCard';
import { KpiSummaryNotice } from '../ui/KpiSummaryNotice';
import { PurchaseViewTutorial } from './PurchaseViewTutorial';
import { SalesListToolbar } from '../ventas/SalesListToolbar';
import { CurrencyValuationAmount } from '../ui/CurrencyValuation';
import { PdfDownloadButton } from '../ui/PdfDownloadButton';
import type { PdfDownloadFormat, PdfExportScope } from '../../utils/pdfDownloadFormats';
import { generatePurchaseListPDF, generatePurchaseRecordPDF } from '../../utils/purchaseExports';
import { SalesDocumentDetailSheet } from '../ventas/SalesDocumentDetailSheet';
import { CurrencySelector } from '../ui/CurrencySelector';
import { equivalentInOtherCurrency, formatCurrencyAmount, summarizeAmountsByCurrency } from '../../utils/currency';
import { formatDecimalInput, normalizeDecimalInput } from '../../utils/decimalInput';
import { fetchAllPaginatedRows } from '../../utils/export-utils';
import { createReportWorkbook } from '../../utils/reportWorkbook';
import { contabilidadService } from '../../services/contabilidad.service';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { getMonthlyRecurrenceFactor, RecurrenceScheduleFields, recurrenceFrequencyOptions } from '../ui/RecurrenceScheduleFields';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';
import {
  ExpenseVatFields,
  calculateAddedVat,
  calculateIncludedVat,
  getExpenseEntryAmount,
  getExpenseTaxBreakdown,
  resolveExpenseTaxMode,
  type ExpenseTaxMode,
} from './ExpenseVatFields';

interface ExpenseCategoryOption { id: string; name: string; isActive?: boolean; }
interface Props { data: RecurringExpense[]; summaryData?: RecurringExpenseSummary; summaryLoading?: boolean; summaryError?: boolean; loading: boolean; onRefresh: () => void; supplierCatalog?: Supplier[]; expenseCategoryCatalog?: ExpenseCategoryOption[]; accountCatalog?: any[]; accountCatalogLoading?: boolean; canCreateCategoryInline?: boolean; pagination?: SalesPaginationControls; onSearchChange?: (value: string) => void; }

const standardExpenseCategories = [
  { value: 'OPERATIVO', label: 'Operativo' },
  { value: 'ADMINISTRATIVO', label: 'Administrativo' },
  { value: 'VENTAS', label: 'Ventas / Marketing' },
  { value: 'FINANCIERO', label: 'Financiero' },
  { value: 'OTRO', label: 'Otro' },
];

const freqOpts = recurrenceFrequencyOptions;
const freqMap: Record<string,string> = Object.fromEntries(freqOpts.flatMap((option) => [[option.value, option.label], [option.value.toLowerCase(), option.label]]));
const statusOpts = [
  { label: 'Activo',     value: 'ACTIVE',    color: 'bg-primary/10 text-primary' },
  { label: 'Pausado',    value: 'PAUSED',    color: 'bg-primary/10 text-primary' },
  { label: 'Anulado',    value: 'CANCELLED', color: 'bg-primary/10 text-primary' },
];

export function GastosRecurrentesView({ data, summaryData, summaryLoading, summaryError, loading, onRefresh, supplierCatalog = [], expenseCategoryCatalog = [], accountCatalog = [], accountCatalogLoading = false, canCreateCategoryInline = false, pagination, onSearchChange }: Props) {
  const { canPerform, user } = useAuth();
  const queryClient = useQueryClient();
  const { exchangeRate: globalRate, displayCurrency, displayCurrencyLabel, baseCurrency, displayMode, valuationMode, valuationModeSuffix, formatConvertedAmount, formatCurrentAmount, formatExplicitAmount, convertAmount, convertCurrentAmount, convertDisplayAmount } = useCurrency();
  const [searchTerm, setSearchTerm] = useState('');
  const [layoutMode, setLayoutMode] = useState<'table' | 'cards'>('table');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED'>('ALL');
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonAttempted, setCancelReasonAttempted] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [localDoc, setLocalDoc] = useState<Partial<RecurringExpense> | null>(null);
  const [detailExpense, setDetailExpense] = useState<RecurringExpense | null>(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ code: '', name: '', accountId: '', description: '' });
  const canCreateExpenseCategory = canPerform('ACCOUNTING_EXPENSE_CATEGORIES', 'create');
  const expenseCategoryAccounts = useMemo(() => {
    const flat: any[] = [];
    const visit = (accounts: any[]) => accounts.forEach((account) => {
      if (!account || typeof account !== 'object') return;
      const { children, ...row } = account;
      flat.push(row);
      if (Array.isArray(children)) visit(children);
    });
    visit(accountCatalog);
    return flat.filter((account) => account.isActive !== false && account.acceptsPostings !== false);
  }, [accountCatalog]);

  useEffect(() => {
    setSuppliers(supplierCatalog);
  }, [supplierCatalog]);

  const openEditor = (id: string | null) => {
    setEditingId(id);
    if (id === 'NEW') {
      setLocalDoc({
        description: '',
        frequency: 'MONTHLY',
        startDate: new Date().toISOString(),
        amount: 0,
        taxAmount: 0,
        taxMode: 'NONE',
        currency: displayCurrency,
        // Misma regla que el selector de moneda: en la moneda base la tasa es 1.
        exchangeRate: displayCurrency === baseCurrency ? 1 : globalRate,
        status: 'active',
        category: 'OPERATIVO',
        expenseCategoryId: null,
      });
    } else if (id) {
      const found = data.find(x => x.id === id);
      if (!found) {
        setLocalDoc(null);
      } else {
        const mode = resolveExpenseTaxMode(Number(found.amount || 0), Number(found.taxAmount || 0), found.taxMode);
        setLocalDoc({
          ...JSON.parse(JSON.stringify(found)),
          amount: getExpenseEntryAmount(Number(found.amount || 0), Number(found.taxAmount || 0), mode),
          taxMode: mode,
        });
      }
    } else {
      setLocalDoc(null);
    }
  };

  const filtered = data.filter(e => {
    const status = String(e.status || '').toUpperCase();
    if (statusFilter !== 'ALL' && status !== statusFilter) return false;
    return (e.description||'').toLowerCase().includes(searchTerm.toLowerCase());
  });
  const hasRecurringSummary = Boolean(summaryData && !summaryLoading && !summaryError);
  const recurringSummaryGroups = summaryData?.groups || [];
  const filteredRecurringSummaryGroups = recurringSummaryGroups.filter((group) => statusFilter === 'ALL' || group.status === statusFilter);
  const recurringStatusCounts = Object.fromEntries(
    Object.entries(summaryData?.statusCounts || {}).map(([status, count]) => [status.toUpperCase(), Number(count || 0)]),
  );

  const handleExportListPdf = async (format: PdfDownloadFormat, scope: PdfExportScope = 'page') => {
    const exportToastId = toast.loading('Generando reporte de gastos recurrentes...');
    try {
      const allRows = scope === 'all'
        ? await fetchAllPaginatedRows<RecurringExpense>((page, pageSize) => recurringExpensesService.getAll({ page, pageSize, search: searchTerm.trim() || undefined, report: true, export: true, light: true }))
        : data;
      const exportRows = allRows.filter((expense) => {
        const status = String(expense.status || '').toUpperCase();
        if (statusFilter !== 'ALL' && status !== statusFilter) return false;
        return (expense.description || '').toLowerCase().includes(searchTerm.toLowerCase());
      });
      await generatePurchaseListPDF({
        title: 'Gastos recurrentes',
        rows: exportRows,
        subtitle: [`Búsqueda: ${searchTerm || 'Todas'}`, `Estado: ${statusFilter}`].join(' · '),
        tenantName: user?.tenantName || '',
        tenantLogo: user?.sessionBranding?.logo || null,
        format,
        targetKey: 'compras.recurring-expense',
        columns: [
          { label: 'Descripción', value: (row) => row.description || '—' },
          { label: 'Monto', align: 'right', value: (row) => formatConvertedAmount(Number(row.amount || 0), row.currency || displayCurrency, row.exchangeRate) },
          { label: 'Frecuencia', align: 'center', value: (row) => freqMap[String(row.frequency || '').toLowerCase()] || row.frequency || '—' },
          { label: 'Inicio', value: (row) => row.startDate ? formatDateOnly(row.startDate) : '—' },
          { label: 'Estado', align: 'center', value: (row) => statusOpts.find((option) => option.value === String(row.status || '').toUpperCase())?.label || row.status || '—' },
        ],
      });
      toast.success('Previsualización abierta. Descarga o imprime el PDF desde el visor del navegador.', { id: exportToastId });
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo generar el reporte', { id: exportToastId });
    }
  };

  const handleExportExcel = async () => {
    try {
      const allRows = await fetchAllPaginatedRows<RecurringExpense>((page, pageSize) => recurringExpensesService.getAll({ page, pageSize, search: searchTerm.trim() || undefined, report: true, export: true, light: true }));
      const exportRows = allRows.filter((expense) => {
        const status = String(expense.status || '').toUpperCase();
        if (statusFilter !== 'ALL' && status !== statusFilter) return false;
        return (expense.description || '').toLowerCase().includes(searchTerm.toLowerCase());
      });
      createReportWorkbook({
        fileName: 'gastos_recurrentes.xlsx',
        sheets: [{ name: 'Registros', rows: exportRows.map(row => ({ Descripcion: row.description || '—', Monto: convertDisplayAmount(Number(row.amount || 0), row.currency || displayCurrency, row.exchangeRate), Moneda: displayMode === 'ORIGINAL' ? (row.currency || displayCurrency) : displayCurrency, Frecuencia: freqMap[String(row.frequency || '').toLowerCase()] || row.frequency || '—', Inicio: row.startDate || '—', Estado: row.status || '—' })) }],
        filters: { Búsqueda: searchTerm || 'Todas', Estado: statusFilter, Moneda: displayMode === 'ORIGINAL' ? 'Original por operación' : displayCurrencyLabel },
      });
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo generar el Excel de gastos recurrentes');
    }
  };

  const handleDownloadRecurringPdf = async (expense: RecurringExpense, format: PdfDownloadFormat) => {
    const exportToastId = toast.loading('Generando PDF del gasto recurrente...');
    try {
      await generatePurchaseRecordPDF({
        tenantName: user?.tenantName || '',
        tenantLogo: user?.sessionBranding?.logo || null,
        format,
        targetKey: 'compras.recurring-expense',
        document: {
          title: 'Gasto recurrente',
          number: String(expense.id),
          status: statusOpts.find((option) => option.value === String(expense.status || '').toUpperCase())?.label || expense.status,
          supplier: expense.supplier?.name || 'Sin proveedor',
          fields: [
            { label: 'Frecuencia', value: freqMap[String(expense.frequency || '').toLowerCase()] || expense.frequency || '—' },
            { label: 'Inicio', value: expense.startDate ? formatDateOnly(expense.startDate) : '—' },
            { label: 'Fin', value: expense.endDate ? formatDateOnly(expense.endDate) : 'Sin fecha de fin' },
            { label: 'Categoría', value: expense.category || '—' },
          ],
          totals: [
            { label: 'Subtotal', value: formatConvertedAmount(Number(expense.amount || 0), expense.currency || displayCurrency, expense.exchangeRate) },
            { label: 'Impuestos', value: formatConvertedAmount(0, expense.currency || displayCurrency, expense.exchangeRate) },
            { label: 'Descuento', value: formatConvertedAmount(0, expense.currency || displayCurrency, expense.exchangeRate) },
          ],
          total: formatConvertedAmount(Number(expense.amount || 0), expense.currency || displayCurrency, expense.exchangeRate),
          totalLabel: 'Monto periódico',
        },
      });
      toast.success('Previsualización abierta. Descarga o imprime el PDF desde el visor del navegador.', { id: exportToastId });
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo generar el PDF', { id: exportToastId });
    }
  };

  const columns: ColumnDef<RecurringExpense>[] = [
    { key: 'description', header: 'Descripción' },

    { key: 'amount',      header: 'Monto',       width: '130px',
      render: (val, row) => (
        <CurrencyValuationAmount amount={Number(val || 0)} sourceCurrency={row.currency} sourceExchangeRate={row.exchangeRate} className="font-black text-rose-500" />
      ) },
    { key: 'frequency',   header: 'Frecuencia',  width: '120px', type: 'select', options: freqOpts,
      render: (val) => <Badge variant="outline" className="text-[9px] uppercase bg-blue-500/10 text-blue-500 border-none">{freqMap[(val||'').toLowerCase()]||val}</Badge> },

    { key: 'startDate',   header: 'Inicio',      width: '110px',
      render: (val) => <span className="text-xs text-muted-foreground">{val ? new Date(val).toLocaleDateString() : '-'}</span> },
    { key: 'status',      header: 'Estado',      width: '110px',
      render: (val) => { const o = statusOpts.find(x => x.value === (val||'').toUpperCase()); return <Badge variant="outline" className={cn('text-[9px] font-black uppercase px-2 py-0.5 border-none', o?.color||'bg-muted/20 text-muted-foreground')}>{o?.label||val}</Badge>; } },
  ];

  const handleUpdate = async (id: string | number, updates: Partial<RecurringExpense>) => {
    const current = data.find((expense) => String(expense.id) === String(id));
    if (!current || String((current as any).originModule || 'PURCHASES_EXPENSES_REC') !== 'PURCHASES_EXPENSES_REC'
      || !canPerform('PURCHASES_EXPENSES_REC', 'read') || !canPerform('PURCHASES_EXPENSES_REC', 'edit')) return;
    const updateToastId = toast.loading('Guardando cambios en el gasto recurrente...');
    try {
      const payload = { ...updates };
      if (String(updates.frequency || '').toUpperCase() === 'CUSTOM_DAYS' && !payload.intervalDays && !current.intervalDays) payload.intervalDays = 7;
      await recurringExpensesService.update(id as string, payload);
      toast.success('Actualizado', { id: updateToastId });
      onRefresh();
    }
    catch (e: any) { toast.error(e?.response?.data?.message || e?.message || 'Error al actualizar', { id: updateToastId }); throw new Error('Update failed', { cause: e }); }
  };

  const handleStatusAction = async (row: RecurringExpense) => {
    if (String((row as any).originModule || 'PURCHASES_EXPENSES_REC') !== 'PURCHASES_EXPENSES_REC') return;
    const current = String(row.status || '').toUpperCase();
    const status = current === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    const action = status === 'ACTIVE' ? 'resume' : 'pause';
    if (!canPerform('PURCHASES_EXPENSES_REC', 'read') || !canPerform('PURCHASES_EXPENSES_REC', action)) return;
    const statusToastId = toast.loading(status === 'ACTIVE' ? 'Activando gasto recurrente...' : 'Pausando gasto recurrente...');
    try {
      if (status === 'ACTIVE') await recurringExpensesService.resume(row.id);
      else await recurringExpensesService.pause(row.id);
      toast.success(status === 'ACTIVE' ? 'Gasto recurrente activado' : 'Gasto recurrente pausado', { id: statusToastId });
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo cambiar el estado', { id: statusToastId });
    }
  };

  const handleCancelConfirm = async () => {
    if (!pendingCancelId || !canPerform('PURCHASES_EXPENSES_REC', 'read') || !canPerform('PURCHASES_EXPENSES_REC', 'cancel')) return;
    const pendingExpense = data.find((expense) => String(expense.id) === String(pendingCancelId));
    if (!pendingExpense || String((pendingExpense as any).originModule || 'PURCHASES_EXPENSES_REC') !== 'PURCHASES_EXPENSES_REC') return;
    if (!cancelReason.trim()) { setCancelReasonAttempted(true); return false; }
    setCancelLoading(true);
    const cancelToastId = toast.loading('Anulando gasto recurrente...');
    try {
      await recurringExpensesService.cancel(pendingCancelId, cancelReason.trim());
      toast.success('Gasto recurrente anulado; se conservó su historial', { id: cancelToastId });
      setPendingCancelId(null);
      if (editingId === pendingCancelId) openEditor(null);
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al anular el gasto recurrente', { id: cancelToastId });
    } finally {
      setCancelLoading(false);
    }
  };

  const handleSaveDoc = async () => {
    if (!localDoc?.description) return toast.error('La descripción es obligatoria');
    const enteredAmount = Number(localDoc.amount);
    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) return toast.error('El monto debe ser mayor a 0');
    if (!String(localDoc.category || '').trim()) return toast.error('Selecciona una categoría');

    const taxMode = (localDoc.taxMode || 'NONE') as ExpenseTaxMode;
    const enteredTaxAmount = Number(localDoc.taxAmount ?? 0);
    if (!Number.isFinite(enteredTaxAmount) || enteredTaxAmount < 0) return toast.error('Ingresa un monto de IVA válido e igual o mayor que cero.');
    const taxBreakdown = getExpenseTaxBreakdown(enteredAmount, enteredTaxAmount, taxMode);
    if (!Number.isFinite(taxBreakdown.taxAmount) || taxBreakdown.taxAmount < 0 || !Number.isFinite(taxBreakdown.totalAmount)) {
      return toast.error('Ingresa un monto y un IVA válidos para el gasto recurrente.');
    }

    const linkedCategory = expenseCategoryCatalog.find((category) => category.id === localDoc.expenseCategoryId);
    const categoryCode = String(localDoc.category || '').trim().toLocaleUpperCase();
    const isStandardCategory = standardExpenseCategories.some((category) => category.value === categoryCode);
    const matchingCatalogCategory = !localDoc.expenseCategoryId && !isStandardCategory
      ? expenseCategoryCatalog.find((category) => category.isActive !== false && category.name.trim().toLocaleUpperCase() === String(localDoc.category || '').trim().toLocaleUpperCase())
      : undefined;
    const selectedCategory = linkedCategory || matchingCatalogCategory;
    
    // Clean data
    const cleanedDoc = {
      ...localDoc,
      category: selectedCategory?.name || localDoc.category,
      expenseCategoryId: selectedCategory?.id || localDoc.expenseCategoryId || null,
      amount: taxBreakdown.totalAmount,
      taxAmount: taxBreakdown.taxAmount,
      taxMode,
      exchangeRate: Number(localDoc.exchangeRate),
      baseAmount: Number(localDoc.baseAmount),
    };
    delete (cleanedDoc as any).account;
    delete (cleanedDoc as any).supplier;
    if (editingId !== 'NEW') delete (cleanedDoc as any).status;

    const saveToastId = toast.loading(editingId === 'NEW' ? 'Registrando gasto recurrente...' : 'Guardando gasto recurrente...');
    try {
      if (editingId === 'NEW') {
        await recurringExpensesService.create(cleanedDoc as any);
        toast.success('Gasto recurrente configurado', { id: saveToastId });
      } else {
        await recurringExpensesService.update(editingId!, cleanedDoc as any);
        toast.success('Gasto recurrente actualizado', { id: saveToastId });
      }
      openEditor(null);
      onRefresh();
    } catch (e: any) { 
        toast.error(e?.response?.data?.message || e?.message || 'Error al guardar el gasto recurrente', { id: saveToastId });
    }
  };

  const handleCreateCategory = async () => {
    if (!canCreateExpenseCategory || !canCreateCategoryInline) return;
    const payload = {
      code: categoryForm.code.trim(),
      name: categoryForm.name.trim(),
      accountId: categoryForm.accountId,
      description: categoryForm.description.trim() || undefined,
      isActive: true,
    };
    if (!payload.code || !payload.name || !payload.accountId) {
      toast.error('Completa el código, el nombre y la cuenta contable');
      return;
    }

    const actionToken = beginNotificationAction();
    setCategorySaving(true);
    try {
      const response: any = await contabilidadService.createExpenseCategory(payload);
      const created = response?.data?.data ?? response?.data ?? response;
      if (!created?.id) throw new Error('La categoría se creó sin devolver su identificador');
      setLocalDoc((current) => current ? {
        ...current,
        category: String(created.name || payload.name),
        expenseCategoryId: String(created.id),
      } : current);
      setCategoryDialogOpen(false);
      setCategoryForm({ code: '', name: '', accountId: '', description: '' });
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'expense-categories-catalog'] });
      toast.success('Categoría creada y seleccionada');
      completeNotificationAction(actionToken);
    } catch (error: any) {
      failNotificationAction(actionToken);
      const message = error?.response?.data?.message || error?.message || 'No se pudo crear la categoría';
      toast.error(String(Array.isArray(message) ? message[0] : message));
    } finally {
      setCategorySaving(false);
    }
  };

  if (editingId && localDoc) {
    const isNew = editingId === 'NEW';
    const currentStatus = statusOpts.find(s => s.value === (localDoc.status||'').toUpperCase());
    const expenseTaxMode = (localDoc.taxMode || 'NONE') as ExpenseTaxMode;
    const taxBreakdown = getExpenseTaxBreakdown(Number(localDoc.amount || 0), Number(localDoc.taxAmount || 0), expenseTaxMode);
    const amountLabel = expenseTaxMode === 'INCLUDED_15'
      ? 'Monto ingresado (ya incluye IVA)'
      : expenseTaxMode === 'NONE'
        ? 'Monto del gasto'
        : 'Monto antes de IVA';
    const currentCategoryId = localDoc.expenseCategoryId || '';
    const selectableCategories = expenseCategoryCatalog.filter((category) =>
      (category.isActive !== false || category.id === currentCategoryId)
      && (!standardExpenseCategories.some((standard) => standard.value === category.name.trim().toLocaleUpperCase()) || category.id === currentCategoryId),
    );
    const currentCategory = currentCategoryId && !selectableCategories.some((category) => category.id === currentCategoryId)
      ? { id: currentCategoryId, name: localDoc.category || 'Categoría vinculada' }
      : null;
    const categoryByName = selectableCategories.find((category) => category.name.trim().toLocaleUpperCase() === String(localDoc.category || '').trim().toLocaleUpperCase());
    const standardCategory = standardExpenseCategories.find((category) => category.value === String(localDoc.category || '').trim().toLocaleUpperCase());
    const categorySelectValue = currentCategoryId
      ? `catalog:${currentCategoryId}`
      : categoryByName
        ? `catalog:${categoryByName.id}`
        : standardCategory
          ? `standard:${standardCategory.value}`
          : String(localDoc.category || '').trim()
            ? `legacy:${String(localDoc.category).trim()}`
            : '';
    const legacyCategories = Array.from(new Set(data.map((expense) => String(expense.category || '').trim()).filter((category) =>
      category && !standardExpenseCategories.some((standard) => standard.value === category.toLocaleUpperCase())
      && !selectableCategories.some((catalogCategory) => catalogCategory.name.trim().toLocaleUpperCase() === category.toLocaleUpperCase()),
    )));

    return (
      <div className="min-w-0 max-w-full space-y-6 animate-in slide-in-from-right duration-300" data-tour="purchases-form-title">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => openEditor(null)} className="rounded-full">
              <ChevronLeft className="size-5" />
            </Button>
            <div>
              <h2 className="nh-module-title">{isNew ? 'Nuevo Gasto Recurrente' : 'Editar Recurrencia'}</h2>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">Suscripciones y automatizaciones</p>
            </div>
          </div>
          <div className="flex items-center gap-3" data-tour="purchases-form-actions">
            <PurchaseViewTutorial view="recurring-expenses" context="form" />
             {!isNew && ['ACTIVE', 'PAUSED'].includes(String(localDoc.status || '').toUpperCase()) && canPerform('PURCHASES_EXPENSES_REC', 'cancel') && (
                <Button variant="outline" className="rounded-xl border-rose-500/50 text-rose-500 hover:bg-rose-700 hover:text-white font-black uppercase text-[10px] tracking-widest px-4"
                  onClick={() => setPendingCancelId(editingId)}>
                  <Ban className="size-3 mr-2" /> Anular
                </Button>
             )}
            {((isNew && canPerform('PURCHASES_EXPENSES_REC', 'create')) || (!isNew && canPerform('PURCHASES_EXPENSES_REC', 'edit'))) && (
              <Button onClick={handleSaveDoc} className="rounded-xl bg-primary shadow-xl shadow-primary/20 text-primary-foreground font-black uppercase text-[10px] tracking-widest px-6">
                Guardar Configuración
              </Button>
            )}
          </div>
        </div>


        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="min-w-0 rounded-2xl border-border/50" data-tour="purchases-form-data">
            <CardContent className="p-6 space-y-3">
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Detalles del Servicio/Concepto</p>
              <div className="grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0 sm:col-span-2">
                  <p className="text-[10px] text-muted-foreground mb-1">Descripción / Nombre</p>
                  <Input 
                    disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                    value={localDoc.description || ''} 
                    onChange={(e) => setLocalDoc({ ...localDoc, description: e.target.value })} 
                    className="h-8 text-xs font-bold" 
                    placeholder="Ej. Suscripción a Software, AWS, etc" 
                  />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <p className="text-[10px] text-muted-foreground mb-1">Proveedor (Opcional)</p>
                  <Combobox
                    disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                    options={suppliers
                      .filter(s => (s.status || '').toUpperCase() === 'ACTIVE' || s.id === localDoc.supplierId)
                      .map(s => ({ label: s.name, value: s.id, description: (s.code ? `[${s.code}] ` : '') + (s.phone || 'Sin teléfono') }))}
                    value={localDoc.supplierId || ''}
                    onChange={(val) => setLocalDoc({ ...localDoc, supplierId: val })}
                    placeholder="Asociar a un proveedor..."
                  />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Fecha de Inicio</p>
                  <Input 
                    disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                    type="date" 
                    value={localDoc.startDate ? new Date(localDoc.startDate).toISOString().split('T')[0] : ''} 
                    onChange={(e) => {
                      const startDate = new Date(e.target.value);
                      if (Number.isNaN(startDate.getTime())) return;
                      // En un recurrente nuevo, el día del mes sigue a la fecha de inicio (antes se quedaba en el día en que se abrió el formulario).
                      const followsStart = isNew && ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'YEARLY'].includes(String(localDoc.frequency || '').toUpperCase());
                      setLocalDoc({ ...localDoc, startDate: startDate.toISOString(), ...(followsStart ? { dayOfMonth: startDate.getUTCDate() } : {}) });
                    }}
                    className="h-8 text-xs" 
                  />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Fecha de Fin (Opcional)</p>
                  <Input 
                    disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                    type="date" 
                    value={localDoc.endDate ? new Date(localDoc.endDate).toISOString().split('T')[0] : ''} 
                    onChange={(e) => setLocalDoc({ ...localDoc, endDate: new Date(e.target.value).toISOString() })} 
                    className="h-8 text-xs" 
                  />
                </div>
                <div className="min-w-0">
                  <p className="mb-1 text-[10px] text-muted-foreground">Categoría</p>
                  <div className="flex min-w-0 items-center gap-1">
                    <Select
                      disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                      value={categorySelectValue}
                      onValueChange={(value) => {
                        if (value.startsWith('standard:')) {
                          setLocalDoc({ ...localDoc, category: value.slice('standard:'.length), expenseCategoryId: null });
                          return;
                        }
                        if (value.startsWith('catalog:')) {
                          const categoryId = value.slice('catalog:'.length);
                          const category = [...selectableCategories, ...(currentCategory ? [currentCategory] : [])].find((option) => option.id === categoryId);
                          if (category) setLocalDoc({ ...localDoc, category: category.name, expenseCategoryId: category.id });
                          return;
                        }
                        if (value.startsWith('legacy:')) {
                          setLocalDoc({ ...localDoc, category: value.slice('legacy:'.length), expenseCategoryId: null });
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 min-w-0 flex-1 text-xs uppercase"><SelectValue placeholder="Seleccionar categoría" /></SelectTrigger>
                      <SelectContent>
                        {standardExpenseCategories.map((category) => <SelectItem key={category.value} value={`standard:${category.value}`}>{category.label}</SelectItem>)}
                        {selectableCategories.map((category) => <SelectItem key={category.id} value={`catalog:${category.id}`}>{category.name}</SelectItem>)}
                        {currentCategory && <SelectItem value={`catalog:${currentCategory.id}`}>{currentCategory.name}</SelectItem>}
                        {legacyCategories.map((category) => <SelectItem key={category} value={`legacy:${category}`}>{category} · registrada</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {canCreateCategoryInline && <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-primary/10 hover:text-primary"
                      title={accountCatalogLoading ? 'Cargando cuentas contables…' : expenseCategoryAccounts.length ? 'Agregar categoría de gasto' : 'No hay cuentas contables disponibles'}
                      aria-label="Agregar categoría de gasto"
                      disabled={accountCatalogLoading || expenseCategoryAccounts.length === 0}
                      onClick={() => {
                        setCategoryForm({ code: '', name: '', accountId: '', description: '' });
                        setCategoryDialogOpen(true);
                      }}
                    ><Plus className="size-4" /></Button>}
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {canCreateCategoryInline
                      ? 'Puedes agregar una categoría reutilizable desde aquí.'
                      : canCreateExpenseCategory
                        ? 'Necesitas permisos para consultar cuentas contables para agregar categorías.'
                        : 'Puedes elegir una categoría registrada o una categoría usada anteriormente.'}
                  </p>
                </div>

                <RecurrenceScheduleFields
                  frequency={localDoc.frequency}
                  intervalDays={localDoc.intervalDays}
                  dayOfMonth={localDoc.dayOfMonth}
                  startDate={localDoc.startDate}
                  disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                  onChange={(schedule) => setLocalDoc((current) => current ? { ...current, ...schedule } : current)}
                />
                {!isNew && <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Estado</p>
                  <div className="flex h-8 items-center"><Badge variant="outline" className={cn('text-[9px] font-black uppercase border-none', currentStatus?.color || 'bg-muted/20 text-muted-foreground')}>{currentStatus?.label || localDoc.status || 'Activa'}</Badge></div>
                </div>}
              </div>
            </CardContent>
          </Card>

          <Card className="col-span-1 min-w-0 rounded-2xl border-border/50" data-tour="purchases-form-summary">
             <CardContent className="p-6">
                <p className="text-xs font-black uppercase tracking-widest text-muted-foreground mb-4">Monto Automático Promedio</p>
                <div className="space-y-4">
                  <div className="grid min-w-0 grid-cols-[minmax(6.5rem,20%)_minmax(0,1fr)] items-end gap-3 border-b border-border/50 pb-4">
                     <div className="min-w-0">
                        <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Moneda</p>
                        <CurrencySelector
                          value={localDoc.currency || baseCurrency}
                          baseCurrency={baseCurrency}
                          exchangeRate={globalRate}
                          hideLabel
                          hideExchangeRate
                          ariaLabel="Moneda del gasto recurrente"
                          rateDecimals={2}
                          disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                          onChange={(nextCurrency) => setLocalDoc({ ...localDoc, currency: nextCurrency, exchangeRate: nextCurrency === baseCurrency ? 1 : globalRate } as any)}
                        />
                     </div>
                     <div className="min-w-0">
                        <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-muted-foreground">{amountLabel}</p>
                        <Input 
                          disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                          type="text"
                          inputMode="decimal"
                          min="0" 
                          value={Number(localDoc.amount || 0) === 0 ? '' : formatDecimalInput(localDoc.amount)}
                          onChange={(e) => {
                            const amount = Number(normalizeDecimalInput(e.target.value) || 0);
                            setLocalDoc({
                              ...localDoc,
                              amount: normalizeDecimalInput(e.target.value) as any,
                              ...(['INCLUDED_15', 'ADDED_15'].includes(String(localDoc.taxMode || 'NONE')) ? {
                                taxAmount: localDoc.taxMode === 'INCLUDED_15' ? calculateIncludedVat(amount) : calculateAddedVat(amount),
                              } : {}),
                            });
                          }}
                          className="h-9 w-full text-right text-lg font-black text-foreground"
                          placeholder="0.00" currencyPrecision />
                     </div>
                  </div>
                  <ExpenseVatFields
                    idPrefix="recurring-expense"
                    amount={Number(localDoc.amount || 0)}
                    taxAmount={Number(localDoc.taxAmount || 0)}
                    mode={expenseTaxMode}
                    disabled={isNew ? !canPerform('PURCHASES_EXPENSES_REC', 'create') : !canPerform('PURCHASES_EXPENSES_REC', 'edit')}
                    onChange={(mode, taxAmount) => setLocalDoc({ ...localDoc, taxMode: mode, taxAmount })}
                    onTaxAmountChange={(taxAmount) => setLocalDoc({ ...localDoc, taxAmount })}
                  />
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <span className="text-muted-foreground">Base antes de IVA</span>
                    <span className="text-right font-bold tabular-nums">{formatCurrencyAmount(taxBreakdown.baseAmount, localDoc.currency || baseCurrency)}</span>
                    <span className="text-muted-foreground">IVA</span>
                    <span className="text-right font-bold tabular-nums">{formatCurrencyAmount(taxBreakdown.taxAmount, localDoc.currency || baseCurrency)}</span>
                    <span className="font-black">Total del gasto recurrente</span>
                    <span className="text-right font-black tabular-nums text-foreground">{formatCurrencyAmount(taxBreakdown.totalAmount, localDoc.currency || baseCurrency)}</span>
                  </div>
                  <div className="flex justify-between items-center text-base pt-2">
                    <span className="font-black uppercase text-[10px] tracking-widest">Equivalente Estimado</span>
                    <span className="font-black text-muted-foreground tabular-nums text-xs text-right">
                       {(() => {
                         const equivalent = equivalentInOtherCurrency(taxBreakdown.totalAmount, localDoc.currency, localDoc.exchangeRate, globalRate);
                         return formatCurrencyAmount(equivalent.amount, equivalent.currency);
                       })()}
                    </span>
                  </div>
                </div>
             </CardContent>
          </Card>
        </div>
        <Dialog open={categoryDialogOpen} onOpenChange={(open) => { if (!categorySaving) setCategoryDialogOpen(open); }}>
          <DialogContent className="w-[calc(100%-1.5rem)] sm:w-[calc(100%-2rem)] !max-w-lg rounded-2xl">
            <DialogHeader>
              <DialogTitle>Nueva categoría de gasto</DialogTitle>
              <DialogDescription>Vincula la categoría con una cuenta contable para usarla en este gasto recurrente y en Contabilidad.</DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void handleCreateCategory(); }}>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="recurring-expense-category-code">Código *</Label>
                  <Input id="recurring-expense-category-code" value={categoryForm.code} onChange={(event) => setCategoryForm((current) => ({ ...current, code: event.target.value }))} placeholder="Ej. CAT-001" maxLength={40} />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="recurring-expense-category-name">Nombre *</Label>
                  <Input id="recurring-expense-category-name" value={categoryForm.name} onChange={(event) => setCategoryForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ej. Suscripciones" maxLength={120} />
                </div>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="recurring-expense-category-account">Cuenta contable *</Label>
                <Select value={categoryForm.accountId} onValueChange={(accountId) => setCategoryForm((current) => ({ ...current, accountId }))}>
                  <SelectTrigger id="recurring-expense-category-account" className="w-full"><SelectValue placeholder="Seleccionar cuenta" /></SelectTrigger>
                  <SelectContent className="max-h-64 overflow-y-auto">
                    {expenseCategoryAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.code} · {account.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="recurring-expense-category-description">Descripción (opcional)</Label>
                <Input id="recurring-expense-category-description" value={categoryForm.description} onChange={(event) => setCategoryForm((current) => ({ ...current, description: event.target.value }))} placeholder="Descripción de la categoría" maxLength={240} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={categorySaving} onClick={() => setCategoryDialogOpen(false)}>Cancelar</Button>
                <Button type="submit" disabled={categorySaving || !categoryForm.code.trim() || !categoryForm.name.trim() || !categoryForm.accountId}>
                  {categorySaving ? 'Creando…' : 'Crear y seleccionar'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  const toDisplayAmount = (amount: number, currency?: string, rate?: number) => valuationMode === 'CURRENT'
    ? convertCurrentAmount(amount, currency)
    : convertAmount(amount, currency, rate || globalRate);
  const monthlyGroups = filteredRecurringSummaryGroups.map((group) => ({ ...group, amount: group.amount * getMonthlyRecurrenceFactor(group.frequency, group.intervalDays) }));
  const monthly = monthlyGroups.reduce((acc, group) =>
    acc + toDisplayAmount(group.amount, group.currency, group.exchangeRate), 0);
  const originalMonthlyAmounts = summarizeAmountsByCurrency(
    monthlyGroups,
    (group) => group.amount,
    (group) => group.currency,
    baseCurrency,
  );
  const kpis = [
    { title: 'Total Recurrentes', value: hasRecurringSummary ? filteredRecurringSummaryGroups.reduce((total, group) => total + group.count, 0) : '—', icon: CalendarClock, color: 'text-blue-500', bg: 'bg-blue-500/10', kind: 'indicator' as const },
    { title: 'Activos', value: hasRecurringSummary ? recurringStatusCounts.ACTIVE || 0 : '—', icon: RotateCcw, color: 'text-primary', bg: 'bg-primary/10', kind: 'filter' as const, filter: 'ACTIVE' as const },
    { title: 'Pausados', value: hasRecurringSummary ? recurringStatusCounts.PAUSED || 0 : '—', icon: Clock, color: 'text-primary', bg: 'bg-primary/10', kind: 'filter' as const, filter: 'PAUSED' as const },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div><div className="flex min-w-0 items-center gap-2"><h2 className="nh-module-title" data-tour="purchases-list-title">Gastos Recurrentes</h2><PurchaseViewTutorial view="recurring-expenses" /></div></div>
      <div className="space-y-2" data-tour="purchases-list-kpis" aria-busy={Boolean(summaryLoading)}>
        <KpiSummaryNotice loading={summaryLoading} error={summaryError} />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {!hasRecurringSummary ? <PurchaseKpiCard title="Est. Mensual" value="—" icon={TrendingDown} color="text-rose-500" bg="bg-rose-500/10" /> : displayMode === 'ORIGINAL'
          ? originalMonthlyAmounts.map((summary) => <PurchaseKpiCard key={`monthly-${summary.currency}`} title={`Est. Mensual (${summary.currency})`} value={formatExplicitAmount(summary.amount, summary.currency)} icon={TrendingDown} color="text-rose-500" bg="bg-rose-500/10" kind="indicator" />)
          : <PurchaseKpiCard title={`Est. Mensual (${displayCurrency}${valuationModeSuffix})`} value={formatCurrentAmount(monthly, displayCurrency)} icon={TrendingDown} color="text-rose-500" bg="bg-rose-500/10" kind="indicator" />}
        {kpis.map((k, i) => (
          <PurchaseKpiCard key={i} title={k.title} value={k.value} icon={k.icon} color={k.color} bg={k.bg} kind={k.kind} active={k.filter === statusFilter} onClick={k.filter ? () => setStatusFilter(statusFilter === k.filter ? 'ALL' : k.filter) : undefined} />
        ))}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <SalesListToolbar
          dataTourId="purchases-list-actions"
          searchPlaceholder="Buscar gasto recurrente..."
          searchValue={searchTerm}
          onSearchChange={(value) => { setSearchTerm(value); onSearchChange?.(value); }}
          moreLabel="gastos recurrentes"
          preferenceKey="purchases.recurring-expenses"
          columnOptions={columns.map((column) => ({ key: String(column.key), label: typeof column.header === 'string' ? column.header : String(column.key) }))}
          filterActive={statusFilter !== 'ALL' || layoutMode !== 'table'}
          filters={<>
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
              <SelectTrigger className="h-10 min-w-0 rounded-xl text-xs"><SelectValue placeholder="Estado" /></SelectTrigger>
              <SelectContent><SelectItem value="ALL">Todos los estados</SelectItem><SelectItem value="ACTIVE">Activos</SelectItem><SelectItem value="PAUSED">Pausados</SelectItem></SelectContent>
            </Select>
            <ViewLayoutSelect preferenceKey="purchases.recurring-expenses" value={layoutMode} onChange={(value) => setLayoutMode(value === 'kanban' ? 'table' : value)} ariaLabel="Elegir distribución de gastos recurrentes" />
          </>}
          moreOptions={canPerform('PURCHASES_EXPENSES_REC', 'export') && <PdfDownloadButton asSubmenu label="Exportar" includePageSizes includeRoll={false} scopeSelector={{ pageCount: filtered.length, totalCount: pagination?.total || filtered.length }} onDownload={(format, scope) => void handleExportListPdf(format, scope)} onExcel={() => void handleExportExcel()} />}
          createAction={canPerform('PURCHASES_EXPENSES_REC', 'create') && <Button onClick={() => openEditor('NEW')} className="h-10 gap-2 rounded-xl px-4 text-[10px] font-black uppercase tracking-widest"><Plus className="size-4" /> Nuevo Recurrente</Button>}
        />
        <EditableDataTable preferenceKey="purchases.recurring-expenses" showColumnVisibility={false} applySavedColumnVisibility data={filtered} columns={columns} onRowUpdate={handleUpdate} onRowClick={(row) => setDetailExpense(row)} isLoading={loading} pagination={pagination} showSelection={canPerform('PURCHASES_EXPENSES_REC', 'delete')} layoutMode={layoutMode === 'cards' ? 'cards' : 'responsive'}
          onBulkDelete={canPerform('PURCHASES_EXPENSES_REC', 'delete') ? async (ids) => {
            const deleteToastId = toast.loading(`Eliminando ${ids.length} gasto${ids.length === 1 ? '' : 's'} recurrentes...`);
            try {
              for (const id of ids) {
                if (String(id).startsWith('new-')) continue;
                const expense = data.find((candidate) => String(candidate.id) === String(id));
                if (String((expense as any)?.originModule || 'PURCHASES_EXPENSES_REC') !== 'PURCHASES_EXPENSES_REC') continue;
                await recurringExpensesService.delete(id as string);
              }
              toast.success('Elementos eliminados', { id: deleteToastId });
              onRefresh();
            } catch (e: any) {
              toast.error(e?.response?.data?.message || e?.message || 'Error al eliminar', { id: deleteToastId });
            }
          } : undefined}
          actions={(row) => (
            <div className="flex items-center gap-1">
              <Button title="Ver detalle completo" aria-label="Ver detalle completo del gasto recurrente" variant="ghost" size="icon" className="size-8 rounded-lg hover:bg-primary/10 hover:text-primary" onClick={() => setDetailExpense(row)}><Eye className="size-4" /></Button>
              {String((row as any).originModule || 'PURCHASES_EXPENSES_REC') === 'PURCHASES_EXPENSES_REC' && canPerform('PURCHASES_EXPENSES_REC', 'read') && canPerform('PURCHASES_EXPENSES_REC', 'edit') && <Button title="Editar gasto recurrente" aria-label="Editar gasto recurrente" variant="ghost" size="icon" className="size-8 rounded-lg hover:bg-primary/10 hover:text-primary" onClick={(event) => { event.stopPropagation(); setDetailExpense(null); openEditor(row.id); }}><Pencil className="size-4" /></Button>}
            </div>
          )}
        />
        <SalesDocumentDetailSheet
          document={detailExpense ? {
            id: detailExpense.id,
            number: String(detailExpense.id),
            title: 'Gasto recurrente',
            customerName: detailExpense.supplier?.name || 'Sin proveedor',
            hideCustomer: true,
            status: String(detailExpense.status || 'ACTIVE').toUpperCase(),
            totalLabel: formatConvertedAmount(Number(detailExpense.amount || 0), detailExpense.currency || displayCurrency, detailExpense.exchangeRate),
            summaryDetails: [{ label: 'Frecuencia', value: freqMap[String(detailExpense.frequency || '').toLowerCase()] || detailExpense.frequency || '—' }, { label: 'Categoría', value: detailExpense.category || '—' }],
            metadata: [{ label: 'Inicio', value: detailExpense.startDate ? formatDateOnly(detailExpense.startDate) : 'No disponible' }, { label: 'Fin', value: detailExpense.endDate ? formatDateOnly(detailExpense.endDate) : 'Sin fecha de fin' }, { label: 'Proveedor', value: detailExpense.supplier?.name || 'No disponible' }],
            lines: [{ id: detailExpense.id, description: detailExpense.description || 'Gasto recurrente', quantity: 1, unitPriceLabel: formatConvertedAmount(Number(detailExpense.amount || 0), detailExpense.currency || displayCurrency, detailExpense.exchangeRate), totalLabel: formatConvertedAmount(Number(detailExpense.amount || 0), detailExpense.currency || displayCurrency, detailExpense.exchangeRate) }],
          } : null}
          entity="RECURRING_EXPENSE"
          open={Boolean(detailExpense)}
          onClose={() => setDetailExpense(null)}
          extraActions={detailExpense && (() => {
            const status = String(detailExpense.status || '').toUpperCase();
            return <>
              {String((detailExpense as any).originModule || 'PURCHASES_EXPENSES_REC') === 'PURCHASES_EXPENSES_REC' && canPerform('PURCHASES_EXPENSES_REC', 'read') && canPerform('PURCHASES_EXPENSES_REC', 'edit') && <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs" onClick={() => { setDetailExpense(null); openEditor(detailExpense.id); }}><Pencil className="size-4" /> Editar</Button>}
              {String((detailExpense as any).originModule || 'PURCHASES_EXPENSES_REC') === 'PURCHASES_EXPENSES_REC' && canPerform('PURCHASES_EXPENSES_REC', 'read') && canPerform('PURCHASES_EXPENSES_REC', status === 'ACTIVE' ? 'pause' : 'resume') && ['ACTIVE', 'PAUSED'].includes(status) && <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs text-amber-600" onClick={() => void handleStatusAction(detailExpense)}>{status === 'ACTIVE' ? <PauseCircle className="size-4" /> : <PlayCircle className="size-4" />} {status === 'ACTIVE' ? 'Pausar' : 'Activar'}</Button>}
              {String((detailExpense as any).originModule || 'PURCHASES_EXPENSES_REC') === 'PURCHASES_EXPENSES_REC' && canPerform('PURCHASES_EXPENSES_REC', 'read') && canPerform('PURCHASES_EXPENSES_REC', 'cancel') && ['ACTIVE', 'PAUSED'].includes(status) && <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs text-rose-500" onClick={() => setPendingCancelId(detailExpense.id)}><Ban className="size-4" /> Anular</Button>}
            </>;
          })()}
          onDownloadPdf={canPerform('PURCHASES_EXPENSES_REC', 'export') ? (format) => detailExpense ? void handleDownloadRecurringPdf(detailExpense, format) : undefined : undefined}
        />
        <ConfirmDialog
          open={!!pendingCancelId}
          onOpenChange={(open) => { if (!open && !cancelLoading) { setPendingCancelId(null); setCancelReason(''); setCancelReasonAttempted(false); } }}
          title="Anular Gasto Recurrente"
          description="¿Estás seguro de que deseas anular este gasto recurrente? Dejará de generar ejecuciones automáticas."
          confirmLabel="Anular Gasto"
          onConfirm={handleCancelConfirm}
          loading={cancelLoading}
          children={<RequiredReasonField id="purchase-recurring-expense-cancel-reason" label="Motivo de anulación" value={cancelReason} onChange={setCancelReason} attempted={cancelReasonAttempted} disabled={cancelLoading} />}
        />
      </div>
    </div>
  );
}
