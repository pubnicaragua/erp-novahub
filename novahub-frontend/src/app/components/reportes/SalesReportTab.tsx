import { useState, useMemo, forwardRef, useImperativeHandle } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell, ComposedChart, BarChart, LineChart, Line, Bar, ReferenceLine, LabelList } from 'recharts';
import { invoicesService, paymentsService, salesReturnsService, creditNotesService } from '../../services/ventas.service';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import ExcelJS from 'exceljs';
import { toast } from '@/app/services/toast';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { TrendingUp, ShoppingCart, ArrowUpRight, Activity, Scale, BarChart3, PieChart as PieChartIcon, Users, Eye, Clock, DollarSign, Percent, CalendarDays, AlertTriangle, Package, CreditCard, Receipt, Info } from 'lucide-react';
import { formatCurrencyNumber, formatQuantityNumber, getCurrencySymbol, normalizeCurrency, summarizeAmountsByCurrency, type SupportedCurrency } from '../../utils/currency';
import { unitAllowsFractions, useProductCatalogOptions } from '../inventory/ProductCatalogOptions';
import type { ReportExportRef, ReportProps } from './types';
import { useTenantQuery, fetchAllReportPages } from '../../hooks/useTenantQuery';
import { addExcelCanvasImage, appendDashboardExcelTable, downloadExcelWorkbook, finalizeExcelKpiRows, fitExcelImageDimensions, getBase64Image, prepareExcelCanvasClone, prepareExcelKpiColumns, sanitizeHtml2CanvasOklch, shouldIgnoreExcelCanvasElement } from '../../utils/reportExportUtils';
import { cn } from '../ui/utils';
import { drawReportBrandMeta, drawReportKpiCards, drawReportTable, generateConfiguredReportSectionsPDF, getPdfDesignSettings, getPdfTemplateLogo, pdfDesignPaper, type ConfiguredReportSectionInput } from '../../utils/pdfGenerator';
import { buildReportDownloadFileName } from '../../utils/exportFileNames';
import { showPdfInBrowserPreview } from '../../utils/pdfBrowserPreview';
import { buildReportDateFilters } from '../../utils/report-date-filters';
import { formatCompactChartValue } from '../../utils/chartFormatting';
import type { PdfTemplateChart } from '../../services/pdf-template-definition';
import type { ReportPdfContentMode } from '../../utils/reportPdfTypes';

const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DAY_MS = 86400000;

const STATUS_LABEL: Record<string, string> = {
  PAID: 'Pagada',
  PARTIAL: 'Parcial',
  PENDING: 'Pendiente',
  OVERDUE: 'Vencida',
  REFUNDED: 'Reembolsada',
  CANCELLED: 'Anulada',
  CANCELED: 'Anulada',
};
const STATUS_COLOR: Record<string, string> = {
  PAID: 'bg-emerald-500/10 text-emerald-500',
  PARTIAL: 'bg-amber-500/10 text-amber-500',
  PENDING: 'bg-slate-400/10 text-slate-400',
  OVERDUE: 'bg-rose-500/10 text-rose-500',
  REFUNDED: 'bg-purple-500/10 text-purple-500',
  CANCELLED: 'bg-rose-500/10 text-rose-500',
  CANCELED: 'bg-rose-500/10 text-rose-500',
};

type BucketMode = 'day' | 'week' | 'month';

interface SeriesPoint {
  key: string;
  label: string;
  ventas: number;
  cobrado: number;
  cobradoPeriodo: number;
  acumulado: number;
}

interface CustomerRow {
  name: string;
  ventas: number;
  pct: number;
  facturas: number;
  saldo: number;
  trendPct: number | null;
  lastDate: string | null;
}

interface ProductRow {
  name: string;
  qty: number;
  allowsFractions: boolean;
  revenue: number;
  profit: number;
  margin: number | null;
  priceAvg: number;
  trendPct: number | null;
}

type ModalState =
  | { type: 'invoices' }
  | { type: 'cxc' }
  | { type: 'costs' }
  | { type: 'ajustes' }
  | { type: 'customers' }
  | { type: 'products' }
  | { type: 'uncategorized' }
  | { type: 'customer'; data: CustomerRow }
  | { type: 'product'; data: ProductRow }
  | null;

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function fmtRange(start: Date | null, end: Date | null): string {
  if (!start || !end) return 'período anterior';
  const s = `${start.getDate()} ${MONTH_NAMES[start.getMonth()].toLowerCase()} ${start.getFullYear()}`;
  const e = `${end.getDate()} ${MONTH_NAMES[end.getMonth()].toLowerCase()} ${end.getFullYear()}`;
  return `${s} – ${e}`;
}

function getRangeDates(range: string): { start: Date; prevStart: Date | null; prevEnd: Date | null; durationDays: number | null } {
  const now = new Date();
  const end = endOfDay(now);
  let start: Date;
  switch (range) {
    case 'hoy': start = startOfDay(now); break;
    case 'ultima-semana': start = new Date(end.getTime() - 6 * DAY_MS); break;
    case 'ultimo-mes': start = new Date(end.getTime() - 29 * DAY_MS); break;
    case 'ultimo-trimestre': start = new Date(end.getTime() - 89 * DAY_MS); break;
    case 'ultimo-año': start = new Date(end.getTime() - 364 * DAY_MS); break;
    default: return { start: new Date(0), prevStart: null, prevEnd: null, durationDays: null };
  }
  start = startOfDay(start);
  const durationMs = end.getTime() - start.getTime() + 1;
  const prevEnd = new Date(start.getTime() - 1);
  prevEnd.setHours(23, 59, 59, 999);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);
  prevStart.setHours(0, 0, 0, 0);
  return { start, prevStart, prevEnd, durationDays: Math.round(durationMs / DAY_MS) };
}

function shiftYearClamped(d: Date, years: number): Date {
  const day = Math.min(d.getDate(), new Date(d.getFullYear() - years, d.getMonth() + 1, 0).getDate());
  return new Date(d.getFullYear() - years, d.getMonth(), day, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

function isValidInvoiceStatus(status: unknown): boolean {
  const s = String(status || '').toUpperCase();
  return s !== 'CANCELLED' && s !== 'CANCELED' && s !== 'REFUNDED' && s !== 'REJECTED';
}

function isCreditRecord(inv: any): boolean {
  return String(inv?.type || '').toUpperCase() === 'CREDIT_NOTE' || inv?.isCreditNote === true || inv?.isReturn === true;
}

function isValidReturn(status: unknown): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'APPROVED' || s === 'PROCESSED';
}

function isValidCreditNote(status: unknown): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'ISSUED' || s === 'APPLIED' || s === 'PAID';
}

function numericCost(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const cost = Number(value);
  return Number.isFinite(cost) ? Math.max(0, cost) : null;
}

function getSalesItemCost(item: any): number | null {
  const directCost = numericCost(item?.costPrice);
  if (directCost !== null) return directCost;

  const parentCost = numericCost(item?.product?.details?.costPrice ?? item?.product?.costPrice);
  const variant = item?.variant;
  if (!variant) return parentCost;

  const variantCost = numericCost(variant.costPrice);
  if (variantCost !== null) return variantCost;

  const legacyModifier = numericCost(variant.costModifier) ?? 0;
  return parentCost === null ? null : Math.max(0, parentCost + legacyModifier);
}

function isInventorySalesItem(item: any): boolean {
  if (!item?.productId || !item?.product) return false;
  return String(item.product.type || 'PRODUCT').toUpperCase() !== 'SERVICE';
}

function bucketKey(d: Date, mode: BucketMode): string {
  if (mode === 'day') return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (mode === 'month') return `${d.getFullYear()}-${d.getMonth()}`;
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${monday.getFullYear()}-W${String(Math.ceil((monday.getDate() + (new Date(monday.getFullYear(), monday.getMonth(), 1).getDay() + 6) % 7 - 1) / 7)).padStart(2, '0')}`;
}

function bucketLabel(d: Date, mode: BucketMode): string {
  if (mode === 'day') return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
  if (mode === 'month') return MONTH_NAMES[d.getMonth()];
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  if (monday.getMonth() === sunday.getMonth()) return `${monday.getDate()}–${sunday.getDate()} ${MONTH_NAMES[monday.getMonth()]}`;
  return `${monday.getDate()} ${MONTH_NAMES[monday.getMonth()]} – ${sunday.getDate()} ${MONTH_NAMES[sunday.getMonth()]}`;
}

function getBucketMode(days: number): BucketMode {
  if (days <= 31) return 'day';
  if (days <= 120) return 'week';
  return 'month';
}

const DARK_TOOLTIP = {
  borderRadius: 10,
  border: '1px solid var(--border)',
  background: 'var(--popover)',
  fontSize: 12,
  color: 'var(--foreground)',
  boxShadow: '0 10px 30px color-mix(in srgb, var(--foreground) 16%, transparent)',
  padding: '10px 12px',
} as const;

const SALES_CATEGORY_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4'] as const;

export const SalesReportTab = forwardRef<ReportExportRef, ReportProps>(({ dateRange }, ref) => {
  const { displayCurrency, displayMode, baseCurrency, valuationMode, valuationModeLabel, valuationModeSuffix, formatConvertedAmount: formatAmountBySource, convertDisplayAmount, formatExplicitAmount, toBaseAmount, exchangeRate } = useCurrency();
  const { themeConfig } = useTheme();
  const { canPerform } = useAuth();
  const canViewSales = canPerform('REPORTS_SALES', 'view');
  const { units: measureUnits } = useProductCatalogOptions(canPerform('SALES', 'view'));
  const reportCurrency = displayMode === 'ORIGINAL' ? baseCurrency : displayCurrency;
  const currencySymbol = getCurrencySymbol(reportCurrency);
  const formatConvertedAmount = (amount: number, sourceCurrency?: string, sourceExchangeRate?: number) =>
    formatAmountBySource(amount, sourceCurrency === 'NIO' ? baseCurrency : sourceCurrency, sourceExchangeRate);
  const [comparison, setComparison] = useState<'anterior' | 'anio-anterior'>('anterior');

  const { data: reportData, isLoading: loading } = useTenantQuery(['reports', 'sales', dateRange, comparison], async (signal) => {
    const { start, prevStart } = getRangeDates(dateRange);
    const now = new Date();
    const comparisonStart = comparison === 'anio-anterior' && prevStart
      ? startOfDay(shiftYearClamped(prevStart, 1))
      : prevStart;
    const filters = { pageSize: 5000, report: true, ...buildReportDateFilters(start, now, comparisonStart) };
    const [invRes, payRes, retRes, cnRes] = await Promise.all([
      fetchAllReportPages((pageFilters) => invoicesService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => paymentsService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => salesReturnsService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => creditNotesService.getAll(pageFilters, signal), filters, signal),
    ]);
    return { invoices: invRes, payments: payRes, returns: retRes, creditNotes: cnRes };
  }, { enabled: canViewSales, onError: (e) => toast.error(e.message || 'Error cargando ventas') });
  const invoices = reportData?.invoices || [];
  const payments = reportData?.payments || [];
  const returns = reportData?.returns || [];
  const creditNotes = reportData?.creditNotes || [];
  const [modal, setModal] = useState<ModalState>(null);
  const [evolutionTab, setEvolutionTab] = useState<'acumulada' | 'aging'>('acumulada');
  const [productMetric, setProductMetric] = useState<'revenue' | 'qty' | 'profit'>('revenue');
  const [cobroMode, setCobroMode] = useState<'todos' | 'periodo'>('todos');

  const fmtShort = (v: number) => {
    const num = Number(v);
    if (!Number.isFinite(num)) return `${currencySymbol}0`;
    const converted = toBaseAmount(num, baseCurrency);
    return `${currencySymbol} ${formatCurrencyNumber(converted)}`;
  };
  const fmtChartAxis = (v: number) => formatCompactChartValue(toBaseAmount(Number(v), baseCurrency), currencySymbol);
  const fmtChartLabel = (v: number) => formatCompactChartValue(toBaseAmount(Number(v), baseCurrency));

  const { start: currentStart, prevStart, prevEnd, durationDays } = useMemo(() => getRangeDates(dateRange), [dateRange]);

  const { prevStart: cPrevStart, prevEnd: cPrevEnd } = useMemo(() => {
    if (!prevStart || !prevEnd || comparison === 'anterior') return { prevStart, prevEnd };
    return { prevStart: startOfDay(shiftYearClamped(prevStart, 1)), prevEnd: endOfDay(shiftYearClamped(prevEnd, 1)) };
  }, [prevStart, prevEnd, comparison]);
  const hasComparablePeriod = Boolean(prevStart && prevEnd);

  const rangeLabel = useMemo(() => fmtRange(currentStart.getTime() > 0 ? currentStart : null, endOfDay(new Date())), [currentStart]);
  const prevLabel = useMemo(() => fmtRange(cPrevStart, cPrevEnd), [cPrevStart, cPrevEnd]);
  const comparativoLabel = comparison === 'anterior' ? 'período anterior' : 'mismo período del año anterior';

  const fInvAll = useMemo(() => invoices.filter(i => {
    const s = String(i.status || '').toUpperCase();
    return isValidInvoiceStatus(s) && !isCreditRecord(i);
  }), [invoices]);

  const fInv = useMemo(() => fInvAll.filter(i => {
    const d = toDate(i.date || i.createdAt);
    return !!d && d.getTime() >= currentStart.getTime();
  }), [fInvAll, currentStart]);

  const pInv = useMemo(() => (cPrevStart && cPrevEnd) ? fInvAll.filter(i => {
    const d = toDate(i.date || i.createdAt);
    return !!d && d.getTime() >= cPrevStart.getTime() && d.getTime() <= cPrevEnd.getTime();
  }) : [], [fInvAll, cPrevStart, cPrevEnd]);

  const fRet = useMemo(() => returns.filter(r => {
    const d = toDate(r.date || r.createdAt);
    return isValidReturn(r.status) && !!d && d.getTime() >= currentStart.getTime();
  }), [returns, currentStart]);

  const pRet = useMemo(() => (cPrevStart && cPrevEnd) ? returns.filter(r => {
    const d = toDate(r.date || r.createdAt);
    return isValidReturn(r.status) && !!d && d.getTime() >= cPrevStart.getTime() && d.getTime() <= cPrevEnd.getTime();
  }) : [], [returns, cPrevStart, cPrevEnd]);

  const fCN = useMemo(() => creditNotes.filter(c => {
    const d = toDate(c.date || c.createdAt);
    return isValidCreditNote(c.status) && !!d && d.getTime() >= currentStart.getTime();
  }), [creditNotes, currentStart]);

  const pCN = useMemo(() => (cPrevStart && cPrevEnd) ? creditNotes.filter(c => {
    const d = toDate(c.date || c.createdAt);
    return isValidCreditNote(c.status) && !!d && d.getTime() >= cPrevStart.getTime() && d.getTime() <= cPrevEnd.getTime();
  }) : [], [creditNotes, cPrevStart, cPrevEnd]);

  const fPay = useMemo(() => payments.filter(p => {
    const d = toDate(p.date || p.createdAt);
    return !!d && d.getTime() >= currentStart.getTime();
  }), [payments, currentStart]);

  const sourceRate = (rate?: number) => valuationMode === 'CURRENT' ? exchangeRate : (rate || exchangeRate);
  const toNio = (inv: any) => toNioAmt(Number(inv.total ?? inv.baseTotal ?? 0), inv.currency, inv.exchangeRate);
  const toNioAmt = (amt: number | null | undefined, currency: string | undefined, rate: number | undefined) =>
    toBaseAmount(Number(amt || 0), currency, sourceRate(rate));

  const { ventasBrutas, descuentos, devoluciones, notasCredito, ajustes, ventasNetas, facturasValidas } = useMemo(() => {
    let brutas = 0;
    let desc = 0;
    fInv.forEach(i => {
      brutas += toNio(i) + toNioAmt(i.discountAmount ?? i.discount, i.currency, i.exchangeRate);
      desc += toNioAmt(i.discountAmount ?? i.discount, i.currency, i.exchangeRate);
    });
    const dev = fRet.reduce((a, r) => a + toNioAmt(r.total, r.currency, r.exchangeRate), 0);
    const nc = fCN.reduce((a, c) => a + toNioAmt(c.total, c.currency, c.exchangeRate), 0);
    const totalFacturado = fInv.reduce((a, i) => a + toNio(i), 0);
    const netas = Math.max(0, totalFacturado - dev - nc);
    return { ventasBrutas: brutas, descuentos: desc, devoluciones: dev, notasCredito: nc, ajustes: desc + dev + nc, ventasNetas: netas, facturasValidas: fInv.length };
  }, [fInv, fRet, fCN, exchangeRate, baseCurrency]);

  const totalPaid = useMemo(() => fPay.reduce((acc, p) => acc + toNioAmt(Number(p.amount ?? p.baseAmount ?? 0), p.currency, p.exchangeRate), 0), [fPay, exchangeRate, baseCurrency, valuationMode]);

  const { pVentasNetas } = useMemo(() => {
    const pDev = pRet.reduce((a, r) => a + toNioAmt(r.total, r.currency, r.exchangeRate), 0);
    const pNC = pCN.reduce((a, c) => a + toNioAmt(c.total, c.currency, c.exchangeRate), 0);
    const pNetas = Math.max(0, pInv.reduce((a, i) => a + toNio(i), 0) - pDev - pNC);
    return { pVentasNetas: pNetas };
  }, [pInv, pRet, pCN, exchangeRate, baseCurrency]);

  const invoiceDateById = useMemo(() => {
    const map = new Map<string, Date>();
    invoices.forEach(i => {
      const d = toDate(i.date || i.createdAt);
      if (d) map.set(i.id, d);
    });
    return map;
  }, [invoices]);

  const cobrosDeFacturasDelPeriodo = useMemo(() => fPay.reduce((acc, p) => {
    const invDate = p.invoiceId ? invoiceDateById.get(p.invoiceId) : null;
    if (invDate && invDate.getTime() >= currentStart.getTime()) return acc + toNioAmt(p.amount, p.currency, p.exchangeRate);
    return acc;
  }, 0), [fPay, invoiceDateById, currentStart, exchangeRate]);

  const conversionPct = useMemo(() => {
    if (ventasNetas <= 0) return null;
    return (cobrosDeFacturasDelPeriodo / ventasNetas) * 100;
  }, [cobrosDeFacturasDelPeriodo, ventasNetas]);

  const { totalCost, costMissing } = useMemo(() => {
    let cost = 0;
    let missing = 0;
    fInv.forEach((i) => {
      let invCost = Number(i.totalCost || 0);
      if (!invCost && Array.isArray(i.items)) {
        invCost = i.items.filter(isInventorySalesItem).reduce((sum: number, item: any) => {
          const itemCost = getSalesItemCost(item);
          if (itemCost === null || itemCost <= 0) missing++;
          return sum + (itemCost ?? 0) * Number(item.quantity || 1);
        }, 0);
      }
      // Los costos del catálogo están guardados en la moneda base del negocio.
      // No deben convertirse con la moneda/tasa de la factura, porque eso los
      // inflaría cuando la venta está expresada en otra moneda.
      cost += invCost;
    });
    return { totalCost: cost, costMissing: missing };
  }, [fInv, exchangeRate]);

  const grossProfit = ventasNetas > 0 && !costMissing ? ventasNetas - totalCost : null;
  const grossMargin = grossProfit !== null && ventasNetas > 0 ? (grossProfit / ventasNetas) * 100 : null;
  const avgTicket = facturasValidas > 0 ? ventasNetas / facturasValidas : 0;

  const { totalPending, pendingCount, vencido } = useMemo(() => {
    const pend = fInv.filter(i => String(i.status || '').toUpperCase() !== 'PAID');
    const monto = pend.reduce((acc, i) => acc + toNioAmt(i.balanceDue ?? i.balance ?? (Number(i.total || 0) - Number(i.amountPaid || 0)), i.currency, i.exchangeRate), 0);
    const venc = pend.reduce((acc, i) => {
      const due = toDate(i.dueDate);
      if (due && due.getTime() < Date.now()) return acc + toNioAmt(i.balanceDue ?? i.balance ?? (Number(i.total || 0) - Number(i.amountPaid || 0)), i.currency, i.exchangeRate);
      return acc;
    }, 0);
    return { totalPending: monto, pendingCount: pend.length, vencido: venc };
  }, [fInv, exchangeRate]);

  const plazoPromedioCobro = useMemo(() => {
    const paid = fInv.filter(i => String(i.status || '').toUpperCase() === 'PAID' && (i.paidDate || i.paymentDate));
    if (paid.length === 0) return { value: null, count: 0 };
    const total = paid.reduce((acc: number, i: any) => {
      const d = toDate(i.date || i.createdAt);
      const pd = toDate(i.paidDate || i.paymentDate);
      if (!d || !pd) return acc;
      return acc + Math.abs(Math.floor((pd.getTime() - d.getTime()) / DAY_MS));
    }, 0);
    return { value: total / paid.length, count: paid.length };
  }, [fInv]);

  const getTrendInfo = (curr: number, prev: number) => {
    if (!Number.isFinite(curr)) return { pct: null, diff: null, text: 'Sin base comparable' };
    if (!(prev > 0)) return { pct: null, diff: null, text: 'Sin base comparable' };
    const pct = ((curr - prev) / prev) * 100;
    const diff = curr - prev;
    return { pct, diff, text: `${pct >= 0 ? '↑' : '↓'} ${Math.abs(pct).toFixed(1)}% vs. ${comparativoLabel}` };
  };

  const ticketTrend = getTrendInfo(avgTicket, facturasValidas > 0 && pInv.length > 0 ? pVentasNetas / pInv.length : 0);

  const pagosDelPeriodo = fPay.length;

  const originalRows = [...fInv, ...fRet, ...fCN, ...fPay, ...fInv.filter((invoice) => String(invoice.status || '').toUpperCase() !== 'PAID')];
  const originalCurrencies = summarizeAmountsByCurrency(originalRows, () => 0, (row: any) => row.currency || baseCurrency).map((item) => item.currency);
  const originalSum = (rows: any[], amountOf: (row: any) => number, currency: SupportedCurrency) => rows
    .filter((row) => normalizeCurrency(row.currency || baseCurrency) === currency)
    .reduce((sum, row) => sum + (Number.isFinite(amountOf(row)) ? amountOf(row) : 0), 0);
  const originalNet = (currency: SupportedCurrency) => Math.max(0,
    originalSum(fInv, (row) => Number(row.total ?? row.baseTotal ?? 0), currency)
      - originalSum(fRet, (row) => Number(row.total || 0), currency)
      - originalSum(fCN, (row) => Number(row.total || 0), currency));
  const originalPaid = (currency: SupportedCurrency) => originalSum(fPay, (row) => Number(row.amount ?? row.baseAmount ?? 0), currency);
  const originalPending = (currency: SupportedCurrency) => originalSum(
    fInv.filter((invoice) => String(invoice.status || '').toUpperCase() !== 'PAID'),
    (row) => Number(row.balanceDue ?? row.balance ?? (Number(row.total || 0) - Number(row.amountPaid || 0))),
    currency,
  );
  const originalCost = (currency: SupportedCurrency) => originalSum(fInv, (invoice) => {
    let cost = Number(invoice.totalCost || 0);
    if (!cost && Array.isArray(invoice.items)) cost = invoice.items
      .filter(isInventorySalesItem)
      .reduce((sum: number, item: any) => sum + (getSalesItemCost(item) ?? 0) * Number(item.quantity || 1), 0);
    return cost;
  }, currency);
  const originalCount = (rows: any[], currency: SupportedCurrency) => rows.filter((row) => normalizeCurrency(row.currency || baseCurrency) === currency).length;

  const serie = useMemo(() => {
    const mode = durationDays ? getBucketMode(durationDays) : 'month' as BucketMode;
    const firstDate = fInv.reduce<Date | null>((acc, i) => {
      const d = toDate(i.date || i.createdAt);
      if (!d) return acc;
      return !acc || d.getTime() < acc.getTime() ? d : acc;
    }, null);
    const start = durationDays ? currentStart : (firstDate ? startOfDay(firstDate) : new Date(0));
    const end = endOfDay(new Date());
    const byKey = new Map<string, SeriesPoint>();
    const cursor = new Date(start);
    let guard = 0;
    while (cursor.getTime() <= end.getTime() && guard < 500) {
      const key = bucketKey(cursor, mode);
      if (!byKey.has(key)) byKey.set(key, { key, label: bucketLabel(cursor, mode), ventas: 0, cobrado: 0, cobradoPeriodo: 0, acumulado: 0 });
      cursor.setDate(cursor.getDate() + 1);
      guard++;
    }
    fInv.forEach(i => {
      const d = toDate(i.date || i.createdAt);
      if (!d) return;
      const pt = byKey.get(bucketKey(d, mode));
      if (pt) pt.ventas += toNio(i);
    });
    fRet.forEach(r => {
      const d = toDate(r.date || r.createdAt);
      if (!d) return;
      const pt = byKey.get(bucketKey(d, mode));
      if (pt) pt.ventas -= toNioAmt(r.total, r.currency, r.exchangeRate);
    });
    fCN.forEach(c => {
      const d = toDate(c.date || c.createdAt);
      if (!d) return;
      const pt = byKey.get(bucketKey(d, mode));
      if (pt) pt.ventas -= toNioAmt(c.total, c.currency, c.exchangeRate);
    });
    fPay.forEach(p => {
      const d = toDate(p.date || p.createdAt);
      if (!d) return;
      const pt = byKey.get(bucketKey(d, mode));
      if (pt) {
        pt.cobrado += toNioAmt(p.amount, p.currency, p.exchangeRate);
        const invDate = p.invoiceId ? invoiceDateById.get(p.invoiceId) : null;
        if (invDate && invDate.getTime() >= currentStart.getTime()) pt.cobradoPeriodo += toNioAmt(p.amount, p.currency, p.exchangeRate);
      }
    });
    let firstIdx = -1;
    let lastIdx = -1;
    const points = Array.from(byKey.values());
    points.forEach((pt, idx) => {
      if (pt.ventas > 0 || pt.cobrado > 0) {
        if (firstIdx === -1) firstIdx = idx;
        lastIdx = idx;
      }
    });
    const slice = firstIdx === -1 ? [] : points.slice(firstIdx, lastIdx + 1);
    let cum = 0;
    slice.forEach(pt => { cum += pt.ventas; pt.acumulado = cum; });
    return { mode, points: slice };
  }, [fInv, fRet, fCN, fPay, invoiceDateById, currentStart, durationDays, exchangeRate]);

  const projection = useMemo(() => {
    if (!durationDays || durationDays <= 0) return null;
    const now = new Date();
    const elapsedDays = Math.max(1, Math.floor((startOfDay(now).getTime() - startOfDay(currentStart).getTime()) / DAY_MS) + 1);
    const rate = ventasNetas / elapsedDays;
    const projectedClose = rate * durationDays;
    const confidence = elapsedDays <= 5 ? 'baja' : elapsedDays <= 15 ? 'media' : 'representativa';
    const mode = getBucketMode(durationDays);
    const bucketLen = mode === 'day' ? 1 : mode === 'week' ? 7 : durationDays;
    const totalBuckets = Math.ceil(durationDays / bucketLen);
    const elapsedBuckets = Math.min(totalBuckets, Math.ceil(elapsedDays / bucketLen));
    const remainingBuckets = Math.max(0, totalBuckets - elapsedBuckets);
    const points = serie.points.map(pt => ({ ...pt, cierre: null }));
    const last = serie.points[serie.points.length - 1];
    const base = last ? last.acumulado : 0;
    const cursor = new Date();
    const est: any[] = [];
    for (let k = 1; k <= remainingBuckets; k++) {
      const d = new Date(cursor.getTime() + k * bucketLen * DAY_MS);
      est.push({ key: `est-${k}`, label: `Est. ${bucketLabel(d, mode)}`, cierre: base + rate * bucketLen * k, ventas: null, cobrado: null, cobradoPeriodo: null, acumulado: null });
    }
    return { rate, projectedClose, confidence, elapsedDays, remainingDays: Math.max(0, durationDays - elapsedDays), totalDays: durationDays, data: [...points, ...est], estCount: est.length };
  }, [durationDays, ventasNetas, currentStart, serie]);

  const forecast = useMemo(() => {
    const now = new Date();
    const currentKey = `${now.getFullYear()}-${now.getMonth()}`;
    const byMonth = new Map<string, number>();
    fInvAll.forEach(i => {
      const d = toDate(i.date || i.createdAt);
      if (!d) return;
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (key === currentKey) return;
      byMonth.set(key, (byMonth.get(key) || 0) + toNio(i));
    });
    const closed = Array.from(byMonth.values()).sort((a, b) => b - a);
    if (closed.length < 6) return null;
    const active = closed.filter(v => v > 0);
    if (active.length < 4) return null;
    const recent = active.slice(0, 3);
    const base = recent.reduce((a, v) => a + v, 0) / recent.length;
    const growths: number[] = [];
    for (let i = 1; i < active.length; i++) {
      const g = (active[i - 1] - active[i]) / Math.max(active[i], 1);
      growths.push(g);
    }
    growths.sort((a, b) => a - b);
    const medianGrowth = growths.length ? growths[Math.floor(growths.length / 2)] : 0;
    const grow = Math.max(-0.25, Math.min(0.25, medianGrowth));
    const out: { label: string; value: number }[] = [];
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    for (let k = 1; k <= 3; k++) {
      const val = Math.max(0, Math.round(base * Math.pow(1 + grow, k)));
      out.push({ label: `Est. ${MONTH_NAMES[(next.getMonth() + k - 1) % 12]}`, value: val });
      if (k === 3 && grow <= 0) { out[k - 1].value = Math.max(0, Math.round(base)); }
    }
    return { base, grow, months: out };
  }, [fInvAll, exchangeRate]);

  const catComposition = useMemo(() => {
    const catMap: Record<string, { value: number; unidades: number; allowsFractions: boolean; productos: Set<string> }> = {};
    let allUncategorized = true;
    fInv.forEach(inv => {
      (inv.items || []).forEach((item: any) => {
        const cat = item.product?.category?.name || item.category || 'Sin categoría';
        const val = toNioAmt(Number((item.total ?? item.unitPrice * (item.quantity || 1)) || 0), inv.currency, inv.exchangeRate);
        const allowsFractions = unitAllowsFractions(item.product?.unit || item.product?.details?.unit || item.unit, measureUnits);
        if (!catMap[cat]) catMap[cat] = { value: 0, unidades: 0, allowsFractions, productos: new Set() };
        else catMap[cat].allowsFractions = catMap[cat].allowsFractions && allowsFractions;
        catMap[cat].value += val;
        catMap[cat].unidades += Number(item.quantity || 0);
        catMap[cat].productos.add(item.product?.name || item.description || 'Producto');
        if (cat !== 'Sin categoría') allUncategorized = false;
      });
    });
    const entries = Object.entries(catMap)
      .map(([name, v]) => ({ name, value: v.value, unidades: v.unidades, allowsFractions: v.allowsFractions, productos: v.productos.size }))
      .sort((a, b) => b.value - a.value);
    const valid = entries.filter(e => e.name !== 'Sin categoría');
    const top = entries.slice(0, 6);
    const rest = entries.slice(6);
    if (rest.length > 0) top.push({ name: 'Otras categorías', value: rest.reduce((a, r) => a + r.value, 0), unidades: rest.reduce((a, r) => a + r.unidades, 0), allowsFractions: rest.every((row) => row.allowsFractions), productos: rest.reduce((a, r) => a + r.productos, 0) });
    const catTotal = entries.reduce((a, e) => a + e.value, 0);
    return { data: top, validCount: valid.length, onlyUncategorized: entries.length > 0 && allUncategorized, hasData: entries.length > 0, total: catTotal };
  }, [fInv, exchangeRate, measureUnits]);

  const cxcAging = useMemo(() => {
    const pend = fInv.filter(i => String(i.status || '').toUpperCase() !== 'PAID');
    const ranges = [
      { label: 'Corriente', min: -Infinity, max: 0 },
      { label: '1–30 días', min: 1, max: 30 },
      { label: '31–60 días', min: 31, max: 60 },
      { label: '61–90 días', min: 61, max: 90 },
      { label: 'Más de 90 días', min: 91, max: Infinity },
    ];
    const buckets = ranges.map(r => {
      const items = pend.filter(inv => {
        const due = toDate(inv.dueDate);
        const days = due ? Math.floor((Date.now() - due.getTime()) / DAY_MS) : -Infinity;
        return days >= r.min && days <= r.max;
      });
      const monto = items.reduce((a, inv) => a + toNioAmt(inv.balanceDue ?? inv.balance ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0)), inv.currency, inv.exchangeRate), 0);
      return { label: r.label, monto, facturas: items.length };
    });
    const total = buckets.reduce((a, b) => a + b.monto, 0);
    return buckets.map(b => ({ ...b, pct: total > 0 ? (b.monto / total) * 100 : 0 }));
  }, [fInv, exchangeRate]);

  const topCustomers = useMemo(() => {
    const map = new Map<string, CustomerRow>();
    fInv.forEach(inv => {
      const name = inv.customer?.name || inv.customerName || 'Consumidor Final';
      const saldo = toNioAmt(inv.balanceDue ?? inv.balance ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0)), inv.currency, inv.exchangeRate);
      const d = toDate(inv.date || inv.createdAt);
      const row = map.get(name) || { name, ventas: 0, pct: 0, facturas: 0, saldo: 0, trendPct: null, lastDate: null };
      row.ventas += toNio(inv);
      row.facturas += 1;
      row.saldo += saldo;
      if (d && (!row.lastDate || d.getTime() > new Date(row.lastDate).getTime())) row.lastDate = d.toISOString();
      map.set(name, row);
    });
    const prevMap = new Map<string, number>();
    pInv.forEach(inv => {
      const name = inv.customer?.name || inv.customerName || 'Consumidor Final';
      prevMap.set(name, (prevMap.get(name) || 0) + toNio(inv));
    });
    const list = Array.from(map.values());
    const customerTotal = list.reduce((a, c) => a + c.ventas, 0);
    list.forEach(c => {
      c.pct = customerTotal > 0 ? (c.ventas / customerTotal) * 100 : 0;
      const prev = prevMap.get(c.name) || 0;
      c.trendPct = prev > 0 ? ((c.ventas - prev) / prev) * 100 : null;
    });
    list.sort((a, b) => b.ventas - a.ventas);
    const top5Share = list.slice(0, 5).reduce((a, c) => a + c.ventas, 0);
    return { list, top5Share: customerTotal > 0 ? (top5Share / customerTotal) * 100 : 0 };
  }, [fInv, pInv, exchangeRate, measureUnits]);

  const topProducts = useMemo(() => {
    const map = new Map<string, ProductRow>();
    fInv.forEach(inv => {
      (inv.items || []).forEach((item: any) => {
        const name = item.product?.name || item.description || 'Producto';
        const q = Number(item.quantity || 0);
        const unitPrice = Number(item.unitPrice || 0);
        const unitCost = isInventorySalesItem(item) ? (getSalesItemCost(item) ?? 0) : 0;
        const rev = toNioAmt(unitPrice * q, inv.currency, inv.exchangeRate);
        // El costo unitario ya está en la moneda base; solo la venta viene en
        // la moneda original de la factura.
        const cost = unitCost * q;
        const allowsFractions = unitAllowsFractions(item.product?.unit || item.product?.details?.unit || item.unit, measureUnits);
        const row = map.get(name);
        if (row) row.allowsFractions = row.allowsFractions && allowsFractions;
        const current = row || { name, qty: 0, allowsFractions, revenue: 0, profit: 0, margin: null, priceAvg: 0, trendPct: null };
        current.qty += q;
        current.revenue += rev;
        current.profit += rev - cost;
        map.set(name, current);
      });
    });
    const prevMap = new Map<string, number>();
    pInv.forEach(inv => {
      (inv.items || []).forEach((item: any) => {
        const name = item.product?.name || item.description || 'Producto';
        const q = Number(item.quantity || 0);
        const rev = toNioAmt(Number(item.unitPrice || 0) * q, inv.currency, inv.exchangeRate);
        prevMap.set(name, (prevMap.get(name) || 0) + rev);
      });
    });
    const list = Array.from(map.values());
    const prodTotal = list.reduce((a, p) => a + p.revenue, 0);
    list.forEach(p => {
      p.priceAvg = p.qty > 0 ? p.revenue / p.qty : 0;
      p.margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : null;
      const prev = prevMap.get(p.name) || 0;
      p.trendPct = prev > 0 ? ((p.revenue - prev) / prev) * 100 : null;
    });
    return { list, prodTotal };
  }, [fInv, pInv, exchangeRate, measureUnits]);

  const sortKey = productMetric === 'qty' ? 'qty' : productMetric === 'profit' ? 'profit' : 'revenue';
  const visibleProducts = useMemo(() => [...topProducts.list].sort((a, b) => (b[sortKey] as number) - (a[sortKey] as number)), [topProducts.list, sortKey]);

  const missingCostProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number; allowsFractions: boolean }>();
    fInv.forEach(inv => {
      (inv.items || []).forEach((item: any) => {
        if (!isInventorySalesItem(item)) return;
        const cost = getSalesItemCost(item);
        if (cost !== null && cost > 0) return;
        const name = item.product?.name || item.description || 'Producto';
        const allowsFractions = unitAllowsFractions(item.product?.unit || item.product?.details?.unit || item.unit, measureUnits);
        const row = map.get(name);
        if (row) row.allowsFractions = row.allowsFractions && allowsFractions;
        const current = row || { name, qty: 0, revenue: 0, allowsFractions };
        current.qty += Number(item.quantity || 0);
        current.revenue += toNioAmt(Number((item.total ?? item.unitPrice * (item.quantity || 1)) || 0), inv.currency, inv.exchangeRate);
        map.set(name, current);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
  }, [fInv, exchangeRate, measureUnits]);

  const uncategorizedProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number; allowsFractions: boolean }>();
    fInv.forEach(inv => {
      (inv.items || []).forEach((item: any) => {
        const cat = item.product?.category?.name || item.category || 'Sin categoría';
        if (cat !== 'Sin categoría') return;
        const name = item.product?.name || item.description || 'Producto';
        const allowsFractions = unitAllowsFractions(item.product?.unit || item.product?.details?.unit || item.unit, measureUnits);
        const row = map.get(name);
        if (row) row.allowsFractions = row.allowsFractions && allowsFractions;
        const current = row || { name, qty: 0, revenue: 0, allowsFractions };
        current.qty += Number(item.quantity || 0);
        current.revenue += toNioAmt(Number((item.total ?? item.unitPrice * (item.quantity || 1)) || 0), inv.currency, inv.exchangeRate);
        map.set(name, current);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [fInv, exchangeRate, measureUnits]);

  const sortedInvoices = useMemo(() => [...fInv].sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()), [fInv]);
  const sortedPending = useMemo(() => fInv.filter(i => String(i.status || '').toUpperCase() !== 'PAID').sort((a, b) => new Date(a.dueDate || a.date).getTime() - new Date(b.dueDate || b.date).getTime()), [fInv]);

  useImperativeHandle(ref, () => ({
    exportPDF: async (format, contentMode: ReportPdfContentMode = 'tables') => {
      try {
        toast.info("Generando PDF (Ventas), por favor espere...");
        const pdfSettings = await getPdfDesignSettings('reportes.sales');
        const doc = new jsPDF(pdfDesignPaper(pdfSettings, 'reportes.sales', format));
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const companyName = pdfSettings.showCompanyName === false ? '' : String(pdfSettings.companyName || themeConfig.tenantName || 'Mi Empresa');
        const logoUrl = getPdfTemplateLogo(pdfSettings, themeConfig.logo, 'reportes.sales');
        const primaryColor = pdfSettings.primaryColor || '#01422c';
        const primaryHex = primaryColor.startsWith('#') ? primaryColor : '#01422c';
        const rgbPrimary = primaryHex.startsWith('#') ? [parseInt(primaryHex.slice(1, 3), 16), parseInt(primaryHex.slice(3, 5), 16), parseInt(primaryHex.slice(5, 7), 16)] : [1, 66, 44];
        const marginX = pageWidth * 0.05;
        const contentWidth = pageWidth - marginX * 2;
        let currentY = 15;
        const reportSections: ConfiguredReportSectionInput[] = [];

        const checkPage = (needed: number) => { if (currentY + needed > pageHeight - 15) { doc.addPage(); currentY = 20; } };

        if (logoUrl) {
          const logoBase64 = await getBase64Image(logoUrl);
          if (logoBase64) { doc.addImage(logoBase64, 'PNG', (pageWidth - 30) / 2, currentY, 30, 30, undefined, 'FAST'); currentY += 35; }
        }

        doc.setFontSize(22); doc.setFont('helvetica', 'bold'); doc.setTextColor(rgbPrimary[0], rgbPrimary[1], rgbPrimary[2]);
        doc.text(companyName, pageWidth / 2, currentY, { align: 'center' }); currentY += 8;
        doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.setTextColor(60, 60, 60);
        doc.text('Reporte de Ventas', pageWidth / 2, currentY, { align: 'center' }); currentY += 6;

        const now = new Date();
        doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(120, 120, 120);
        const currencyLabel = displayMode === 'ORIGINAL' ? `Original por operación · totales en ${getCurrencySymbol(baseCurrency)}` : currencySymbol;
        doc.text(`Generado: ${now.toLocaleDateString('es-NI')} ${now.toLocaleTimeString('es-NI')}  |  Período: ${rangeLabel}  |  Moneda: ${currencyLabel}`, pageWidth / 2, currentY, { align: 'center' });
        currentY += 5;
        currentY = drawReportBrandMeta({ doc, settings: pdfSettings, pageWidth, contentWidth, currentY });

        doc.setDrawColor(rgbPrimary[0], rgbPrimary[1], rgbPrimary[2]); doc.setLineWidth(0.8);
        doc.line(marginX, currentY, pageWidth - marginX, currentY); currentY += 10;

        const kpis = [
          { label: 'VENTAS NETAS', value: formatConvertedAmount(ventasNetas, 'NIO'), detail: `${facturasValidas} facturas`, color: [16, 185, 129] },
          { label: 'COBRANZA', value: formatConvertedAmount(totalPaid, 'NIO'), detail: `${pagosDelPeriodo} cobros recibidos`, color: [59, 130, 246] },
          { label: 'UTILIDAD BRUTA', value: grossProfit === null ? 'N/D' : formatConvertedAmount(grossProfit, 'NIO'), detail: costMissing ? `${costMissing} producto(s) sin costo` : 'Ventas netas − costo de venta', color: [6, 182, 212] },
          { label: 'MARGEN BRUTO', value: grossMargin === null ? 'N/D' : `${grossMargin.toFixed(1)}%`, detail: costMissing ? 'No calculable por costos faltantes' : 'Utilidad ÷ ventas netas', color: [168, 85, 247] },
          { label: 'SALDO PENDIENTE', value: formatConvertedAmount(totalPending, 'NIO'), detail: `${pendingCount} facturas pendientes`, color: [244, 63, 94] },
        ];

        const boxH = 22;
        const kpiColumns = 4;
        const kpiRows = Math.ceil(kpis.length / kpiColumns);
        checkPage(kpiRows * boxH + (kpiRows - 1) * 4 + 5);
        if (contentMode !== 'tables') currentY = drawReportKpiCards({ doc, kpis, marginX, contentWidth, currentY, columns: kpiColumns, boxHeight: boxH, labelFontSize: 7.5, valueFontSize: 11, detailFontSize: 6.5, primaryColor: pdfSettings.primaryColor, secondaryColor: pdfSettings.secondaryColor });

        const renderSection = (title: string, headers: string[], rows: (string | number)[][], _colorRGB: number[]) => {
          reportSections.push({ title, headers, rows, color: rgbPrimary });
          if (contentMode !== 'charts') currentY = drawReportTable({ doc, title, headers, rows, color: rgbPrimary, marginX, contentWidth, currentY });
        };
        const money = (value: unknown) => formatConvertedAmount(Number(value || 0), 'NIO');
        const percent = (value: unknown) => `${Number(value || 0).toFixed(1)}%`;

        renderSection('Proyección de Cierre de Ventas', ['Indicador', 'Valor', 'Detalle'], projection ? [
          ['Cierre proyectado', money(projection.projectedClose), `${projection.elapsedDays} días transcurridos`],
          ['Ritmo promedio diario', money(projection.rate), `Confianza ${projection.confidence}`],
          ['Días restantes', projection.remainingDays, `de ${projection.totalDays} días`],
        ] : [['Proyección', 'N/D', 'Seleccione un período con duración definida']], [16, 185, 129]);

        renderSection('Distribución de Ventas por Categoría', ['Categoría', 'Ventas netas', 'Participación', 'Unidades', 'Productos'], catComposition.data.map(category => [
          category.name, money(category.value), percent(catComposition.total > 0 ? (category.value / catComposition.total) * 100 : 0), formatQuantityNumber(category.unidades, category.allowsFractions), category.productos,
        ]), [59, 130, 246]);

        renderSection('Evolución de Ventas', ['Período', 'Ventas netas', 'Cobros totales', 'Cobros del período', 'Acumulado'], serie.points.map(point => [
          point.label, money(point.ventas), money(point.cobrado), money(point.cobradoPeriodo), money(point.acumulado),
        ]), [16, 185, 129]);

        renderSection('Antigüedad de CxC', ['Rango', 'Saldo pendiente', 'Facturas', 'Participación'], cxcAging.map(bucket => [
          bucket.label, money(bucket.monto), bucket.facturas, percent(bucket.pct),
        ]), [245, 158, 11]);

        renderSection('Ventas Facturadas y Cobros Recibidos', ['Indicador', 'Monto', 'Movimientos', 'Alcance'], [
          ['Ventas netas facturadas', money(ventasNetas), facturasValidas, rangeLabel],
          ['Cobros totales recibidos', money(totalPaid), pagosDelPeriodo, 'Todos los cobros del período'],
          ['Cobros de facturas del período', money(cobrosDeFacturasDelPeriodo), pagosDelPeriodo, 'Solo facturas emitidas en el período'],
          ['Saldo pendiente por cobrar', money(totalPending), pendingCount, 'Facturas pendientes'],
          ['Conversión de facturación en efectivo', conversionPct === null ? 'N/D' : percent(conversionPct), facturasValidas, 'Cobros de facturas del período'],
        ], [59, 130, 246]);

        renderSection('Resumen Operativo de Ventas', ['Indicador', 'Monto', 'Detalle'], [
          ['Ventas brutas', money(ventasBrutas), `${facturasValidas} facturas válidas`],
          ['Descuentos', money(descuentos), 'Ajuste comercial'],
          ['Devoluciones', money(devoluciones), `${fRet.length} devolución(es)`],
          ['Notas de crédito', money(notasCredito), `${fCN.length} nota(s)`],
          ['Ventas netas', money(ventasNetas), 'Brutas − ajustes'],
        ], [168, 85, 247]);

        renderSection('Principales Clientes por Ventas Netas', ['Cliente', 'Ventas netas', 'Facturas', 'Saldo', 'Participación'], topCustomers.list.slice(0, 8).map(customer => [
          customer.name, money(customer.ventas), customer.facturas, money(customer.saldo), percent(customer.pct),
        ]), [59, 130, 246]);

        renderSection('Productos con Mayor Contribución', ['Producto', 'Ventas netas', 'Unidades', 'Utilidad', 'Margen'], visibleProducts.slice(0, 8).map(product => [
          product.name, money(product.revenue), formatQuantityNumber(product.qty, product.allowsFractions), money(product.profit), product.margin === null ? 'N/D' : percent(product.margin),
        ]), [168, 85, 247]);

        if (projection?.data.length) {
          renderSection('Detalle de la Proyección de Cierre', ['Período', 'Venta acumulada real', 'Proyección de cierre'], projection.data.map(point => [
            point.label, point.acumulado == null ? '—' : money(point.acumulado), point.cierre == null ? '—' : money(point.cierre),
          ]), [59, 130, 246]);
        }

        const customers = topCustomers.list.slice(0, 5);
        const products = visibleProducts.slice(0, 5);
        const pointLabels = serie.points.map(point => point.label);
        const chartData: PdfTemplateChart[] = contentMode === 'tables' ? [] : [
          {
            id: 'sales-chart-projection', title: 'Proyección de cierre de ventas', type: 'area', valueFormat: 'currency',
            labels: projection?.data.map(point => point.label) ?? [],
            series: [
              { label: 'Venta acumulada real', color: '#2563eb', values: projection?.data.map(point => point.acumulado ?? NaN) ?? [] },
              { label: 'Proyección de cierre', color: '#d97706', values: projection?.data.map(point => point.cierre ?? NaN) ?? [] },
            ],
          },
          {
            id: 'sales-chart-pie', title: 'Distribución de ventas por categoría', type: 'donut', valueFormat: 'currency',
            labels: catComposition.data.map(category => category.name), values: catComposition.data.map(category => category.value),
            colors: [...SALES_CATEGORY_COLORS],
          },
          evolutionTab === 'aging' ? {
            id: 'sales-chart-trend', title: 'Antigüedad de cuentas por cobrar', type: 'bar', valueFormat: 'currency',
            labels: cxcAging.map(bucket => bucket.label), values: cxcAging.map(bucket => bucket.monto),
          } : {
            id: 'sales-chart-trend', title: 'Evolución de ventas', type: 'area', valueFormat: 'currency',
            labels: pointLabels,
            series: [{ label: 'Ventas netas', style: 'bar', values: serie.points.map(point => point.ventas) }, { label: 'Acumulado', values: serie.points.map(point => point.acumulado) }],
          },
          {
            id: 'sales-chart-bar', title: 'Ventas facturadas y cobros recibidos', type: 'area', valueFormat: 'currency',
            labels: pointLabels,
            series: [
              { label: 'Ventas facturadas', style: 'bar', color: '#2563eb', values: serie.points.map(point => point.ventas) },
              { label: cobroMode === 'todos' ? 'Cobros totales' : 'Cobros del período', style: 'bar', color: '#059669', values: serie.points.map(point => cobroMode === 'todos' ? point.cobrado : point.cobradoPeriodo) },
            ],
          },
          {
            id: 'top-customers-card', title: 'Principales clientes por ventas netas', type: 'bar', valueFormat: 'currency',
            labels: customers.map(customer => customer.name), values: customers.map(customer => customer.ventas),
          },
          {
            id: 'top-products-card', title: `Productos con mayor contribución · ${sortKey === 'qty' ? 'Unidades' : sortKey === 'profit' ? 'Utilidad bruta' : 'Facturación'}`,
            type: 'bar', valueFormat: sortKey === 'qty' ? 'count' : 'currency',
            labels: products.map(product => product.name), values: products.map(product => product[sortKey]),
          },
        ];

        const configured = await generateConfiguredReportSectionsPDF({
          format,
          contentMode,
          targetKey: 'reportes.sales', title: 'Reporte de Ventas', tenantName: companyName, tenantLogo: logoUrl,
          sections: reportSections,
          kpis: kpis.map(({ label, value, detail }) => ({ label, value, detail })),
          charts: chartData,
          fileName: buildReportDownloadFileName(['reporte_ventas'], 'pdf', dateRange), periodLabel: rangeLabel,
        });
        if (configured) { toast.success("PDF generado exitosamente"); return; }

        const pageCount = (doc as any).internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
          doc.setPage(i); doc.setFontSize(7); doc.setTextColor(150);
          doc.text(`${companyName} - Reporte de Ventas - Página ${i} de ${pageCount}`, pageWidth / 2, pageHeight - 8, { align: 'center' });
        }

        showPdfInBrowserPreview(doc.output('blob'), buildReportDownloadFileName(['reporte_ventas'], 'pdf', dateRange));
        toast.success("PDF generado exitosamente");
      } catch (e: any) { console.error(e); toast.apiFailure(e, 'No se pudo generar el PDF del reporte de ventas.'); }
    },
    exportExcel: async () => {
      try {
        toast.info("Generando Excel (Ventas)...");
        const pdfSettings = await getPdfDesignSettings('reportes.sales', 1200);
        const wb = new ExcelJS.Workbook();
        const companyName = themeConfig.tenantName || 'Mi Empresa';
        const logoUrl = getPdfTemplateLogo(pdfSettings, themeConfig.logo, 'reportes.sales');
        const primaryHex = (themeConfig.colors.primary || '#10b981').replace('#', '');
        const currencyLabel = displayMode === 'ORIGINAL' ? `${getCurrencySymbol(baseCurrency)} · totales agregados en moneda base` : currencySymbol;

        const ws = wb.addWorksheet('Reporte de Ventas');
        ws.getColumn(1).width = 8; ws.getColumn(2).width = 35; ws.getColumn(3).width = 25; ws.getColumn(4).width = 25;

        let currentRow = 1;

        if (logoUrl) {
          const base64Logo = await getBase64Image(logoUrl);
          if (base64Logo) {
            const logoId = wb.addImage({ base64: base64Logo, extension: 'png' });
            ws.addImage(logoId, { tl: { col: 1.5, row: 0 }, ext: { width: 56, height: 40 } });
            currentRow = 3;
          }
        }

        ws.mergeCells(`A${currentRow}:E${currentRow}`);
        const cellName = ws.getCell(`A${currentRow}`); cellName.value = companyName;
        cellName.font = { size: 18, bold: true, color: { argb: `FF${primaryHex}` } }; cellName.alignment = { horizontal: 'center' }; currentRow++;

        ws.mergeCells(`A${currentRow}:E${currentRow}`);
        const cellTitle = ws.getCell(`A${currentRow}`); cellTitle.value = 'Reporte de Ventas';
        cellTitle.font = { size: 13, bold: true }; cellTitle.alignment = { horizontal: 'center' }; currentRow++;

        ws.mergeCells(`A${currentRow}:E${currentRow}`);
        const cellCurrency = ws.getCell(`A${currentRow}`);
        cellCurrency.value = `Moneda: ${currencyLabel}  |  Período: ${rangeLabel}  |  ${new Date().toLocaleDateString('es-NI')}`;
        cellCurrency.font = { size: 10, italic: true, color: { argb: 'FF888888' } }; cellCurrency.alignment = { horizontal: 'center' }; currentRow += 2;

        const kpis = [
          { label: 'VENTAS NETAS', value: formatConvertedAmount(ventasNetas, 'NIO'), detail: `${facturasValidas} fact.`, bgColor: 'FF10B981' },
          { label: 'COBRANZA', value: formatConvertedAmount(totalPaid, 'NIO'), detail: `${pagosDelPeriodo} cobros`, bgColor: 'FF3B82F6' },
          { label: 'UTILIDAD BRUTA', value: grossProfit === null ? 'N/D' : formatConvertedAmount(grossProfit, 'NIO'), detail: costMissing ? 'Sin costos' : 'Real', bgColor: 'FF06B6D4' },
          { label: 'MARGEN BRUTO', value: grossMargin === null ? 'N/D' : `${grossMargin.toFixed(1)}%`, detail: costMissing ? 'Sin costos' : 'Real', bgColor: 'FFA855F7' },
          { label: 'SALDO PENDIENTE', value: formatConvertedAmount(totalPending, 'NIO'), detail: `${pendingCount} fact. pend.`, bgColor: 'FFF43F5E' },
        ];
        prepareExcelKpiColumns(ws, kpis.length);

        ws.getRow(currentRow).height = 18;
        kpis.forEach((kpi, idx) => {
          const cell = ws.getCell(currentRow, idx + 1);
          cell.value = kpi.label; cell.font = { size: 8, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bgColor } }; cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }); currentRow++;
        ws.getRow(currentRow).height = 28;
        kpis.forEach((kpi, idx) => {
          const cell = ws.getCell(currentRow, idx + 1);
          cell.value = kpi.value; cell.font = { size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bgColor } }; cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }); currentRow++;
        ws.getRow(currentRow).height = 16;
        kpis.forEach((kpi, idx) => {
          const cell = ws.getCell(currentRow, idx + 1);
          cell.value = kpi.detail; cell.font = { size: 8, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bgColor } }; cell.alignment = { horizontal: 'center', vertical: 'middle' };
        }); currentRow += 2;
        finalizeExcelKpiRows(ws, kpis.length, currentRow);

        const captureCanvas = async (elementId: string) => {
          const el = document.getElementById(elementId); if (!el) return null;
          try {
            const canvas = await html2canvas(el, { scale: 2, imageTimeout: 1200, backgroundColor: '#ffffff', ignoreElements: (element) => shouldIgnoreExcelCanvasElement(element, el), onclone: (clonedDoc) => { sanitizeHtml2CanvasOklch([elementId], clonedDoc, `#${primaryHex}`, false); prepareExcelCanvasClone([elementId], clonedDoc); } });
            const { width, height } = fitExcelImageDimensions(canvas.width, canvas.height);
            return { base64: canvas.toDataURL('image/png'), width, height };
          } catch (e: any) { console.warn(e); return null; }
        };

        const exportImageIds = ['sales-chart-projection', 'sales-chart-bar', 'sales-chart-pie', 'sales-chart-trend', 'sales-health-card'];
        const capturedImages = await Promise.all(exportImageIds.map(captureCanvas));
        capturedImages.forEach((image) => {
          if (image) currentRow = addExcelCanvasImage(wb, ws, image, currentRow);
        });

        while (ws.rowCount < currentRow) ws.addRow([]); ws.addRow([]);

        const renderTopTable = (title: string, data: any[], isMargin: boolean) => {
          appendDashboardExcelTable(ws, title, ['#', 'Nombre', 'Monto'], data.map((item, idx) => [
            idx + 1,
            item.name || 'Sin nombre',
            isMargin
              ? convertDisplayAmount(Number(item.profit ?? item.margin ?? 0), baseCurrency)
              : convertDisplayAmount(Number(item.ventas ?? item.value ?? 0), baseCurrency),
          ]));
        };

        renderTopTable('Principales Clientes por Ventas Netas', topCustomers.list.slice(0, 5), false);
        renderTopTable('Productos con Mayor Contribución', visibleProducts.slice(0, 5), true);

        await downloadExcelWorkbook(wb, buildReportDownloadFileName(['reporte_ventas'], 'xlsx', dateRange));
        toast.success("Excel generado exitosamente");
      } catch (e: any) { console.error(e); toast.apiFailure(e, 'No se pudo generar el Excel del reporte de ventas.'); }
    }
  }));

  if (loading) {
    return (
      <div className="h-96 flex flex-col items-center justify-center gap-4 text-muted-foreground">
        <Activity className="size-12 animate-pulse text-primary opacity-50" />
        <p className="font-black uppercase tracking-widest text-[10px]">Cuantificando Crecimiento Comercial...</p>
      </div>
    );
  }

  const statusBadge = (status: string) => {
    const s = String(status || '').toUpperCase();
    const label = STATUS_LABEL[s] || 'Pendiente';
    const color = STATUS_COLOR[s] || 'bg-slate-400/10 text-slate-400';
    return <span className={cn("text-[9px] px-1.5 py-0.5 rounded-full font-bold whitespace-nowrap", color)}>{label}</span>;
  };

  const renderSalesMoneyKpi = (
    key: string,
    title: string,
    Icon: any,
    total: number | null,
    amountByCurrency: (currency: SupportedCurrency) => number,
    className: string,
    valueClass: string,
    detailByCurrency: (currency: SupportedCurrency) => string,
    onClick?: () => void,
  ) => displayMode === 'ORIGINAL'
    ? originalCurrencies.map((currency) => (
      <Card key={`${key}-${currency}`} className={`${className} relative overflow-hidden group hover:shadow-lg transition-all ${onClick ? 'cursor-pointer' : ''}`} onClick={onClick}>
        <div className="absolute top-2 right-2 opacity-10 group-hover:opacity-20 transition-opacity"><Icon className="size-10" /></div>
        <CardHeader className="pb-1"><CardTitle className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5"><Icon className={cn('size-3.5', valueClass)} /> {title} ({currency})</CardTitle></CardHeader>
        <CardContent><p className={cn('text-xl font-black', valueClass)}>{total === null ? 'N/D' : formatExplicitAmount(amountByCurrency(currency), currency)}</p><p className="text-[10px] text-muted-foreground mt-0.5">{detailByCurrency(currency)}</p></CardContent>
      </Card>
    ))
    : (
      <Card className={`${className} relative overflow-hidden group hover:shadow-lg transition-all ${onClick ? 'cursor-pointer' : ''}`} onClick={onClick}>
        <div className="absolute top-2 right-2 opacity-10 group-hover:opacity-20 transition-opacity"><Icon className="size-10" /></div>
        <CardHeader className="pb-1"><CardTitle className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5"><Icon className={cn('size-3.5', valueClass)} /> {title}{valuationModeSuffix ? ` (${displayCurrency} · ${valuationModeLabel})` : ` (${displayCurrency})`}</CardTitle></CardHeader>
        <CardContent><p className={cn('text-xl font-black', valueClass)}>{total === null ? 'N/D' : formatConvertedAmount(total, 'NIO')}</p><p className="text-[10px] text-muted-foreground mt-0.5">{detailByCurrency(baseCurrency)}</p></CardContent>
      </Card>
    );

  const canShowDona = catComposition.validCount >= 2 || (catComposition.data.length >= 2 && !catComposition.onlyUncategorized);

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <p className="text-[10px] text-muted-foreground font-semibold">Período analizado: <span className="text-foreground font-black uppercase">{rangeLabel}</span></p>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <span className="shrink-0 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Comparación</span>
          <Select disabled={!hasComparablePeriod} value={comparison} onValueChange={(v) => setComparison(v as 'anterior' | 'anio-anterior')}>
            <SelectTrigger className="h-8 w-full max-w-full text-xs bg-background sm:w-[240px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="anterior">Período anterior</SelectItem>
              <SelectItem value="anio-anterior">Mismo período del año anterior</SelectItem>
            </SelectContent>
          </Select>
          {!hasComparablePeriod && <span className="w-full text-right text-[10px] text-muted-foreground">Selecciona un período acotado para comparar</span>}
        </div>
      </div>

      {/* ═══ KPI Cards (Dashboard Style) ═══ */}
      <div id="sales-report-kpis" className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        {renderSalesMoneyKpi('net', 'Ventas Netas', ShoppingCart, ventasNetas, originalNet, 'border-emerald-500/20 bg-gradient-to-br from-emerald-500/5 to-transparent', 'text-emerald-500', (currency) => `${originalCount(fInv, currency)} facturas válidas · brutas − devoluciones − notas de crédito`, () => setModal({ type: 'invoices' }))}

        {renderSalesMoneyKpi('paid', 'Cobranza del Período', Scale, totalPaid, originalPaid, 'border-blue-500/20 bg-gradient-to-br from-blue-500/5 to-transparent', 'text-blue-500', (currency) => `${originalCount(fPay, currency)} cobros recibidos`)}

        {renderSalesMoneyKpi('gross', 'Utilidad Bruta', DollarSign, grossProfit, (currency) => originalNet(currency) - originalCost(currency), 'border-cyan-500/20 bg-gradient-to-br from-cyan-500/5 to-transparent', 'text-cyan-500', (currency) => costMissing > 0 ? `${costMissing} producto(s) sin costo registrado` : `Ventas netas − costo · ${originalCount(fInv, currency)} facturas`)}

        {/* Margen Bruto */}
        <Card className="border-purple-500/20 bg-gradient-to-br from-purple-500/5 to-transparent relative overflow-hidden group hover:shadow-lg transition-all">
          <div className="absolute top-2 right-2 opacity-10 group-hover:opacity-20 transition-opacity"><Percent className="size-10" /></div>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
              <Percent className="size-3.5 text-purple-500" /> Margen Bruto
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-purple-500">{grossMargin === null ? 'N/D' : `${grossMargin.toFixed(1)}%`}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              {costMissing > 0 ? 'No calculable por costos faltantes' : 'Utilidad bruta ÷ ventas netas'}
            </p>
          </CardContent>
        </Card>

        {renderSalesMoneyKpi('pending', 'Saldo Pendiente por Cobrar', Clock, totalPending, originalPending, 'border-rose-500/20 bg-gradient-to-br from-rose-500/5 to-transparent', 'text-rose-500', (currency) => `${originalCount(fInv.filter((invoice) => String(invoice.status || '').toUpperCase() !== 'PAID'), currency)} facturas pendientes`, () => setModal({ type: 'cxc' }))}
      </div>

      {/* ═══ Charts Row: Proyección + Composición ═══ */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card id="sales-chart-projection" className="min-w-0 border-border/50 lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" /> Proyección de Cierre de Ventas
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!projection ? (
              <div className="h-[320px] w-full flex flex-col items-center justify-center gap-3 text-center">
                <TrendingUp className="size-10 text-muted-foreground/30" />
                <p className="text-sm font-bold text-muted-foreground">Seleccione un período acotado</p>
                <p className="text-xs text-muted-foreground/70 max-w-md">La proyección de cierre está disponible para períodos con fecha de fin definida (hoy, semana, mes, trimestre o año).</p>
              </div>
            ) : (
              <div className="h-[320px] w-full pt-2 flex flex-col">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 pb-3">
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="size-3.5 text-primary" />
                    <p className="text-xs font-black">
                      Cierre estimado: <span className="text-primary">{formatConvertedAmount(projection.projectedClose, 'NIO')}</span>
                    </p>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Basado en {projection.elapsedDays} de {projection.totalDays} días transcurridos</p>
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full font-bold bg-amber-500/10 text-amber-500 uppercase" title="La estimación se basa en el ritmo promedio diario del período actual. Puede variar por estacionalidad, días no laborables, ventas extraordinarias o cambios en la demanda.">
                    Confiabilidad {projection.confidence}
                  </span>
                </div>
                <div className="min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={projection.data} margin={{ top: 14, right: 8, bottom: 4, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 11, fontWeight: 600 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--foreground)', fontSize: 11 }} tickFormatter={fmtChartAxis} />
                      <Tooltip contentStyle={DARK_TOOLTIP} formatter={(v: any) => [v === null || v === undefined ? '—' : formatConvertedAmount(Number(v), 'NIO'), 'Acumulado']} labelFormatter={() => `Período: ${rangeLabel}`} cursor={{ stroke: 'rgba(148,163,184,0.4)', strokeDasharray: '4 4' }} />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', fontWeight: 700, color: 'var(--foreground)' }} />
                      {projection.estCount > 0 && <ReferenceLine x={projection.data[Math.max(0, projection.data.length - projection.estCount - 1)]?.label} stroke="#f59e0b" strokeDasharray="6 3" label={{ value: 'Proyección', position: 'top', style: { fontSize: '10px', fill: '#f59e0b', fontWeight: 700 } }} />}
                      <Line type="monotone" dataKey="acumulado" name="Venta acumulada real" stroke="#3b82f6" strokeWidth={3} dot={{ r: 3.5, fill: '#3b82f6' }} connectNulls />
                      <Line type="monotone" dataKey="cierre" name="Proyección de cierre" stroke="#f59e0b" strokeWidth={3} strokeDasharray="6 3" dot={{ r: 3.5, fill: '#f59e0b' }} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div className="pt-2">
                  {forecast ? (
                    <p className="text-[10px] text-muted-foreground">
                      Pronóstico de próximos períodos (base: media móvil de meses con actividad):
                      {forecast.months.map((m) => (
                        <span key={m.label} className="ml-2 font-bold text-purple-400">{m.label}: {formatConvertedAmount(m.value, 'NIO')}</span>
                      ))}
                    </p>
                  ) : (
                    <p className="text-[10px] text-muted-foreground">El pronóstico de próximos períodos estará disponible al acumular suficiente historial (mínimo seis meses cerrados con al menos cuatro con actividad real).</p>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="sales-chart-pie" className="min-w-0 border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <PieChartIcon className="size-4 text-primary" /> Distribución de Ventas por Categoría
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[320px] w-full">
              {!catComposition.hasData ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-center">
                  <PieChartIcon className="size-10 text-muted-foreground/30" />
                  <p className="text-sm font-bold text-muted-foreground">Sin información disponible</p>
                  <p className="text-xs text-muted-foreground/70">Selecciona un período con facturas para ver la distribución.</p>
                </div>
              ) : catComposition.onlyUncategorized ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <PieChartIcon className="size-10 text-muted-foreground/30" />
                  <p className="text-sm font-bold text-muted-foreground">Productos sin categorizar</p>
                  <p className="text-xs text-muted-foreground/70 max-w-xs">Todos los productos vendidos en este período están pendientes de categorización.</p>
                  <button onClick={() => setModal({ type: 'uncategorized' })} className="text-[10px] font-black uppercase tracking-wider text-primary hover:text-primary flex items-center gap-1">
                    Ver productos sin categoría <ArrowUpRight className="size-3" />
                  </button>
                </div>
              ) : !canShowDona ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <Package className="size-10 text-muted-foreground/30" />
                  <p className="text-sm font-bold text-muted-foreground">Categoría única en el período</p>
                  <p className="text-xs text-muted-foreground/70 max-w-xs">
                    {catComposition.data.map((c: any) => `${c.name}: ${formatConvertedAmount(c.value, 'NIO')}`).join(' · ')}
                  </p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={catComposition.data}
                      innerRadius={60}
                      outerRadius={90}
                      paddingAngle={0}
                      dataKey="value"
                      nameKey="name"
                    >
                      {catComposition.data.map((_, idx) => (
                        <Cell key={idx} fill={SALES_CATEGORY_COLORS[idx % SALES_CATEGORY_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={DARK_TOOLTIP}
                      labelStyle={{ color: '#f4f4f5', fontWeight: 700 }}
                      itemStyle={{ color: '#f4f4f5' }}
                      formatter={(v: number, name: string, item: any) => {
                        const raw = item?.payload as any;
                        const pct = catComposition.total > 0 ? ((Number(v) / catComposition.total) * 100).toFixed(1) : '0.0';
                        const categoryIndex = catComposition.data.findIndex((category) => category.name === String(name));
                        const categoryColor = item?.color || SALES_CATEGORY_COLORS[Math.max(0, categoryIndex) % SALES_CATEGORY_COLORS.length];
                        const unitsValue = Number(raw?.unidades);
                        const units = Number.isFinite(unitsValue) ? formatQuantityNumber(unitsValue, raw?.allowsFractions) : '0';
                        return [
                          <span key="v" style={{ color: '#f4f4f5' }}>
                            {formatConvertedAmount(Number(v), 'NIO')} · Participación: {pct}%<br />
                            <span style={{ color: categoryColor }}>Unidades: {units} · Productos: {raw?.productos ?? 0}</span>
                          </span>,
                          <span key="name" style={{ color: '#f4f4f5', fontWeight: 700 }}>{String(name)}</span>
                        ];
                      }}
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    />
                    <Legend verticalAlign="bottom" height={36} formatter={(value: string) => <span style={{ color: 'var(--foreground)', fontSize: 11 }}>{value}</span>} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            {catComposition.data.length > 0 && (
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto min-w-0" role="region" aria-label="Desglose de ventas por categoría" tabIndex={0}>
                {catComposition.data.map((category, index) => (
                  <div key={category.name} className="min-w-0 rounded-lg border border-border/50 bg-muted/30 p-2 text-xs">
                    <div className="flex min-w-0 items-start gap-2">
                      <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: SALES_CATEGORY_COLORS[index % SALES_CATEGORY_COLORS.length] }} />
                      <span className="min-w-0 break-words font-bold">{category.name}</span>
                    </div>
                    <p className="mt-1 break-words font-black">{formatConvertedAmount(category.value, 'NIO')} · {catComposition.total > 0 ? ((category.value / catComposition.total) * 100).toFixed(1) : '0.0'}%</p>
                    <p className="text-muted-foreground">{formatQuantityNumber(category.unidades, category.allowsFractions)} unidades · {category.productos.toLocaleString('es-NI')} productos</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ═══ Evolution & Billing Comparison ═══ */}
      <div className="grid grid-cols-1 gap-6">
        <Card id="sales-chart-trend" className="border-border/50">
          <CardHeader className="pb-2">
            <div className="flex flex-col gap-2">
              <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                <Activity className="size-4 text-primary" /> Evolución de Ventas
              </CardTitle>
              <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg w-fit">
                <button onClick={() => setEvolutionTab('acumulada')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${evolutionTab === 'acumulada' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Evolución acumulada</button>
                <button onClick={() => setEvolutionTab('aging')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${evolutionTab === 'aging' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Antigüedad de CxC</button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {evolutionTab === 'acumulada' ? (
              <div className="h-[200px] w-full pt-3">
                {serie.points.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 text-center">
                    <Activity className="size-8 text-muted-foreground/30" />
                    <p className="text-xs font-bold text-muted-foreground">Sin movimientos registrados en este período</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={serie.points} margin={{ top: 14, right: 8, bottom: 4, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 11 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--foreground)', fontSize: 11 }} tickFormatter={fmtChartAxis} />
                      <Tooltip
                        contentStyle={DARK_TOOLTIP}
                        cursor={{ stroke: 'rgba(148,163,184,0.4)', strokeDasharray: '4 4' }}
                        formatter={(v: any, name: string) => {
                          if (v === null || v === undefined) return ['—', name];
                          return [formatConvertedAmount(Number(v), 'NIO'), name === 'ventas' ? 'Venta del intervalo' : 'Acumulado'];
                        }}
                        labelFormatter={(l: any) => `${l} · ${rangeLabel}`}
                      />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', fontWeight: 700, color: 'var(--foreground)' }} />
                      <Bar dataKey="ventas" name="Ventas netas" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={26} />
                      <Line type="monotone" dataKey="acumulado" name="Acumulado" stroke="#10b981" strokeWidth={2.5} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            ) : (
              <div className="h-[200px] w-full pt-3">
                {cxcAging.every(b => b.monto === 0) ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 text-center">
                    <Clock className="size-8 text-muted-foreground/30" />
                    <p className="text-xs font-bold text-muted-foreground">Sin cuentas por cobrar</p>
                    <p className="text-[10px] text-muted-foreground/70">No existen facturas pendientes para el período y filtros seleccionados.</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cxcAging} layout="vertical" margin={{ left: 10, right: 24 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                      <XAxis type="number" tick={{ fill: 'var(--foreground)', fontSize: 11 }} tickFormatter={fmtChartAxis} />
                      <YAxis dataKey="label" type="category" tick={{ fill: '#9ca3af', fontSize: 11, fontWeight: 600 }} width={110} />
                      <Tooltip contentStyle={DARK_TOOLTIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} formatter={(v: number, _name: string, item: any) => {
                        const raw = item?.payload as any;
                        return [`${formatConvertedAmount(Number(v), 'NIO')} · ${raw?.facturas ?? 0} facturas · ${(raw?.pct ?? 0).toFixed(1)}% de la cartera`, 'Monto'];
                      }} />
                      <Bar dataKey="monto" name="Monto" radius={[0, 5, 5, 0]} maxBarSize={18}>
                        {cxcAging.map((_, i) => <Cell key={i} fill={['#10b981', '#f59e0b', '#f97316', '#ef4444', '#b91c1c'][i % 5]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="sales-chart-bar" className="border-border/50">
          <CardHeader className="pb-2">
            <div className="flex flex-col gap-2">
              <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                <BarChart3 className="size-4 text-primary" /> Ventas Facturadas y Cobros Recibidos
              </CardTitle>
              <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg w-fit">
                <button onClick={() => setCobroMode('todos')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${cobroMode === 'todos' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Cobros totales</button>
                <button onClick={() => setCobroMode('periodo')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${cobroMode === 'periodo' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Solo del período</button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full pt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie.points} barGap={6} margin={{ top: 16, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 11, fontWeight: 600 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--foreground)', fontSize: 11 }} tickFormatter={fmtChartAxis} />
                  <Tooltip
                    contentStyle={DARK_TOOLTIP}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    formatter={(v: any, name: string, item: any) => {
                      const raw = item?.payload as any;
                      if (name === 'Ventas netas facturadas') return [formatConvertedAmount(Number(v), 'NIO'), name];
                      if (name === 'Cobros totales recibidos') {
                        const delPeriodo = raw?.cobradoPeriodo ?? 0;
                        return [`${formatConvertedAmount(Number(v), 'NIO')} · de facturas del período: ${formatConvertedAmount(delPeriodo, 'NIO')} · cartera anterior: ${formatConvertedAmount(Math.max(0, Number(v) - delPeriodo), 'NIO')}`, name];
                      }
                      return [formatConvertedAmount(Number(v), 'NIO'), name];
                    }}
                    labelFormatter={(l: any) => `${l} · ${rangeLabel}`}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px', fontWeight: 700, color: 'var(--foreground)' }} />
                  <Bar dataKey="ventas" name="Ventas netas facturadas" fill="#3b82f6" radius={[6, 6, 0, 0]}>
                    <LabelList dataKey="ventas" position="top" formatter={(v: any) => Number(v) > 0 ? fmtChartLabel(Number(v)) : ''} style={{ fontSize: 8, fill: '#3b82f6', fontWeight: 700, whiteSpace: 'nowrap' }} />
                  </Bar>
                  <Bar dataKey={cobroMode === 'todos' ? 'cobrado' : 'cobradoPeriodo'} name={cobroMode === 'todos' ? 'Cobros totales recibidos' : 'Cobros de facturas del período'} fill={cobroMode === 'todos' ? '#10b981' : '#06b6d4'} radius={[6, 6, 0, 0]}>
                    <LabelList dataKey={cobroMode === 'todos' ? 'cobrado' : 'cobradoPeriodo'} position="top" formatter={(v: any) => Number(v) > 0 ? fmtChartLabel(Number(v)) : ''} style={{ fontSize: 8, fill: cobroMode === 'todos' ? '#10b981' : '#06b6d4', fontWeight: 700, whiteSpace: 'nowrap' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2">
              <div className="flex items-center gap-1.5">
                <CreditCard className="size-3.5 text-teal-400" />
                <p className="text-[10px] font-black uppercase tracking-wider">Conversión de facturación en efectivo del período</p>
              </div>
              {conversionPct === null ? (
                <p className="text-[10px] text-muted-foreground">0% convertido · Las facturas del período todavía no registran cobros aplicados</p>
              ) : (
                <p className="text-[10px] text-muted-foreground">
                  <span className="font-black text-teal-400">{conversionPct.toFixed(1)}%</span> · {formatConvertedAmount(cobrosDeFacturasDelPeriodo, 'NIO')} cobrados de {formatConvertedAmount(ventasNetas, 'NIO')} facturados
                </p>
              )}
            </div>
            <p className="text-[9px] text-muted-foreground/60 mt-1">Los cobros recibidos pueden incluir pagos de facturas emitidas en períodos anteriores.</p>
          </CardContent>
        </Card>
      </div>

      {/* ═══ Resumen Operativo de Ventas ═══ */}
      <Card id="sales-health-card" className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
            <Users className="size-4 text-primary" /> Resumen Operativo de Ventas
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            <div className="p-4 rounded-xl bg-rose-500/5 border border-rose-500/10 cursor-pointer hover:bg-rose-500/10 transition-all" onClick={() => setModal({ type: 'ajustes' })}>
              <div className="flex items-center gap-1.5">
                <Receipt className="size-3.5 text-rose-500" />
                <p className="text-[10px] font-bold text-muted-foreground uppercase">Descuentos y Devoluciones</p>
              </div>
              <p className="text-xl font-black text-rose-500">{formatConvertedAmount(ajustes, 'NIO')}</p>
              <p className="text-[9px] text-muted-foreground mt-0.5">
                {ventasBrutas > 0 ? `${((ajustes / ventasBrutas) * 100).toFixed(1)}% de las ventas brutas` : '0.0% de las ventas brutas'}
              </p>
              <p className="text-[9px] text-muted-foreground/60 mt-0.5 flex items-center gap-1">
                <span className="cursor-help flex items-center gap-1" title={`Descuentos: ${formatConvertedAmount(descuentos, 'NIO')} · Devoluciones: ${formatConvertedAmount(devoluciones, 'NIO')} · Notas de crédito: ${formatConvertedAmount(notasCredito, 'NIO')}`}>
                  <Info className="size-3 shrink-0" /> Ver detalle
                </span>
              </p>
            </div>
            <div className="p-4 rounded-xl bg-orange-500/5 border border-orange-500/10">
              <div className="flex items-center gap-1.5">
                <Package className="size-3.5 text-orange-500" />
                <p className="text-[10px] font-bold text-muted-foreground uppercase">Costo de Venta</p>
              </div>
              <p className="text-xl font-black text-orange-500">{costMissing > 0 ? 'N/D' : formatConvertedAmount(totalCost, 'NIO')}</p>
              {costMissing > 0 ? (
                <button onClick={() => setModal({ type: 'costs' })} className="mt-1 text-[9px] font-black uppercase tracking-wider text-orange-400 hover:text-orange-300">
                  {costMissing} producto(s) sin costo · Completar costos
                </button>
              ) : (
                <p className="text-[9px] text-muted-foreground mt-0.5">{ventasNetas > 0 ? `${((totalCost / ventasNetas) * 100).toFixed(1)}% de las ventas netas` : 'Costo real de lo vendido'}</p>
              )}
            </div>
            <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/10">
              <div className="flex items-center gap-1.5">
                <ShoppingCart className="size-3.5 text-blue-500" />
                <p className="text-[10px] font-bold text-muted-foreground uppercase">Ticket Promedio</p>
              </div>
              <p className="text-xl font-black text-blue-500">{formatConvertedAmount(avgTicket, 'NIO')}</p>
              <p className="text-[9px] text-muted-foreground mt-0.5">{facturasValidas} facturas · {ticketTrend.text}</p>
            </div>
            <div className="p-4 rounded-xl bg-violet-500/5 border border-violet-500/10">
              <div className="flex items-center gap-1.5">
                <Clock className="size-3.5 text-violet-500" />
                <p className="text-[10px] font-bold text-muted-foreground uppercase">Plazo Promedio de Cobro</p>
              </div>
              <p className="text-xl font-black text-violet-500">
                {plazoPromedioCobro.value === null ? 'N/D' : plazoPromedioCobro.value === 0 ? 'Mismo día' : `${plazoPromedioCobro.value.toFixed(1)} días`}
              </p>
              <p className="text-[9px] text-muted-foreground mt-0.5">
                {plazoPromedioCobro.count === 0 ? 'Sin facturas pagadas para calcular el plazo' : `Basado en ${formatQuantityNumber(plazoPromedioCobro.count)} factura(s) pagada(s)`}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ═══ Top Items ═══ */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Principales Clientes */}
        <Card id="top-customers-card" className="border-blue-500/20 min-w-0">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <Users className="size-4 text-blue-500" /> Principales Clientes por Ventas Netas
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {topCustomers.list.length === 0 ? (
              <div className="h-40 flex flex-col items-center justify-center gap-2 text-center">
                <Users className="size-8 text-muted-foreground/30" />
                <p className="text-xs font-bold text-muted-foreground">Sin clientes con ventas en el período</p>
              </div>
            ) : (
              <>
                <div className={cn("flex items-center gap-2 px-3 py-2 rounded-xl text-[10px] font-bold", topCustomers.top5Share > 60 ? "bg-amber-500/10 text-amber-500 border border-amber-500/20" : "bg-muted/30 text-muted-foreground")}>
                  <AlertTriangle className={cn("size-3.5", topCustomers.top5Share > 60 ? "text-amber-500" : "text-muted-foreground/50")} />
                  {topCustomers.top5Share > 60
                    ? `Los cinco principales clientes representan el ${topCustomers.top5Share.toFixed(1)}% de las ventas. Alta concentración de ventas en pocos clientes: riesgo de dependencia comercial.`
                    : `Los cinco principales clientes representan el ${topCustomers.top5Share.toFixed(1)}% de las ventas.`}
                </div>
                {topCustomers.list.slice(0, 5).map((c, idx) => (
                  <button
                    key={c.name}
                    onClick={() => setModal({ type: 'customer', data: c })}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-blue-500/5 border border-blue-500/10 hover:bg-blue-500/10 hover:border-blue-500/30 transition-all cursor-pointer gap-4 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="size-7 rounded-lg bg-blue-500/20 flex items-center justify-center text-[10px] font-black text-blue-600 shrink-0">
                        #{idx + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate">{c.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate flex items-center gap-1">
                          {formatConvertedAmount(c.ventas, 'NIO')} · {c.pct.toFixed(1)}% de las ventas · {c.facturas} facturas
                          {c.saldo > 0 && <span className="text-rose-400 font-bold"> · saldo {formatConvertedAmount(c.saldo, 'NIO')}</span>}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {c.trendPct !== null && (
                        <span className={`text-[9px] font-bold ${c.trendPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`} title={`vs. ${prevLabel}`}>
                          {c.trendPct >= 0 ? '↑' : '↓'} {Math.abs(c.trendPct).toFixed(1)}%
                        </span>
                      )}
                      <Eye className="size-4 text-blue-400 shrink-0 opacity-50" />
                    </div>
                  </button>
                ))}
                {topCustomers.list.length > 5 && (
                  <button onClick={() => setModal({ type: 'customers' })} className="w-full text-center py-2 text-[10px] font-black uppercase tracking-wider text-blue-400 hover:text-blue-300 flex items-center justify-center gap-1">
                    Ver todos ({topCustomers.list.length}) <ArrowUpRight className="size-3" />
                  </button>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* Productos con Mayor Contribución */}
        <Card id="top-products-card" className="border-purple-500/20 min-w-0">
          <CardHeader className="pb-2">
            <div className="flex flex-col gap-2">
              <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
                <ShoppingCart className="size-4 text-purple-500" /> Productos con Mayor Contribución a Ventas
              </CardTitle>
              <div className="flex items-center gap-1 bg-muted/30 p-0.5 rounded-lg w-fit">
                <button onClick={() => setProductMetric('revenue')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${productMetric === 'revenue' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Facturación</button>
                <button onClick={() => setProductMetric('qty')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${productMetric === 'qty' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Unidades</button>
                <button onClick={() => setProductMetric('profit')} className={`px-3 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all ${productMetric === 'profit' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Utilidad bruta</button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {productMetric === 'profit' && costMissing > 0 ? (
              <div className="h-40 flex flex-col items-center justify-center gap-3 text-center">
                <AlertTriangle className="size-8 text-amber-500/60" />
                <p className="text-xs font-bold text-muted-foreground max-w-xs">No disponible: existen productos vendidos sin costo registrado.</p>
                <button onClick={() => setModal({ type: 'costs' })} className="text-[10px] font-black uppercase tracking-wider text-purple-400 hover:text-purple-300 flex items-center gap-1">
                  Revisar productos sin costo <ArrowUpRight className="size-3" />
                </button>
              </div>
            ) : visibleProducts.length === 0 ? (
              <div className="h-40 flex flex-col items-center justify-center gap-2 text-center">
                <ShoppingCart className="size-8 text-muted-foreground/30" />
                <p className="text-xs font-bold text-muted-foreground">Sin productos vendidos en el período</p>
              </div>
            ) : (
              <>
                {visibleProducts.slice(0, 5).map((p, idx) => (
                  <button
                    key={p.name}
                    onClick={() => setModal({ type: 'product', data: p })}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-purple-500/5 border border-purple-500/10 hover:bg-purple-500/10 hover:border-purple-500/30 transition-all cursor-pointer gap-4 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="size-7 rounded-lg bg-purple-500/20 flex items-center justify-center text-[10px] font-black text-purple-600 shrink-0">
                        #{idx + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate">{p.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {productMetric === 'qty'
                            ? `${formatQuantityNumber(p.qty, p.allowsFractions)} unidades · ${formatConvertedAmount(p.revenue, 'NIO')} · precio promedio ${formatConvertedAmount(p.priceAvg, 'NIO')}`
                            : productMetric === 'profit'
                            ? `Utilidad bruta: ${formatConvertedAmount(p.profit, 'NIO')} · margen ${p.margin === null ? 'N/D' : `${p.margin.toFixed(1)}%`}`
                            : `${formatConvertedAmount(p.revenue, 'NIO')} · ${formatQuantityNumber(p.qty, p.allowsFractions)} unidades · participación ${topProducts.prodTotal > 0 ? ((p.revenue / topProducts.prodTotal) * 100).toFixed(1) : '0.0'}%`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {p.trendPct !== null && (
                        <span className={`text-[9px] font-bold ${p.trendPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`} title={`vs. ${prevLabel}`}>
                          {p.trendPct >= 0 ? '↑' : '↓'} {Math.abs(p.trendPct).toFixed(1)}%
                        </span>
                      )}
                      <span className="text-xs font-black text-purple-500">
                        {productMetric === 'qty' ? `${formatQuantityNumber(p.qty, p.allowsFractions)} uds.` : productMetric === 'profit' ? formatConvertedAmount(p.profit, 'NIO') : formatConvertedAmount(p.revenue, 'NIO')}
                      </span>
                      <Eye className="size-4 text-purple-400 shrink-0 opacity-50" />
                    </div>
                  </button>
                ))}
                {visibleProducts.length > 5 && (
                  <button onClick={() => setModal({ type: 'products' })} className="w-full text-center py-2 text-[10px] font-black uppercase tracking-wider text-purple-400 hover:text-purple-300 flex items-center justify-center gap-1">
                    Ver todos ({visibleProducts.length}) <ArrowUpRight className="size-3" />
                  </button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ═══ Detail Modals ═══ */}
      <Dialog open={!!modal} onOpenChange={(open) => { if (!open) setModal(null); }}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {modal?.type === 'invoices' && <><Receipt className="size-4" /> Detalle de Facturas del Período</>}
              {modal?.type === 'cxc' && <><Clock className="size-4" /> Cuentas por Cobrar</>}
              {modal?.type === 'costs' && <><AlertTriangle className="size-4" /> Completar Costos</>}
              {modal?.type === 'ajustes' && <><Receipt className="size-4" /> Descuentos, Devoluciones y Notas de Crédito</>}
              {modal?.type === 'customers' && <><Users className="size-4" /> Todos los Clientes</>}
              {modal?.type === 'products' && <><ShoppingCart className="size-4" /> Todos los Productos</>}
              {modal?.type === 'uncategorized' && <><PieChartIcon className="size-4" /> Productos sin Categorizar</>}
              {modal?.type === 'customer' && <><Users className="size-4" /> Detalle del Cliente</>}
              {modal?.type === 'product' && <><ShoppingCart className="size-4" /> Detalle del Producto</>}
            </DialogTitle>
            <DialogDescription>
              {modal?.type === 'invoices' && `Facturas válidas del período (${sortedInvoices.length}).`}
              {modal?.type === 'cxc' && `Facturas pendientes de cobro (${sortedPending.length}).`}
              {modal?.type === 'costs' && (missingCostProducts.length > 0 ? `${missingCostProducts.length} producto(s) vendidos sin costo registrado.` : 'No hay productos pendientes de costo.')}
              {modal?.type === 'ajustes' && 'Conciliación de ajustes sobre las ventas del período.'}
              {modal?.type === 'customers' && `${topCustomers.list.length} clientes con ventas en el período.`}
              {modal?.type === 'products' && `${visibleProducts.length} productos vendidos en el período.`}
              {modal?.type === 'uncategorized' && `${uncategorizedProducts.length} producto(s) pendientes de categorización.`}
              {modal?.type === 'customer' && 'Información del cliente y su historial de compras.'}
              {modal?.type === 'product' && 'Rendimiento del producto en el período seleccionado.'}
            </DialogDescription>
          </DialogHeader>

          {modal?.type === 'invoices' && (
            <div className="space-y-2">
              {sortedInvoices.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Sin facturas válidas en el período.</p>
              ) : (
                sortedInvoices.slice(0, 150).map(inv => (
                  <div key={inv.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30">
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{inv.number} · {inv.customer?.name || inv.customerName || 'Consumidor Final'}</p>
                      <p className="text-[10px] text-muted-foreground">{(toDate(inv.date || inv.createdAt) || new Date()).toLocaleDateString('es-NI')}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {statusBadge(inv.status)}
                      <p className="text-xs font-black">{formatConvertedAmount(toNio(inv), 'NIO')}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {modal?.type === 'cxc' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2 pb-1">
                <div className="p-2 rounded-lg bg-rose-500/5 border border-rose-500/10 text-center flex-1 min-w-[120px]">
                  <p className="text-[9px] font-bold text-muted-foreground uppercase">Saldo total</p>
                  <p className="text-sm font-black text-rose-500">{formatConvertedAmount(totalPending, 'NIO')}</p>
                </div>
                <div className="p-2 rounded-lg bg-amber-500/5 border border-amber-500/10 text-center flex-1 min-w-[120px]">
                  <p className="text-[9px] font-bold text-muted-foreground uppercase">Vencido</p>
                  <p className="text-sm font-black text-amber-500">{formatConvertedAmount(vencido, 'NIO')}</p>
                </div>
              </div>
              {sortedPending.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">No existen facturas pendientes para el período y filtros seleccionados.</p>
              ) : (
                sortedPending.slice(0, 100).map(inv => {
                  const due = toDate(inv.dueDate);
                  const days = due ? Math.floor((Date.now() - due.getTime()) / DAY_MS) : -1;
                  return (
                    <div key={inv.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30">
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{inv.number} · {inv.customer?.name || inv.customerName || 'Consumidor Final'}</p>
                        <p className="text-[10px] text-muted-foreground">Vence: {(due || new Date()).toLocaleDateString('es-NI')}{days > 0 ? ` · ${days} días vencido` : ''}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {statusBadge(inv.status)}
                        <p className="text-xs font-black text-rose-500">{formatConvertedAmount(toNioAmt(inv.balanceDue ?? inv.balance ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0)), inv.currency, inv.exchangeRate), 'NIO')}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {modal?.type === 'costs' && (
            <div className="space-y-2">
              {missingCostProducts.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Todos los productos vendidos en el período tienen costo registrado.</p>
              ) : (
                <>
                  <p className="text-[10px] text-amber-500 font-bold">Estos productos impiden el cálculo de utilidad bruta y margen:</p>
                  {missingCostProducts.slice(0, 100).map(p => (
                    <div key={p.name} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30">
                      <p className="text-xs font-bold truncate">{p.name}</p>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-black">{formatQuantityNumber(p.qty, p.allowsFractions)} unidades</p>
                        <p className="text-[10px] text-muted-foreground">{formatConvertedAmount(p.revenue, 'NIO')}</p>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {modal?.type === 'ajustes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/10 text-center">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase">Descuentos</p>
                  <p className="text-lg font-black text-rose-500">{formatConvertedAmount(descuentos, 'NIO')}</p>
                </div>
                <div className="p-3 rounded-xl bg-orange-500/5 border border-orange-500/10 text-center">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase">Devoluciones</p>
                  <p className="text-lg font-black text-orange-500">{formatConvertedAmount(devoluciones, 'NIO')}</p>
                </div>
                <div className="p-3 rounded-xl bg-purple-500/5 border border-purple-500/10 text-center">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase">Notas de crédito</p>
                  <p className="text-lg font-black text-purple-500">{formatConvertedAmount(notasCredito, 'NIO')}</p>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-muted/30">
                <p className="text-[10px] font-bold text-muted-foreground uppercase">Conciliación</p>
                <p className="text-xs mt-1">
                  Ventas brutas: <span className="font-bold">{formatConvertedAmount(ventasBrutas, 'NIO')}</span> · Ajustes: <span className="font-bold text-rose-500">-{formatConvertedAmount(ajustes, 'NIO')}</span> · Ventas netas: <span className="font-black text-emerald-500">{formatConvertedAmount(ventasNetas, 'NIO')}</span>
                </p>
              </div>
            </div>
          )}

          {modal?.type === 'customers' && (
            <div className="space-y-2">
              {topCustomers.list.map((c, idx) => (
                <button key={c.name} onClick={() => setModal({ type: 'customer', data: c })} className="w-full flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30 hover:bg-muted/50 transition-all text-left">
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">#{idx + 1} {c.name}</p>
                    <p className="text-[10px] text-muted-foreground">{c.facturas} facturas{c.saldo > 0 ? ` · saldo ${formatConvertedAmount(c.saldo, 'NIO')}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <p className="text-xs font-black">{c.pct.toFixed(1)}% · {formatConvertedAmount(c.ventas, 'NIO')}</p>
                    <Eye className="size-3.5 text-blue-400 opacity-50" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {modal?.type === 'products' && (
            <div className="space-y-2">
              {visibleProducts.map((p, idx) => (
                <button key={p.name} onClick={() => setModal({ type: 'product', data: p })} className="w-full flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30 hover:bg-muted/50 transition-all text-left">
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">#{idx + 1} {p.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {productMetric === 'qty' ? `${formatQuantityNumber(p.qty, p.allowsFractions)} unidades` : productMetric === 'profit' ? `Utilidad: ${formatConvertedAmount(p.profit, 'NIO')} · margen ${p.margin === null ? 'N/D' : `${p.margin.toFixed(1)}%`}` : `${formatQuantityNumber(p.qty, p.allowsFractions)} unidades · participación ${topProducts.prodTotal > 0 ? ((p.revenue / topProducts.prodTotal) * 100).toFixed(1) : '0.0'}%`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <p className="text-xs font-black">{formatConvertedAmount(p.revenue, 'NIO')}</p>
                    <Eye className="size-3.5 text-purple-400 opacity-50" />
                  </div>
                </button>
              ))}
            </div>
          )}

          {modal?.type === 'uncategorized' && (
            <div className="space-y-2">
              {uncategorizedProducts.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">No hay productos sin categoría en el período.</p>
              ) : (
                uncategorizedProducts.slice(0, 100).map(p => (
                  <div key={p.name} className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/30">
                    <p className="text-xs font-bold truncate">{p.name}</p>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-black">{formatQuantityNumber(p.qty, p.allowsFractions)} unidades</p>
                      <p className="text-[10px] text-muted-foreground">{formatConvertedAmount(p.revenue, 'NIO')}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {modal?.type === 'customer' && (() => {
            const c = modal.data;
            const invs = fInv.filter(i => (i.customer?.name || i.customerName || 'Consumidor Final') === c.name);
            const cobros = fPay.filter(p => (p.customer?.name || p.customerName || 'Consumidor Final') === c.name);
            const prodMap = new Map<string, { name: string; qty: number; revenue: number; allowsFractions: boolean }>();
            invs.forEach(inv => {
              (inv.items || []).forEach((item: any) => {
                const name = item.product?.name || item.description || 'Producto';
                const allowsFractions = unitAllowsFractions(item.product?.unit || item.product?.details?.unit || item.unit, measureUnits);
                const row = prodMap.get(name);
                if (row) row.allowsFractions = row.allowsFractions && allowsFractions;
                const current = row || { name, qty: 0, revenue: 0, allowsFractions };
                current.qty += Number(item.quantity || 0);
                current.revenue += toNioAmt(Number((item.total ?? item.unitPrice * (item.quantity || 1)) || 0), inv.currency, inv.exchangeRate);
                prodMap.set(name, current);
              });
            });
            const cobrosTotal = cobros.reduce((a, p) => a + toNioAmt(p.amount, p.currency, p.exchangeRate), 0);
            const ticket = invs.length > 0 ? c.ventas / invs.length : 0;
            return (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/10">
                  <p className="text-sm font-black">{c.name}</p>
                  <p className="text-xs text-muted-foreground">Total facturado: {formatConvertedAmount(c.ventas, 'NIO')} · Saldo pendiente: {formatConvertedAmount(c.saldo, 'NIO')}</p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Facturas</p>
                    <p className="text-xl font-black text-emerald-500">{invs.length}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-blue-500/5 border border-blue-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Cobros</p>
                    <p className="text-xl font-black text-blue-500">{formatConvertedAmount(cobrosTotal, 'NIO')}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-violet-500/5 border border-violet-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Ticket promedio</p>
                    <p className="text-xl font-black text-violet-500">{formatConvertedAmount(ticket, 'NIO')}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Última compra</p>
                    <p className="text-xl font-black text-amber-500">{c.lastDate ? new Date(c.lastDate).toLocaleDateString('es-NI') : '—'}</p>
                  </div>
                </div>
                {prodMap.size > 0 && (
                  <div>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase mb-2">Productos comprados</p>
                    <div className="space-y-1.5">
                      {Array.from(prodMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10).map(p => (
                        <div key={p.name} className="flex items-center justify-between gap-3 p-2 rounded-lg bg-muted/30">
                          <p className="text-xs font-bold truncate">{p.name}</p>
                          <p className="text-xs font-black shrink-0">{formatQuantityNumber(p.qty, p.allowsFractions)} uds · {formatConvertedAmount(p.revenue, 'NIO')}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {modal?.type === 'product' && (() => {
            const p = modal.data;
            const qty = Number(p.qty || 0);
            return (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-purple-500/5 border border-purple-500/10">
                  <p className="text-sm font-black">{p.name}</p>
                  <p className="text-xs text-muted-foreground">Rendimiento en el período seleccionado</p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Unidades</p>
                    <p className="text-xl font-black text-emerald-500">{formatQuantityNumber(qty, p.allowsFractions)}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-blue-500/5 border border-blue-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Ingresos</p>
                    <p className="text-xl font-black text-blue-500">{formatConvertedAmount(p.revenue, 'NIO')}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-cyan-500/5 border border-cyan-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Utilidad bruta</p>
                    <p className="text-xl font-black text-cyan-500">{costMissing > 0 ? 'N/D' : formatConvertedAmount(p.profit, 'NIO')}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-violet-500/5 border border-violet-500/10 text-center">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase">Precio promedio</p>
                    <p className="text-xl font-black text-violet-500">{formatConvertedAmount(p.priceAvg, 'NIO')}</p>
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
});
SalesReportTab.displayName = 'SalesReportTab';
