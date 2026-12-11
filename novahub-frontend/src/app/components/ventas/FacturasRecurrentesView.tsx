import { useEffect, useRef, useState } from 'react';
import { 
  RotateCcw, Plus, TrendingUp, Clock, Calendar, Play, Pause, Trash2, ChevronLeft, Ban, Eye, Save
} from 'lucide-react';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { SalesActionTooltip, SalesActionTooltips } from './SalesActionTooltip';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { EditableDataTable, ColumnDef } from '../ui/EditableDataTable';
import { ViewLayoutSelect } from '../ui/ViewLayoutSelect';
import { useLocalStorageState } from '../../hooks/useLocalStorageState';
import { recurringInvoicesService, type RecurringInvoiceKpiSummary } from '../../services/ventas.service';
import { toast } from '@/app/services/toast';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { RequiredReasonField } from '../ui/RequiredReasonField';
import { cn } from '../ui/utils';
import type { RecurringInvoice, Customer, Product, SalesPaginationControls } from '../../types';
import { Badge } from '../ui/badge';
import { Combobox } from '../ui/Combobox';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { previewSalesTransactionPDF } from '../../utils/pdfGenerator';
import { recurringExpensesService } from '../../services/finanzas.service';
import { PriceMissingBadge, SalesLinePriceListSelect } from './SalesLinePriceListSelect';
import { getCatalogUnitPrice, formatSalesAmount, getMissingSalesPriceMessage, hasSalesProductPriceListConflict, hasSalesProductPriceListConflicts } from '../../utils/salesPriceList';
import { SalesDateRangeFilter } from './SalesDateRangeFilter';
import { SalesListToolbar } from './SalesListToolbar';
import { SalesViewTutorial } from './SalesViewTutorial';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';
import { SalesKpiCard } from './SalesKpiCard';
import { KpiSummaryNotice } from '../ui/KpiSummaryNotice';
import { PurchaseAlertsButton, type PurchaseAlertDetail } from '../compras/PurchaseAlertsButton';
import { formatDateEs } from '../../utils/dateFormat';
import { SALES_STATUS_COLORS } from '../../utils/salesStatus';
import { getCustomerDisplayName, getCustomerPickerDescription } from '../../utils/customer-display';
import { SalesDocumentDetailSheet, getSalesLineIdentifiers, type SalesDocumentPanelData } from './SalesDocumentDetailSheet';
import { SalesWarehouseSelect, getDefaultSalesWarehouseId } from './SalesWarehouseSelect';
import { clearSalesEditorDraft, getSalesEditorDraftKey, readSalesEditorDraft, writeSalesEditorDraft } from '../../services/sales-draft-storage';
import { SalesWarehouseStockHint } from './SalesWarehouseStockHint';
import { getSingleSalesVariant } from '../../utils/sales-stock';
import { SalesVariantSelect } from './SalesVariantSelect';
import { SalesProductPicker, type SalesCatalogItem } from './SalesProductPicker';
import { SalesCustomerActionButton } from './SalesCustomerActionButton';
import { normalizeCurrency, type SupportedCurrency } from '../../utils/currency';
import { normalizeSalesExtraCharges, getSalesExtraChargesPayload, getSalesExtraChargesAmount, getLegacySalesExtraCostFields, type SalesExtraChargeLine } from '../../utils/salesCharges';
import { initialDocumentExchangeRate } from '../../utils/currency';
import { getMonthlyRecurrenceFactor, getRecurrenceFrequencyLabel, RecurrenceScheduleFields, recurrenceFrequencyOptions } from '../ui/RecurrenceScheduleFields';
import { unitAllowsFractions, useProductCatalogOptions } from '../inventory/ProductCatalogOptions';

interface FacturasRecurrentesViewProps {
  data: RecurringInvoice[];
  summaryData?: RecurringInvoiceKpiSummary;
  summaryLoading?: boolean;
  summaryError?: boolean;
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  customers?: Customer[];
  products?: Product[];
  productsLoading?: boolean;
  productsError?: boolean;
  warehouses?: any[];
  pagination?: SalesPaginationControls;
  onSearchChange?: (value: string) => void;
  dateFrom?: string;
  dateTo?: string;
  onDateRangeChange?: (dateFrom: string, dateTo: string) => void;
  salesAlert?: PurchaseAlertDetail;
}

const statusOptions = [
  { label: 'Activa',     value: 'ACTIVE',  color: SALES_STATUS_COLORS.ACTIVE },
  { label: 'Pausada',    value: 'PAUSED',  color: SALES_STATUS_COLORS.PAUSED },
  { label: 'Finalizada', value: 'EXPIRED', color: SALES_STATUS_COLORS.EXPIRED },
  { label: 'Cancelada',  value: 'CANCELLED', color: SALES_STATUS_COLORS.CANCELLED },
];

const frequencyOptions = recurrenceFrequencyOptions;
const frequencyLabelByKey = Object.fromEntries(frequencyOptions.map((option) => [option.value, option.label]));

const toIsoDate = (dateValue?: string) => {
  if (!dateValue) return '';
  return dateValue.includes('T') ? dateValue : new Date(dateValue).toISOString();
};

const toDateInputValue = (dateValue?: string) => {
  if (!dateValue) return '';
  return dateValue.includes('T') ? dateValue.split('T')[0] : dateValue;
};

const getLocalTodayInputValue = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

const calculateNextInvoiceDate = (frequency: string, startDate: string, intervalDays?: number | null, selectedDay?: number | null, notBeforeDate?: string) => {
  if (!startDate) return '';
  const base = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  if (notBeforeDate) {
    const minimum = new Date(`${notBeforeDate}T00:00:00`);
    if (!Number.isNaN(minimum.getTime()) && minimum.getTime() > base.getTime()) base.setTime(minimum.getTime());
  }
  const next = new Date(base);
  switch ((frequency || '').toUpperCase()) {
    case 'DAILY':
      next.setDate(next.getDate() + 1);
      break;
    case 'WEEKLY':
      next.setDate(next.getDate() + 7);
      break;
    case 'BIWEEKLY':
      next.setDate(next.getDate() + 14);
      break;
    case 'CUSTOM_DAYS':
      next.setDate(next.getDate() + Math.max(2, Number(intervalDays || 7)));
      break;
    case 'TWICE_MONTHLY': {
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      if (next.getDate() < 15) next.setDate(15);
      else if (next.getDate() < lastDay) next.setDate(lastDay);
      else next.setMonth(next.getMonth() + 1, 15);
      break;
    }
    case 'QUARTERLY':
      next.setDate(1);
      next.setMonth(next.getMonth() + 3);
      next.setDate(Math.min(Number(selectedDay || base.getDate()), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
      break;
    case 'SEMIANNUAL':
      next.setDate(1);
      next.setMonth(next.getMonth() + 6);
      next.setDate(Math.min(Number(selectedDay || base.getDate()), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
      break;
    case 'YEARLY':
      next.setDate(1);
      next.setFullYear(next.getFullYear() + 1);
      next.setDate(Math.min(Number(selectedDay || base.getDate()), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
      break;
    case 'MONTHLY':
    default:
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
      next.setDate(Math.min(Number(selectedDay || base.getDate()), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
      break;
  }
  return next.toISOString();
};

export function FacturasRecurrentesView({ data, summaryData, summaryLoading, summaryError, loading, onRefresh, customers = [], products = [], productsLoading = false, productsError = false, warehouses = [], pagination, onSearchChange, dateFrom = '', dateTo = '', onDateRangeChange, salesAlert }: FacturasRecurrentesViewProps) {
  const { units: measureUnits } = useProductCatalogOptions();
  const { exchangeRate: globalRate, displayCurrency, displayMode, baseCurrency, formatConvertedAmount, formatExplicitAmount, toBaseAmount } = useCurrency();
  const { user, canPerform } = useAuth();
  const { themeConfig } = useTheme();
  const salesDraftStorageKey = getSalesEditorDraftKey('recurring-invoice', user?.tenantId, user?.id);
  const [searchTerm, setSearchTerm] = useState('');
  const [layoutMode, setLayoutMode] = useState<'table' | 'cards'>('table');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE'>('ALL');
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonAttempted, setCancelReasonAttempted] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [localDoc, setLocalDoc] = useState<any>(null);
  const [salesProductPickerItemId, setSalesProductPickerItemId] = useState<string | null>(null);
  const [detailRecurring, setDetailRecurring] = useState<RecurringInvoice | null>(null);
  const [highlightedAlertId, setHighlightedAlertId] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightedAlertId) return;
    const timeout = window.setTimeout(() => setHighlightedAlertId(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [highlightedAlertId]);
  const [isCreating, setIsCreating] = useState(false);
  const [localRates, setLocalRates] = useState({ dRate: 0, tRate: 0, irRate: 0, irTaxId: '' });
  const [pricingMode, setPricingMode] = useState<'global' | 'individual'>('global');
  const localDocRef = useRef<any>(null);
  const hydratedDraftKeyRef = useRef<string | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const commitLocalDoc = (nextDoc: any) => {
    localDocRef.current = nextDoc;
    setLocalDoc(nextDoc);
  };

  useEffect(() => {
    localDocRef.current = localDoc;
  }, [localDoc]);
  const productCatalog = products.filter((product) => product.itemType !== 'SERVICE');
  const serviceCatalog = products.filter((product) => product.itemType === 'SERVICE');
  const resolveItemType = (item: any) => String(item.itemType || (products.find((p) => p.id === item.productId)?.itemType === 'SERVICE' ? 'SERVICE' : 'PRODUCT')).toUpperCase();
  const findProductForItem = (item: any) => products.find((product) => product.id === item?.productId)
    || products.find((product) => product.code && (product.code === item?.code || product.code === item?.productCode))
    || products.find((product) => String(product.name || '').trim().toLowerCase() === String(item?.description || '').trim().toLowerCase());
  const getItemCatalog = (item: any) => {
    const catalog = resolveItemType(item) === 'SERVICE' ? serviceCatalog : productCatalog;
    if (!item?.productId || catalog.some((product) => product.id === item.productId)) return catalog;
    const linkedProduct = findProductForItem(item);
    return [...catalog, linkedProduct || { id: item.productId, code: '', name: item.description || 'Artículo vinculado', itemType: item.itemType || 'PRODUCT' }];
  };
  const getActiveVariantCount = (product: any) => (product?.variants || []).filter((variant: any) => variant.isActive !== false).length;
  const showVariantColumn = (localDoc?.items || []).some((item: any) => (
    resolveItemType(item) !== 'SERVICE' && getActiveVariantCount(findProductForItem(item)) > 1
  ));
  const showPriceListColumn = (localDoc?.items || []).some((item: any) => (
    Boolean(item.productId)
  ));
  const productLineLayoutClass = showVariantColumn
    ? showPriceListColumn ? 'sales-quote-line-product-layout--variant-and-price' : 'sales-quote-line-product-layout--variant-only'
    : showPriceListColumn ? 'sales-quote-line-product-layout--price-only' : 'sales-quote-line-product-layout--product-only';

  const handleCatalogItemChange = (idx: number, value: string, pickedVariant?: NonNullable<SalesCatalogItem['variants']>[number]) => {
    if (!localDoc) return;
    const newItems = [...(localDoc.items || [])] as any[];
    const itemType = resolveItemType(newItems[idx]);
    const catalog = itemType === 'SERVICE' ? serviceCatalog : productCatalog;
    const selectedProduct = catalog.find((product) => product.id === value);
    const selectedVariant = itemType === 'SERVICE' ? null : pickedVariant || getSingleSalesVariant(selectedProduct);
    const effectivePriceListId = newItems[idx].priceListId || localDoc.priceListId || null;
    if (itemType !== 'SERVICE' && hasSalesProductPriceListConflict(newItems, value, effectivePriceListId, idx, localDoc.priceListId || null)) {
      toast.error('Este producto ya está agregado con la misma lista de precios.');
      return;
    }
    const unitPrice = getCatalogUnitPrice(selectedProduct, localDoc.currency, Number(localDoc.exchangeRate || globalRate || 1));
    newItems[idx] = {
      ...newItems[idx],
      itemType,
      productId: value,
      variantId: selectedVariant?.id || null,
      variantSku: selectedVariant?.sku || null,
      variantName: selectedVariant?.name || null,
      variantAttributes: selectedVariant?.attributes || null,
      serviceName: itemType === 'SERVICE' ? (selectedProduct?.name || newItems[idx].serviceName || '') : '',
      description: selectedProduct?.name || newItems[idx].description || '',
      commercialNoteSnapshot: selectedProduct?.commercialNote || null,
      unitPrice,
      total: Number(newItems[idx].quantity || 1) * unitPrice,
    };
    const calc = recalcTotals(newItems);
    setLocalDoc({ ...localDoc, ...calc, items: calc.items });
  };

  const handlePriceListChange = (idx: number, priceListId: string, result: { unitPrice?: number; priceMissing: boolean }) => {
    if (!localDoc) return;
    const newItems = [...(localDoc.items || [])] as any[];
    newItems[idx] = {
      ...newItems[idx],
      priceListId,
      unitPrice: result.unitPrice ?? 0,
      priceMissing: result.priceMissing,
      total: Number(newItems[idx].quantity || 1) * Number(result.unitPrice ?? 0),
    };
    const calc = recalcTotals(newItems);
    setLocalDoc({ ...localDoc, ...calc, items: calc.items, priceListId });
  };

  const calculateRates = (doc: any) => {
    const subtotal = Number(doc?.subtotal || 0);
    const discountAmount = Number(doc?.discountAmount || 0);
    const base = subtotal - discountAmount;
    return {
      dRate: subtotal > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : 0,
      tRate: base > 0 ? Math.round((Number(doc?.taxAmount || 0) / base) * 10000) / 100 : 0,
    };
  };

  const getRecurringAdditionalChargesAmount = (doc: any = localDoc) => (
    getSalesExtraChargesAmount(doc) + Math.max(0, Number(doc?.deliveryAmount || 0))
  );

  const filtered = data.filter(r =>
    (statusFilter === 'ALL' || String(r.status || '').toUpperCase() === statusFilter) &&
    ((r as any).profileName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (r.customer?.name || '').toLowerCase().includes(searchTerm.toLowerCase()))
  );
  const summaryAvailable = summaryData !== undefined;
  const summaryGroups = summaryData?.groups || [];
  const activeRecurringGroups = statusFilter === 'ALL' || statusFilter === 'ACTIVE'
    ? summaryGroups.filter((group) => group.status === 'ACTIVE')
    : [];

  const handleUpdate = async (id: string | number, updates: Partial<RecurringInvoice>) => {
    try {
      const current = data.find((row) => row.id === String(id));
      const payload = { ...updates };
      if (String(updates.frequency || '').toUpperCase() === 'CUSTOM_DAYS' && !payload.intervalDays && !current?.intervalDays) payload.intervalDays = 7;
      await recurringInvoicesService.update(id.toString(), payload);
      await onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al actualizar');
      throw e;
    }
  };

  const toggleStatus = async (row: RecurringInvoice) => {
    const action = (row.status || '').toUpperCase() === 'ACTIVE' ? 'pause' : 'resume';
    if (!canPerform('SALES_RECURRING', action)) return;
    const statusToastId = toast.loading((row.status || '').toUpperCase() === 'ACTIVE' ? 'Pausando factura recurrente...' : 'Reanudando factura recurrente...');
    try {
      if ((row.status||'').toUpperCase() === 'ACTIVE') {
        await recurringInvoicesService.pause(row.id);
        toast.success('Factura recurrente pausada', { id: statusToastId });
      } else {
        await recurringInvoicesService.resume(row.id);
        toast.success('Factura recurrente reanudada', { id: statusToastId });
      }
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al cambiar estado', { id: statusToastId });
    }
  };

  const startNew = () => {
    setIsCreating(true);
    setEditingId(null);
    commitLocalDoc({
      customerId: '',
      frequency: 'MONTHLY',
      dayOfMonth: new Date().getDate(),
      startDate: new Date().toISOString().split('T')[0],
      endDate: '',
      nextInvoiceDate: calculateNextInvoiceDate('MONTHLY', new Date().toISOString().split('T')[0]),
      currency: displayCurrency === 'USD' ? 'USD' : 'NIO',
       exchangeRate: initialDocumentExchangeRate(displayCurrency === 'USD' ? 'USD' : 'NIO', baseCurrency, globalRate),
       items: [],
       warehouseId: getDefaultSalesWarehouseId(warehouses) || null,
       subtotal: 0,
      discountAmount: 0,
      taxAmount: 0,
      extraCharges: [],
      extraCostDescription: null,
      extraCostAmount: 0,
      deliveryDescription: null,
      deliveryAmount: 0,
      total: 0,
    });
    setLocalRates({ dRate: 0, tRate: 0, irRate: 0, irTaxId: '' });
    setPricingMode('global');
  };

  // Sync currency from topbar
  const handleExportPDF = async (row: RecurringInvoice, format: PdfDownloadFormat = 'configured') => {
    const previewToastId = toast.loading('Preparando la previsualización de la factura recurrente...');
    try {
      const tenantName = user?.sessionBranding?.name || user?.tenantName || 'Mi Empresa';
      await previewSalesTransactionPDF({
        document: { ...row, number: row.number || 'Factura recurrente', customer: row.customer },
        tenantName,
        formatAmount: formatConvertedAmount as any,
        tenantLogo: themeConfig?.logo,
        documentType: 'recurring',
        format,
      });
      toast.success('Previsualización abierta. Descargá el PDF desde el visor del navegador.', { id: previewToastId });
    } catch (e: any) { toast.error(e?.response?.data?.message || e?.message || 'No se pudo abrir la previsualización', { id: previewToastId }); }
  };

  const buildRecurringPanel = (row: RecurringInvoice): SalesDocumentPanelData => ({
    id: row.id,
    number: row.number || 'Factura recurrente',
    title: 'Factura recurrente',
    customerName: row.customer?.name || customers.find((customer) => customer.id === row.customerId)?.name || 'Varios',
    status: String(row.status || ''),
    totalLabel: formatConvertedAmount(Number(row.total || 0), row.currency, row.exchangeRate),
    sourceCurrency: row.currency,
    sourceExchangeRate: row.exchangeRate,
    summaryDetails: [
      { label: 'Moneda', value: row.currency || 'NIO' },
      { label: 'Frecuencia', value: getRecurrenceFrequencyLabel(row.frequency) || 'No definida' },
    ],
    metadata: [
      { label: 'Inicio', value: formatDateEs(row.startDate) },
      { label: 'Próxima factura', value: formatDateEs(row.nextInvoiceDate) },
      ...(row.endDate ? [{ label: 'Finaliza', value: formatDateEs(row.endDate) }] : []),
    ],
    lines: (row.items || []).map((item) => ({
      id: item.id,
      description: item.description || item.serviceName || 'Artículo sin descripción',
      ...getSalesLineIdentifiers(item, products),
      secondaryLabel: item.commercialNoteSnapshot ? `Nota: ${item.commercialNoteSnapshot}` : undefined,
      quantity: Number(item.quantity || 0),
      unitPriceLabel: formatConvertedAmount(Number(item.unitPrice || 0), row.currency, row.exchangeRate),
      totalLabel: formatConvertedAmount(Number(item.total || 0), row.currency, row.exchangeRate),
    })),
  });

  const recalcTotals = (items: any[], mode = pricingMode, rates = localRates) => {
    const normalizedItems = items.map((item: any) => {
      const gross = Number(item.quantity || 0) * Number(item.unitPrice || 0);
      const discountRate = mode === 'individual' ? Math.min(100, Math.max(0, Number(item.discount || 0))) : 0;
      const taxRate = mode === 'individual' ? Math.max(0, Number(item.taxRate || 0)) : 0;
      const discount = gross * discountRate / 100;
      const tax = (gross - discount) * taxRate / 100;
      return { ...item, discount: discountRate, taxRate, irRate: 0, irTaxId: null, irAmount: 0, total: gross - discount + tax };
    });
    const subtotal = normalizedItems.reduce((acc: number, it: any) => acc + Number(it.quantity || 0) * Number(it.unitPrice || 0), 0);
    const discountAmount = mode === 'global' ? subtotal * Number(rates.dRate || 0) / 100 : normalizedItems.reduce((acc: number, it: any) => {
      return acc + Number(it.quantity || 0) * Number(it.unitPrice || 0) * Number(it.discount || 0) / 100;
    }, 0);
    const base = subtotal - discountAmount;
    const taxAmount = mode === 'global' ? base * Number(rates.tRate || 0) / 100 : normalizedItems.reduce((acc: number, it: any) => {
      const gross = Number(it.quantity || 0) * Number(it.unitPrice || 0);
      return acc + (gross - gross * Number(it.discount || 0) / 100) * Number(it.taxRate || 0) / 100;
    }, 0);
    return { items: normalizedItems, subtotal, discountAmount, taxAmount, irRate: 0, irAmount: 0, total: base + taxAmount + getRecurringAdditionalChargesAmount() };
  };

  const updateRecurringExtraCharges = (charges: SalesExtraChargeLine[]) => {
    if (!localDoc) return;
    const payload = getSalesExtraChargesPayload({ extraCharges: charges });
    const legacyFields = getLegacySalesExtraCostFields(payload);
    const nextDoc = { ...localDoc, extraCharges: charges, ...legacyFields };
    const lineTotal = Number(localDoc.total || 0) - getRecurringAdditionalChargesAmount(localDoc);
    setLocalDoc({ ...nextDoc, total: lineTotal + getRecurringAdditionalChargesAmount(nextDoc) });
  };

  const updateRecurringDelivery = (updates: { deliveryDescription?: string | null; deliveryAmount?: number }) => {
    if (!localDoc) return;
    const nextDoc = {
      ...localDoc,
      ...updates,
      deliveryAmount: Math.max(0, Number(updates.deliveryAmount ?? localDoc.deliveryAmount ?? 0)),
    };
    const lineTotal = Number(localDoc.total || 0) - getRecurringAdditionalChargesAmount(localDoc);
    setLocalDoc({ ...nextDoc, total: lineTotal + getRecurringAdditionalChargesAmount(nextDoc) });
  };

  useEffect(() => {
    if (!salesDraftStorageKey || hydratedDraftKeyRef.current === salesDraftStorageKey) return;
    hydratedDraftKeyRef.current = salesDraftStorageKey;
    const stored = readSalesEditorDraft<any>(salesDraftStorageKey);
    const timer = window.setTimeout(() => {
      if (stored) {
        if (stored.document) commitLocalDoc(stored.document);
        if (stored.editingId) setEditingId(stored.editingId);
        setIsCreating(Boolean(stored.isCreating));
        const rates = stored.metadata?.localRates;
        if (rates && typeof rates === 'object') setLocalRates(rates as { dRate: number; tRate: number; irRate: number; irTaxId: string });
        const storedPricingMode = stored.metadata?.pricingMode;
        if (storedPricingMode === 'global' || storedPricingMode === 'individual') setPricingMode(storedPricingMode);
      }
      setDraftHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [salesDraftStorageKey]);

  useEffect(() => {
    if (!draftHydrated || !salesDraftStorageKey || hydratedDraftKeyRef.current !== salesDraftStorageKey) return;
    if (!localDoc || (!editingId && !isCreating)) {
      clearSalesEditorDraft(salesDraftStorageKey);
      return;
    }
    writeSalesEditorDraft(salesDraftStorageKey, {
      editingId,
      isCreating,
      document: localDoc,
      metadata: { localRates, pricingMode },
    });
  }, [draftHydrated, editingId, isCreating, localDoc, localRates, pricingMode, salesDraftStorageKey]);

  useEffect(() => {
    if (!draftHydrated) return;
    if (editingId) {
      const localSnapshot = localDocRef.current?.id === editingId ? localDocRef.current : null;
      if (localSnapshot) {
        commitLocalDoc(localSnapshot);
        return;
      }
      const recurring = data.find((item) => item.id === editingId);
      if (recurring) {
        const snapshot = JSON.parse(JSON.stringify(recurring));
        commitLocalDoc(snapshot);
        setLocalRates({ ...calculateRates(recurring), irRate: 0, irTaxId: '' });
        setPricingMode((recurring.items || []).some((item: any) => Number(item.discount || 0) > 0 || Number(item.taxRate || 0) > 0) ? 'individual' : 'global');
      }
    } else if (!isCreating) {
      localDocRef.current = null;
      commitLocalDoc(null);
      setLocalRates({ dRate: 0, tRate: 0, irRate: 0, irTaxId: '' });
    }
  }, [data, draftHydrated, editingId, isCreating]);

  const handleSave = async () => {
    if (!localDoc) return;
    if (!localDoc.customerId) { toast.error('Selecciona un cliente'); return; }
    const priceMessage = getMissingSalesPriceMessage(localDoc.items || []);
    if (priceMessage) { toast.error(priceMessage); return; }
    const saveToastId = toast.loading(isCreating ? 'Creando factura recurrente...' : 'Guardando cambios...');
    const normalizedStartDate = toIsoDate(localDoc.startDate);
    const normalizedEndDate = localDoc.endDate ? toIsoDate(localDoc.endDate) : undefined;
    const originalRecurring = !isCreating ? data.find((row) => row.id === String(localDoc.id)) : undefined;
    const scheduleChanged = Boolean(originalRecurring) && (
      String(localDoc.frequency || '').toUpperCase() !== String(originalRecurring?.frequency || '').toUpperCase()
      || Number(localDoc.intervalDays ?? 0) !== Number(originalRecurring?.intervalDays ?? 0)
      || Number(localDoc.dayOfMonth ?? 0) !== Number(originalRecurring?.dayOfMonth ?? 0)
      || toDateInputValue(localDoc.startDate) !== toDateInputValue(originalRecurring?.startDate)
    );
    const calculatedNextInvoiceDate = calculateNextInvoiceDate(
      localDoc.frequency,
      localDoc.startDate,
      localDoc.intervalDays,
      localDoc.dayOfMonth,
      scheduleChanged ? getLocalTodayInputValue() : undefined,
    );
    const normalizedItems = (localDoc.items || []).map((item: any) => {
      const resolvedItemType = String(item.itemType || (item.productId ? 'PRODUCT' : 'SERVICE')).toUpperCase();
      return {
      productId: item.productId || undefined,
      variantId: item.variantId || undefined,
      priceListId: item.priceListId || undefined,
      itemType: resolvedItemType,
      serviceName: resolvedItemType === 'SERVICE' ? (item.serviceName || item.description || '') : undefined,
      description: item.description || item.serviceName || '',
      commercialNoteSnapshot: item.commercialNoteSnapshot || null,
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.unitPrice || 0),
      total: Number(item.total || 0),
      taxRate: Number(item.taxRate || 0),
      discount: Number(item.discount || 0),
    };
    });

    try {
      if (isCreating) {
        const extraCharges = getSalesExtraChargesPayload(localDoc);
        const legacyExtraFields = getLegacySalesExtraCostFields(extraCharges);
        const created = await recurringInvoicesService.create({
          customerId: localDoc.customerId,
          frequency: localDoc.frequency,
          intervalDays: localDoc.intervalDays,
          dayOfMonth: localDoc.dayOfMonth,
          startDate: normalizedStartDate,
          endDate: normalizedEndDate,
          nextInvoiceDate: calculatedNextInvoiceDate,
          currency: localDoc.currency,
          exchangeRate: localDoc.exchangeRate || globalRate,
          priceListId: localDoc.priceListId || undefined,
          items: normalizedItems,
          subtotal: localDoc.subtotal,
          discountAmount: localDoc.discountAmount,
          taxAmount: localDoc.taxAmount,
          total: localDoc.total,
          extraCharges,
          ...legacyExtraFields,
          deliveryDescription: String(localDoc.deliveryDescription || '').trim() || null,
          deliveryAmount: Math.max(0, Number(localDoc.deliveryAmount || 0)),
           status: 'ACTIVE',
           warehouseId: localDoc.warehouseId || null,
         } as any);

        try {
          const customerName = customers.find(c => c.id === localDoc.customerId)?.name || 'Cliente';
          const recurrentRef = String((created as any)?.number || '').trim() || 'Factura recurrente';
          await recurringExpensesService.create({
            description: `Factura recurrente ${recurrentRef} - ${customerName}`,
            category: 'VENTAS_RECURRENTE',
            frequency: String(localDoc.frequency || 'MONTHLY').toLowerCase(),
            intervalDays: localDoc.intervalDays,
            dayOfMonth: localDoc.dayOfMonth,
            startDate: normalizedStartDate,
            endDate: normalizedEndDate,
            nextDate: calculatedNextInvoiceDate,
            amount: Number(localDoc.total || 0),
            currency: localDoc.currency || 'NIO',
            exchangeRate: Number(localDoc.exchangeRate || globalRate),
            status: 'ACTIVE',
            sourceRecurringInvoiceId: created.id,
            sourceRecurringInvoiceRef: recurrentRef,
          } as any);
        } catch {
          toast.warning('Factura creada, pero no se pudo vincular automáticamente a Gastos Recurrentes');
        }
        toast.success('Factura recurrente creada', { id: saveToastId });
      } else {
        const { accountId: _ignoredAccountId, ...updatePayload } = localDoc;
        await handleUpdate(localDoc.id, {
          ...updatePayload,
          startDate: normalizedStartDate,
          endDate: normalizedEndDate,
          ...(scheduleChanged ? { nextInvoiceDate: calculatedNextInvoiceDate } : {}),
          items: normalizedItems,
        } as any);
        toast.success('Factura recurrente actualizada', { id: saveToastId });
      }
      clearSalesEditorDraft(salesDraftStorageKey);
      localDocRef.current = null;
      setIsCreating(false); setEditingId(null); commitLocalDoc(null); onRefresh();
    } catch (e: any) { toast.error(e?.response?.data?.message || e?.message || 'No se pudo guardar', { id: saveToastId }); }
  };

  const formatDateSafe = (dateStr: string) => {
    if (!dateStr) return 'N/A';
    const clean = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    const [y, m, d] = clean.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    return new Date(y, m - 1, d).toLocaleDateString();
  };

  const columns: ColumnDef<RecurringInvoice>[] = [
    { key: 'number', header: 'N° factura recurrente', width: '190px',
      render: (_, row) => (
        <span 
          className={cn(
            "text-xs font-black font-mono text-primary group-hover:underline",
            canPerform('SALES_RECURRING', 'edit') ? "cursor-pointer" : "cursor-default"
          )} 
          onClick={() => setDetailRecurring(row)}
        >
          {row.number || 'Sin número'}
        </span>
      )
    },
    { key: 'customer', header: 'Cliente', render: (_, row) => <span className="text-[13px] font-bold text-foreground">{row.customer?.name || 'Cliente'}</span> },
    { key: 'startDate', header: 'Fecha de inicio', render: (val) => <span className="text-xs font-medium text-muted-foreground">{formatDateSafe(val)}</span> },
    { key: 'status', header: 'Estado', width: '110px', render: (val) => { const opt = statusOptions.find(o => o.value === (val||'').toUpperCase());
      return <Badge variant="outline" className={cn("text-[9px] font-black uppercase tracking-widest px-2 py-0.5 border-none shadow-none", opt?.color || 'bg-muted/20 text-muted-foreground')}>{opt?.label || val}</Badge>; } },
    { key: 'total', header: 'Monto Ciclo', width: '150px',
      render: (val, row) => (
        <span className="text-[13px] font-black tabular-nums text-foreground">
          {formatConvertedAmount(Number(val || 0), (row as any).currency, (row as any).exchangeRate)}
        </span>
      ) },
    { key: 'frequency', header: 'Frecuencia', width: '190px', editable: canPerform('SALES_RECURRING', 'edit'), type: 'select', options: frequencyOptions,
      render: (val) => <Badge variant="secondary" className="text-[9px] font-black uppercase tracking-widest bg-blue-500/10 text-blue-500 border-none">{getRecurrenceFrequencyLabel(val)}</Badge> },
    { key: 'nextInvoiceDate', header: 'Próxima Fecha', render: (val) => <div className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground"><Calendar className="size-3" />{formatDateSafe(val)}</div> },
  ];

  const activeRecurringInBaseCurrency = activeRecurringGroups.reduce((acc, group) => {
    const factor = getMonthlyRecurrenceFactor(group.frequency, group.intervalDays);
    return acc + (group.baseTotalCount === group.count && group.baseTotal !== null
      ? group.baseTotal * factor
      : toBaseAmount(group.total, group.currency, group.exchangeRate) * factor);
  }, 0);
  const activeRecurringOriginalBreakdown = Object.values(activeRecurringGroups.reduce((acc, group) => {
    const currency = normalizeCurrency(group.currency, baseCurrency) as SupportedCurrency;
    const current = acc[currency] || { currency, amount: 0, count: 0 };
    current.amount += group.total * getMonthlyRecurrenceFactor(group.frequency, group.intervalDays);
    current.count += group.count;
    acc[currency] = current;
    return acc;
  }, {} as Record<SupportedCurrency, { currency: SupportedCurrency; amount: number; count: number }>));
  const recurringBreakdown = activeRecurringOriginalBreakdown.length
    ? activeRecurringOriginalBreakdown
    : [{ currency: baseCurrency as SupportedCurrency, amount: activeRecurringInBaseCurrency, count: 0 }];
  const upcomingIn7Days = statusFilter === 'ALL' || statusFilter === 'ACTIVE' ? Number(summaryData?.upcomingCount || 0) : 0;
  const annualRunRateInBaseCurrency = activeRecurringInBaseCurrency * 12;
  const recurringMoneyKpis = displayMode === 'ORIGINAL'
    ? recurringBreakdown.map((item) => ({
      currency: normalizeCurrency(item.currency, baseCurrency) as SupportedCurrency,
      mrr: formatExplicitAmount(item.amount, normalizeCurrency(item.currency, baseCurrency) as SupportedCurrency),
      arr: formatExplicitAmount(item.amount * 12, normalizeCurrency(item.currency, baseCurrency) as SupportedCurrency),
    }))
    : [{
      currency: displayCurrency,
      mrr: formatConvertedAmount(activeRecurringInBaseCurrency, baseCurrency),
      arr: formatConvertedAmount(annualRunRateInBaseCurrency, baseCurrency),
    }];
  // ─── INLINE EDITOR ─────────────────────────────────────────────────────
  if ((editingId || isCreating) && localDoc) {
    const recurringStatus = String(localDoc.status || '').toUpperCase();
    const canEditDocument = isCreating || ['ACTIVE', 'PAUSED'].includes(recurringStatus);
    return (
      <div className="space-y-6 animate-in slide-in-from-right duration-300" data-tour="sales-form-title">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => { clearSalesEditorDraft(salesDraftStorageKey); localDocRef.current = null; setEditingId(null); setIsCreating(false); commitLocalDoc(null); }} className="rounded-full"><ChevronLeft className="size-5" /></Button>
            <div>
              <h2 className="nh-module-title">{isCreating ? 'Nueva recurrente' : `Factura #${localDoc.id?.slice(0, 8)}`}</h2>
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">{isCreating ? 'Configurar programación' : 'Editar programación'}</p>
            </div>
          </div>
          <SalesActionTooltips documentLabel="factura recurrente"><div className="flex items-center gap-3" data-tour="sales-form-actions">
            <SalesViewTutorial view="recurring" context="form" />
            {canEditDocument && canPerform('SALES_RECURRING', 'edit') && (
              <>
                {!isCreating && ['ACTIVE', 'PAUSED'].includes(String(localDoc?.status || '').toUpperCase()) && canPerform('SALES_RECURRING', 'cancel') && <Button variant="outline" className="rounded-xl border-rose-500/50 text-rose-500 hover:bg-rose-700 hover:text-white font-black uppercase text-[10px] tracking-widest px-4"
                  onClick={() => { setCancelReason(''); setCancelReasonAttempted(false); setPendingDeleteIds([String(localDoc.id)]); }}><Ban className="size-3 mr-2" /> Anular</Button>}
                <Button className="rounded-xl bg-primary shadow-xl shadow-primary/20 text-primary-foreground font-black uppercase text-[10px] tracking-widest px-6" onClick={handleSave}>
                  <Save className="mr-2 size-4" />Guardar
                </Button>
              </>
            )}
          </div></SalesActionTooltips>
        </div>
        {!canEditDocument && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">Esta programación ya finalizó o fue cancelada. Se muestra en modo consulta y las facturas ya generadas se conservan.</div>}

        <fieldset disabled={!canEditDocument} className="contents">
        <div className="grid md:grid-cols-2 gap-4">
          <Card className="rounded-2xl border-border/50" data-tour="sales-form-data">
            <CardContent className="p-6 space-y-3">
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Datos de Factura Recurrente</p>
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div><p className="text-[10px] text-muted-foreground mb-1">Cliente</p>
                  <Combobox 
                    options={(customers || [])
                      .filter(c => (c.status || '').toUpperCase() === 'ACTIVE' || c.id === localDoc?.customerId)
                      .map(c => ({ label: getCustomerDisplayName(c), value: c.id, description: getCustomerPickerDescription(c) || 'Sin datos adicionales' }))}
                    value={localDoc?.customerId || ''} 
                    onChange={(val) => { const customer = customers?.find((entry) => entry.id === val); const priceListId = customer?.priceListId || null; const items = (localDoc?.items || []).map((item: any) => item.productId ? { ...item, priceListId, unitPrice: 0, total: 0, priceMissing: false } : { ...item, priceListId }); if (hasSalesProductPriceListConflicts(items, priceListId)) { toast.error('No se puede aplicar esta lista: hay productos repetidos con la misma lista de precios.'); return; } setLocalDoc({ ...localDoc, customerId: val, priceListId, items }); }}
                    placeholder="Seleccionar Cliente" 
                  /></div>
                <SalesWarehouseSelect
                  warehouses={warehouses}
                  value={localDoc?.warehouseId}
                  onChange={(warehouseId) => setLocalDoc({ ...localDoc, warehouseId })}
                  required={(localDoc?.items || []).some((item: any) => item.productId && resolveItemType(item) !== 'SERVICE')}
                  helpText="Cada factura generada usará esta bodega de salida."
                />
                <RecurrenceScheduleFields
                  frequency={localDoc?.frequency}
                  intervalDays={localDoc?.intervalDays}
                  dayOfMonth={localDoc?.dayOfMonth}
                  startDate={localDoc?.startDate}
                  disabled={!canEditDocument}
                  onChange={(schedule) => setLocalDoc((current) => current ? {
                    ...current,
                    ...schedule,
                    nextInvoiceDate: calculateNextInvoiceDate(
                      schedule.frequency,
                      current.startDate || '',
                      schedule.intervalDays,
                      schedule.dayOfMonth,
                      isCreating ? undefined : getLocalTodayInputValue(),
                    ),
                  } : current)}
                />
                <div><p className="text-[10px] text-muted-foreground mb-1">Fecha Inicio</p>
                  <Input
                    type="date"
                    value={toDateInputValue(localDoc?.startDate)}
                    onChange={(e) => {
                      const newStartDate = e.target.value;
                      const nextInvoiceDate = calculateNextInvoiceDate(
                        localDoc?.frequency || 'MONTHLY',
                        newStartDate,
                        localDoc?.intervalDays,
                        localDoc?.dayOfMonth,
                        isCreating ? undefined : getLocalTodayInputValue(),
                      );
                      setLocalDoc({ ...localDoc, startDate: newStartDate, nextInvoiceDate, ...(isCreating && !localDoc?.dayOfMonth ? { dayOfMonth: new Date(`${newStartDate}T00:00:00`).getDate() } : {}) });
                    }}
                    className="h-8 text-xs"
                  /></div>
                <div><p className="text-[10px] text-muted-foreground mb-1">Fecha Fin (Opcional)</p>
                  <Input type="date" value={toDateInputValue(localDoc?.endDate)} onChange={(e) => setLocalDoc({ ...localDoc, endDate: e.target.value })} className="h-8 text-xs" /></div>
                <div className="col-span-2"><p className="text-[10px] text-muted-foreground mb-1">Próxima Fecha de Facturación (calculada)</p>
                  <Input value={formatDateSafe(localDoc?.nextInvoiceDate || '')} disabled className="h-8 text-xs font-bold bg-muted/20" /></div>
                <div className="col-span-2"><p className="text-[10px] text-muted-foreground mb-1">Moneda de la transacción</p>
                  <Select value={localDoc?.currency || 'NIO'} onValueChange={(currency) => {
                    const exchangeRate = currency === 'NIO' ? 1 : Number(globalRate || 1);
                    const previousCurrency = localDoc?.currency || 'NIO';
                    const previousRate = previousCurrency === 'NIO' ? 1 : Number(localDoc?.exchangeRate || globalRate || 1);
                    const convertedItems = (localDoc?.items || []).map((item: any) => {
                      const basePrice = previousCurrency === 'USD' ? Number(item.unitPrice || 0) * previousRate : Number(item.unitPrice || 0);
                      return { ...item, unitPrice: currency === 'USD' ? basePrice / exchangeRate : basePrice };
                    });
                    const calc = recalcTotals(convertedItems);
                    setLocalDoc({ ...localDoc, currency, exchangeRate, ...calc });
                  }}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Seleccionar moneda" /></SelectTrigger>
                    <SelectContent><SelectItem value="NIO">Córdobas (C$)</SelectItem><SelectItem value="USD">Dólares ($)</SelectItem></SelectContent>
                  </Select>
                  <p className="mt-1 text-[10px] text-muted-foreground/70">Tasa configurada: <span className="font-bold">{localDoc?.currency === 'NIO' ? '1.00' : Number(localDoc?.exchangeRate || globalRate || 1).toFixed(2)}</span></p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-border/50" data-tour="sales-form-summary">
            <CardContent className="p-6 space-y-3">
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Resumen por Ciclo</p>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/50 bg-muted/10 p-2 text-[10px] font-black uppercase tracking-widest">
                <span className="text-muted-foreground">Aplicar impuestos/descuentos:</span>
                <Button type="button" size="sm" variant={pricingMode === 'global' ? 'default' : 'outline'} className="h-7 rounded-lg px-2 text-[10px]" onClick={() => {
                  const nextMode = 'global';
                  setPricingMode(nextMode);
                  setLocalDoc({ ...localDoc, ...recalcTotals(localDoc.items || [], nextMode) });
                }}>Global</Button>
                <Button type="button" size="sm" variant={pricingMode === 'individual' ? 'default' : 'outline'} className="h-7 rounded-lg px-2 text-[10px]" onClick={() => {
                  const nextMode = 'individual';
                  setPricingMode(nextMode);
                  setLocalDoc({ ...localDoc, ...recalcTotals(localDoc.items || [], nextMode) });
                }}>Por producto</Button>
              </div>
              <div className="space-y-3">
                <div className="flex justify-between items-center text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-black">{formatConvertedAmount(Number(localDoc?.subtotal || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}</span></div>
                <div className="flex justify-between items-center text-sm"><span className="text-muted-foreground">Descuento</span><div className="flex items-center gap-2 text-rose-500">
                  {pricingMode === 'global' && <><Input type="number" min="0" max="100" value={localRates.dRate || ''} onChange={(event) => {
                    const dRate = Math.min(100, Math.max(0, Number(event.target.value) || 0));
                    setLocalRates((prev) => ({ ...prev, dRate }));
                    setLocalDoc({ ...localDoc, ...recalcTotals(localDoc.items || [], 'global', { ...localRates, dRate }) });
                  }} className="h-8 w-16 text-right text-xs" /><span>%</span></>}
                  - {formatConvertedAmount(Number(localDoc?.discountAmount || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}
                </div></div>
                <div className="flex justify-between items-center text-sm"><span className="text-muted-foreground">IVA</span><div className="flex items-center gap-2">
                  {pricingMode === 'global' && <label className="flex h-8 items-center gap-1.5 rounded-md bg-muted/30 px-2 text-xs font-black"><input type="checkbox" checked={Number(localRates.tRate || 0) > 0} onChange={(event) => {
                    const tRate = event.target.checked ? 15 : 0;
                    setLocalRates((prev) => ({ ...prev, tRate }));
                    setLocalDoc({ ...localDoc, ...recalcTotals(localDoc.items || [], 'global', { ...localRates, tRate }) });
                  }} /> Aplicar 15%</label>}
                  {formatConvertedAmount(Number(localDoc?.taxAmount || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}
                </div></div>
                {getSalesExtraChargesPayload(localDoc).map((charge, index) => <div key={`extra-summary-${index}`} className="flex justify-between items-center text-sm"><span className="text-muted-foreground">{charge.description || `Coste extra ${index + 1}`}</span><span>{formatConvertedAmount(Number(charge.amount || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}</span></div>)}
                {Number(localDoc?.deliveryAmount || 0) > 0 && <div className="flex justify-between items-center text-sm"><span className="text-muted-foreground">{localDoc?.deliveryDescription || 'Delivery'}</span><span>{formatConvertedAmount(Number(localDoc.deliveryAmount || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}</span></div>}
                <div className="flex justify-between items-center text-base border-t pt-3 border-border/50"><span className="font-black">Total por Ciclo</span>
                  <span className="text-primary font-black text-lg">{formatConvertedAmount(Number(localDoc?.total || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}</span></div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="rounded-2xl border-border/50" data-tour="sales-form-items">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-4">
              <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Productos / Servicios</p>
              <div className="flex flex-wrap gap-2">
              {(['PRODUCT', 'SERVICE'] as const).map((itemType) => <SalesCustomerActionButton key={itemType} type="button" variant="outline" size="sm" customerSelected={Boolean(localDoc?.customerId)} onClick={() => {
                const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                const newItems = [...(localDoc.items || []), { id: itemId, itemType, productId: '', serviceName: '', description: '', quantity: 1, unitPrice: 0, taxRate: 0, discount: 0, total: 0 }];
                setLocalDoc({ ...localDoc, items: newItems });
                setSalesProductPickerItemId(itemId);
              }} className="h-8 rounded-xl text-[10px] font-black uppercase tracking-widest"><Plus className="size-3 mr-2" /> Agregar {itemType === 'PRODUCT' ? 'Producto' : 'Servicio'}</SalesCustomerActionButton>)}
                <SalesCustomerActionButton type="button" variant="outline" size="sm" customerSelected={Boolean(localDoc?.customerId)} onClick={() => updateRecurringExtraCharges([...normalizeSalesExtraCharges(localDoc), { id: `extra-${Date.now()}`, description: '', amount: 0 }])} className="h-8 rounded-xl text-[10px] font-black uppercase tracking-widest"><Plus className="size-3 mr-2" /> Agregar coste extra</SalesCustomerActionButton>
                <SalesCustomerActionButton type="button" variant="outline" size="sm" customerSelected={Boolean(localDoc?.customerId)} disabled={Boolean(localDoc?.customerId) && (Number(localDoc?.deliveryAmount || 0) > 0 || Boolean(String(localDoc?.deliveryDescription || '').trim()))} title={Number(localDoc?.deliveryAmount || 0) > 0 || Boolean(String(localDoc?.deliveryDescription || '').trim()) ? 'Solo se permite un delivery por factura recurrente' : undefined} onClick={() => updateRecurringDelivery({ deliveryDescription: 'Delivery', deliveryAmount: 0 })} className="h-8 rounded-xl text-[10px] font-black uppercase tracking-widest"><Plus className="size-3 mr-2" /> Agregar delivery</SalesCustomerActionButton>
              </div>
            </div>
            <div className="space-y-2">
              <div className="hidden xl:grid grid-cols-12 gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground px-2">
                <div className={cn('sales-line-product-header sales-quote-line-product-header col-span-7', pricingMode === 'individual' && 'xl:col-span-5', productLineLayoutClass)}>
                  <span>Producto</span>
                  {showPriceListColumn && <span>Lista de precios</span>}
                </div>{pricingMode === 'individual' && <div className="col-span-2 flex gap-1.5"><span className="flex-1">Aplicar</span><span className="flex-1 text-right">Desc.</span></div>}<div className="col-span-1 text-right">Cant.</div><div className={cn('col-span-2 text-right', pricingMode === 'individual' && 'xl:col-span-1')}>Precio U.</div>{pricingMode === 'individual' && <div className="col-span-2 text-right xl:col-span-1">IVA</div>}<div className="col-span-2 text-right">Total</div>
              </div>
              {(localDoc.items || []).map((item: any, idx: number) => {
                const product = findProductForItem(item);
                const itemType = resolveItemType(item);
                return (
                <div key={item.id || idx} data-item-layout="standard" data-pricing-mode={pricingMode} className="sales-item-row grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border/50 bg-muted/5 p-3 items-start xl:grid-cols-12 xl:gap-2 xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0">
                  <div data-item-role="product-area" className={cn('min-w-0 xl:col-span-7', pricingMode === 'individual' && 'xl:col-span-5')}>
                    <div className={cn('sales-line-product-fields sales-quote-line-product-fields', productLineLayoutClass)}>
                      <div data-item-role="product-picker" className="sales-line-product-picker min-w-0">
                        <SalesProductPicker
                          otherLocationsPermissionModule="SALES_RECURRING"
                          products={getItemCatalog(item) as SalesCatalogItem[]}
                          value={item.productId || ''}
                          disabled={Boolean(localDoc?.customerId) && productsLoading}
                          customerSelected={Boolean(localDoc?.customerId)}
                          itemType={itemType === 'SERVICE' ? 'SERVICE' : 'PRODUCT'}
                          warehouseId={localDoc?.warehouseId}
                          variantId={item.variantId}
                          catalogLoading={productsLoading}
                          catalogError={productsError}
                          showSelectedVariant={false}
                          showSelectedStock={false}
                          open={salesProductPickerItemId === String(item.id || idx)}
                          onOpenChange={(open) => setSalesProductPickerItemId(open ? String(item.id || idx) : null)}
                          onChange={(value, variant) => handleCatalogItemChange(idx, value, variant)}
                          placeholder={resolveItemType(item) === 'SERVICE' ? 'Seleccionar servicio...' : 'Seleccionar producto...'}
                        />
                      </div>
                      {itemType !== 'SERVICE' && <SalesVariantSelect
                        className="sales-line-variant sales-quote-line-variant-column"
                        labelLayout="stacked"
                        showLabel={false}
                        compactDisplay
                        placeholder="Seleccionar variante"
                        product={product}
                        warehouseId={localDoc?.warehouseId}
                        value={item.variantId}
                        onChange={(variantId, variant) => setLocalDoc({
                          ...localDoc,
                          items: (localDoc.items || []).map((line: any, lineIndex: number) => lineIndex === idx
                            ? { ...line, variantId, variantSku: variant?.sku || null, variantName: variant?.name || null, variantAttributes: variant?.attributes || null }
                            : line),
                        } as any)}
                      />}
                      {item.productId && <SalesLinePriceListSelect
                        className="sales-line-price-list sales-quote-line-price-column"
                        labelLayout="stacked"
                        labelText="Lista de precios"
                        productId={item.productId}
                        variantId={item.variantId}
                        productCode={findProductForItem(item)?.code || item.code}
                        productName={item.description}
                        itemType={item.itemType}
                        value={item.priceListId}
                         defaultPriceListId={localDoc?.priceListId}
                         lineItems={localDoc?.items || []}
                         lineIndex={idx}
                        currency={localDoc?.currency}
                        exchangeRate={Number(localDoc?.exchangeRate || globalRate || 1)}
                        onChange={(priceListId, result) => handlePriceListChange(idx, priceListId, result)}
                      />}
                    </div>
                    {item.productId && product && itemType !== 'SERVICE' && (
                      <SalesWarehouseStockHint
                        product={product}
                        warehouses={warehouses}
                        warehouseId={localDoc?.warehouseId}
                        variantId={item.variantId}
                        className="mt-1 basis-full"
                      />
                    )}
                    {item.priceMissing && <PriceMissingBadge className="mt-1" />}
                  </div>
                  {pricingMode === 'individual' && <div className="col-span-2 flex min-w-0 flex-wrap items-start gap-1.5 text-[10px] xl:col-span-2">
                    <label className="flex h-9 items-center gap-1 rounded-md bg-muted/30 px-2 font-black"><input type="checkbox" checked={Number(item.taxRate || 0) > 0} onChange={(event) => {
                      const ni = [...(localDoc.items || [])];
                      ni[idx] = { ...ni[idx], taxRate: event.target.checked ? 15 : 0 };
                      const recalculated = recalcTotals(ni, 'individual');
                      setLocalDoc({ ...localDoc, ...recalculated });
                      if (!isCreating) void handleUpdate(localDoc!.id, recalculated as any);
                    }} /> IVA 15%</label>
                    <div className="relative min-w-0 flex-1">
                      <Input type="number" min="0" max="100" value={item.discount || ''} onChange={(event) => {
                        const ni = [...(localDoc.items || [])];
                        ni[idx] = { ...ni[idx], discount: Math.min(100, Math.max(0, Number(event.target.value) || 0)) };
                        const recalculated = recalcTotals(ni, 'individual');
                        setLocalDoc({ ...localDoc, ...recalculated });
                        if (!isCreating) void handleUpdate(localDoc!.id, recalculated as any);
                      }} className="w-full pr-6 text-left text-xs" />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">%</span>
                    </div>
                  </div>}
                  <div className="col-span-1"><Input type="number" min="0" showStepper step={unitAllowsFractions((item as any).unit || products.find((product) => product.id === item.productId)?.unit, measureUnits) ? 'any' : '1'} numericKind={unitAllowsFractions((item as any).unit || products.find((product) => product.id === item.productId)?.unit, measureUnits) ? 'decimal' : 'integer'} value={Number(item.quantity) || ''} onChange={(e) => {
                    const ni = [...(localDoc.items || [])]; ni[idx] = { ...ni[idx], quantity: Number(e.target.value), total: Number(e.target.value) * Number(ni[idx].unitPrice || 0) };
                      const calc = recalcTotals(ni); setLocalDoc({ ...localDoc, ...calc }); }} /></div>
                  <div className={cn("col-span-2", pricingMode === 'individual' && "xl:col-span-1")}><Input type="text" value={item.unitPrice === undefined || item.unitPrice === null ? '' : formatSalesAmount(item.unitPrice)} readOnly className="bg-muted/20 text-right" onChange={(e) => {
                    const ni = [...(localDoc.items || [])]; ni[idx] = { ...ni[idx], unitPrice: Number(e.target.value), total: Number(ni[idx].quantity || 1) * Number(e.target.value) };
                      const calc = recalcTotals(ni); setLocalDoc({ ...localDoc, ...calc }); }} /></div>
                  {pricingMode === 'individual' && (
                    <div className="col-span-2 flex items-center justify-end xl:col-span-1">
                      <Input
                        type="text"
                        readOnly
                        value={formatSalesAmount(((Number(item.quantity || 0) * Number(item.unitPrice || 0)) - (Number(item.quantity || 0) * Number(item.unitPrice || 0) * Number(item.discount || 0) / 100)) * Number(item.taxRate || 0) / 100)}
                        className="h-8 w-16 border-none bg-transparent px-0 text-right text-xs font-black shadow-none focus-visible:ring-0 focus-visible:border-transparent"
                      />
                    </div>
                  )}
                  <div data-item-role="total-actions" className="flex min-w-0 items-center justify-end gap-2 text-right xl:col-span-2"><span className="text-sm font-black">{formatConvertedAmount(Number(item.total || 0), localDoc?.currency || displayCurrency, localDoc?.exchangeRate)}</span><Button variant="ghost" size="icon" className="size-6 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500 rounded-md"
                    onClick={() => { const ni = [...(localDoc.items || [])]; ni.splice(idx, 1); const calc = recalcTotals(ni); setLocalDoc({ ...localDoc, ...calc }); }}><Trash2 className="size-3" /></Button></div>
                </div>
                );
              })}
              {(!localDoc.items || localDoc.items.length === 0) && <div className="text-center py-6 text-xs text-muted-foreground/50 italic border border-dashed border-border/50 rounded-xl bg-muted/10">Sin ítems. Haz clic en "Agregar Item".</div>}
            </div>
            {(normalizeSalesExtraCharges(localDoc).length > 0 || String(localDoc?.deliveryDescription || '').trim() || Number(localDoc?.deliveryAmount || 0) > 0) && <div className="mt-6 grid gap-3 border-t border-border/50 pt-5 md:grid-cols-2">
              {normalizeSalesExtraCharges(localDoc).map((charge, index) => <div key={charge.id} className="rounded-xl border border-border/50 bg-muted/10 p-3">
                <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Coste extra {index + 1}</span><Button type="button" variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-rose-500" aria-label={`Eliminar coste extra ${index + 1}`} onClick={() => updateRecurringExtraCharges(normalizeSalesExtraCharges(localDoc).filter((entry) => entry.id !== charge.id))}><Trash2 className="size-3.5" /></Button></div>
                <div className="grid gap-2 sm:grid-cols-[1fr_130px]"><Input value={charge.description} placeholder="Descripción" onChange={(event) => updateRecurringExtraCharges(normalizeSalesExtraCharges(localDoc).map((entry) => entry.id === charge.id ? { ...entry, description: event.target.value } : entry))} /><Input type="number" min="0" step="0.01" value={charge.amount || ''} placeholder="Monto" onChange={(event) => updateRecurringExtraCharges(normalizeSalesExtraCharges(localDoc).map((entry) => entry.id === charge.id ? { ...entry, amount: Math.max(0, Number(event.target.value) || 0) } : entry))} currencyPrecision /></div>
              </div>)}
              {(String(localDoc?.deliveryDescription || '').trim() || Number(localDoc?.deliveryAmount || 0) > 0) && <div className="rounded-xl border border-border/50 bg-muted/10 p-3">
                <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Delivery</span><Button type="button" variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-rose-500" aria-label="Eliminar delivery" onClick={() => updateRecurringDelivery({ deliveryDescription: null, deliveryAmount: 0 })}><Trash2 className="size-3.5" /></Button></div>
                <div className="grid gap-2 sm:grid-cols-[1fr_130px]"><Input value={localDoc.deliveryDescription || ''} placeholder="Descripción del delivery" onChange={(event) => updateRecurringDelivery({ deliveryDescription: event.target.value })} /><Input type="number" min="0" step="0.01" value={localDoc.deliveryAmount || ''} placeholder="Monto" onChange={(event) => updateRecurringDelivery({ deliveryAmount: Math.max(0, Number(event.target.value) || 0) })} currencyPrecision /></div>
              </div>}
            </div>}
          </CardContent>
        </Card>
  
      
        </fieldset>
      </div>
  );
}

  // ─── TABLE VIEW ─────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div><div className="flex min-w-0 items-center gap-2"><h2 className="nh-module-title text-foreground" data-tour="sales-list-title">Facturación Recurrente</h2><SalesViewTutorial view="recurring" /></div>
      </div>
      <div className="space-y-2" data-tour="sales-list-kpis" aria-busy={Boolean(summaryLoading)}>
        <KpiSummaryNotice loading={summaryLoading} error={summaryError} />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryAvailable ? recurringMoneyKpis.map((kpi) => <SalesKpiCard key={`mrr-${kpi.currency}`} title={`MRR Activo (${kpi.currency})`} value={kpi.mrr} icon={RotateCcw} color="text-primary" bg="bg-primary/10" />) : <SalesKpiCard title="MRR Activo" value="—" icon={RotateCcw} color="text-primary" bg="bg-primary/10" />}
        <SalesKpiCard title="Próximas 7 días" value={summaryAvailable ? upcomingIn7Days : '—'} icon={Calendar} color="text-primary" bg="bg-primary/10" />
        <SalesKpiCard title="Activas" value={summaryAvailable ? summaryGroups.filter((group) => group.status === 'ACTIVE').reduce((sum, group) => sum + group.count, 0) : '—'} icon={Clock} color="text-primary" bg="bg-primary/10" active={statusFilter === 'ACTIVE'} onClick={() => setStatusFilter(statusFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE')} />
        {summaryAvailable ? recurringMoneyKpis.map((kpi) => <SalesKpiCard key={`arr-${kpi.currency}`} title={`ARR (${kpi.currency})`} value={kpi.arr} icon={TrendingUp} color="text-primary" bg="bg-primary/10" />) : <SalesKpiCard title="ARR" value="—" icon={TrendingUp} color="text-primary" bg="bg-primary/10" />}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <SalesListToolbar
          searchPlaceholder="Buscar suscripción..."
          searchValue={searchTerm}
          onSearchChange={(value) => { setSearchTerm(value); onSearchChange?.(value); }}
          moreLabel="Facturas recurrentes"
          notificationAction={salesAlert && <PurchaseAlertsButton alert={salesAlert} sectionLabel="ventas" storageNamespace="erp-sales-alerts" onItemSelect={setHighlightedAlertId} showLabel buttonLabel="Novedades" />}
          preferenceKey="sales.recurring-invoices"
          columnOptions={columns.map((column) => ({ key: String(column.key), label: column.header }))}
          filterActive={statusFilter !== 'ALL' || Boolean(dateFrom || dateTo) || layoutMode !== 'table'}
          filters={<>
            <label className="min-w-0 space-y-1.5">
              <span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Estado</span>
              <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                <SelectTrigger aria-label="Filtrar facturas recurrentes por estado" className="h-10 w-full rounded-xl border-border/50 bg-background/50 px-3 text-xs font-bold uppercase tracking-widest"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="ALL">Todas</SelectItem><SelectItem value="ACTIVE">Activas</SelectItem></SelectContent>
              </Select>
            </label>
            <div className="min-w-0 space-y-1.5 sm:col-span-2 xl:col-span-2">
              <span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fecha de creación</span>
              <SalesDateRangeFilter dateFrom={dateFrom} dateTo={dateTo} onChange={onDateRangeChange || (() => undefined)} />
            </div>
            <label className="min-w-0 space-y-1.5">
              <span className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">Vista</span>
              <ViewLayoutSelect preferenceKey="sales.recurring-invoices" value={layoutMode} onChange={(value) => setLayoutMode(value === 'kanban' ? 'table' : value)} ariaLabel="Elegir distribución de facturas recurrentes" className="w-full" />
            </label>
          </>}
          createAction={canPerform('SALES_RECURRING', 'create') && (
              <Button onClick={startNew} data-toolbar-role="primary" className="bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase text-[10px] tracking-widest px-4 h-10 rounded-xl gap-2 shadow-xl shadow-primary/20 border border-primary/20">
                <Plus className="size-4" /> Agregar Factura Recurrente</Button>
          )}
        />
        <EditableDataTable preferenceKey="sales.recurring-invoices" data={filtered}
          showColumnVisibility={false}
          applySavedColumnVisibility
          pagination={pagination}
          bulkAction="cancel"
          showSelection={canPerform('SALES_RECURRING', 'cancel')}
          isRowSelectable={(row) => canPerform('SALES_RECURRING', 'cancel') && ['ACTIVE', 'PAUSED'].includes(String(row.status || '').toUpperCase())}
          onBulkDelete={canPerform('SALES_RECURRING', 'cancel') ? async (ids) => { if (!canPerform('SALES_RECURRING', 'cancel')) return; const validIds = ids.map(String).filter((id) => !id.startsWith('new-')); if (!validIds.length) return; setCancelReason(''); setCancelReasonAttempted(false); setPendingDeleteIds(validIds); } : undefined}
          columns={columns} onRowUpdate={handleUpdate} showRowEditAction={false} onRowClick={(row) => setDetailRecurring(row)} isLoading={loading} actionsWidth="w-28" fitContent showHorizontalControls
          layoutMode={layoutMode}
          verticalScroll
          highlightedRowId={highlightedAlertId}
          actions={(row) => (
            <div className="flex items-center gap-1" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
               <SalesActionTooltip label="Abrir factura recurrente"><Button type="button" aria-label={`Ver factura recurrente ${row.number || ''}`} variant="ghost" size="icon" className="size-8 rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors" onClick={() => setDetailRecurring(row)}><Eye className="size-4" /></Button></SalesActionTooltip>
               {canPerform('SALES_RECURRING', 'cancel') && ['ACTIVE', 'PAUSED'].includes((row.status||'').toUpperCase()) && (
                 <SalesActionTooltip label="Cancelar factura recurrente"><Button aria-label="Anular factura recurrente" variant="ghost" size="icon" className="size-8 rounded-lg text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500 transition-colors" onClick={() => { setCancelReason(''); setCancelReasonAttempted(false); setPendingDeleteIds([row.id]); }}><Ban className="size-4" /></Button></SalesActionTooltip>
               )}
            </div>
          )}
        />
      </div>
      <SalesDocumentDetailSheet
        key={detailRecurring?.id || 'recurring-detail'}
        document={detailRecurring ? buildRecurringPanel(detailRecurring) : null}
        entity="RECURRING_INVOICE"
        open={Boolean(detailRecurring)}
        onClose={() => setDetailRecurring(null)}
        onOpenDocument={() => {
          if (!detailRecurring) return;
          setDetailRecurring(null);
          setEditingId(detailRecurring.id);
        }}
        extraActions={detailRecurring ? <>
          {canPerform('SALES_RECURRING', String(detailRecurring.status || '').toUpperCase() === 'ACTIVE' ? 'pause' : 'resume') && ['ACTIVE', 'PAUSED'].includes(String(detailRecurring.status || '').toUpperCase()) && <Button type="button" className="rounded-xl bg-primary text-primary-foreground" onClick={() => toggleStatus(detailRecurring)}>{String(detailRecurring.status || '').toUpperCase() === 'ACTIVE' ? <Pause className="mr-2 size-4" /> : <Play className="mr-2 size-4" />}{String(detailRecurring.status || '').toUpperCase() === 'ACTIVE' ? 'Pausar' : 'Reanudar'}</Button>}
          {canPerform('SALES_RECURRING', 'cancel') && ['ACTIVE', 'PAUSED'].includes(String(detailRecurring.status || '').toUpperCase()) && <Button type="button" variant="outline" className="rounded-xl border-rose-500/30 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" onClick={() => { setDetailRecurring(null); setCancelReason(''); setCancelReasonAttempted(false); setPendingDeleteIds([detailRecurring.id]); }}><Ban className="mr-2 size-4" />Anular</Button>}
        </> : undefined}
        onDownloadPdf={canPerform('SALES_RECURRING', 'export') ? (format) => { if (detailRecurring) void handleExportPDF(detailRecurring, format); } : undefined}
      />
      <ConfirmDialog
              open={pendingDeleteIds !== null}
              onOpenChange={(open) => { if (!open && !deleteLoading) { setPendingDeleteIds(null); setCancelReason(''); setCancelReasonAttempted(false); } }}
              title={pendingDeleteIds?.length === 1 ? '¿Cancelar factura recurrente?' : `¿Cancelar ${pendingDeleteIds?.length ?? ''} facturas recurrentes?`}
              description="La programación quedará cancelada y se conservarán tanto el contrato como las facturas ya generadas."
              confirmLabel={pendingDeleteIds?.length === 1 ? 'Cancelar factura' : 'Cancelar facturas'}
              variant="destructive"
              loading={deleteLoading}
              children={<RequiredReasonField id="sales-recurring-cancel-reason" label="Motivo de cancelación" value={cancelReason} onChange={setCancelReason} attempted={cancelReasonAttempted} disabled={deleteLoading} />}
              onConfirm={async () => {
                if (!canPerform('SALES_RECURRING', 'cancel')) return;
                if (!pendingDeleteIds?.length) return;
                if (!cancelReason.trim()) { setCancelReasonAttempted(true); return false; }
                const ids = pendingDeleteIds;
                const deleteToastId = toast.loading(ids.length === 1 ? 'Cancelando factura recurrente...' : `Cancelando ${ids.length} facturas recurrentes...`);
                try {
                  setDeleteLoading(true);
                   for (const id of ids) await recurringInvoicesService.cancel(id, cancelReason.trim());
                   toast.success(ids.length === 1 ? 'Factura recurrente cancelada' : 'Facturas recurrentes canceladas', { id: deleteToastId });
                   clearSalesEditorDraft(salesDraftStorageKey);
                   localDocRef.current = null;
                   setEditingId(null);
                  onRefresh();
                } catch (error: any) {
                   const msg = error?.response?.data?.message || error?.message || '';
                  if (msg.includes('foreign') || msg.includes('constraint') || msg.includes('reference') || error?.status === 409) {
                    toast.warning('La cancelación está bloqueada por un registro relacionado. Revisa los documentos y movimientos asociados antes de intentarlo de nuevo.', { id: deleteToastId });
                  } else {
                    toast.apiFailure(error, 'No se pudo cancelar la factura recurrente.', { id: deleteToastId });
                  }
                } finally {
                  setDeleteLoading(false);
                  setPendingDeleteIds(null);
                }
              }}
            />

    </div>
  );
}

