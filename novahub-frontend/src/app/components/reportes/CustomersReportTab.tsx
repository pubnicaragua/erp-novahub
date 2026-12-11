import { Table } from "@/app/components/ui/table";
import { useMemo, useState, forwardRef, useImperativeHandle } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell, AreaChart, Area } from 'recharts';
import { customersService, invoicesService, paymentsService, salesOrdersService } from '../../services/ventas.service';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import ExcelJS from 'exceljs';
import { toast } from '@/app/services/toast';
import { useCurrency } from '../../contexts/CurrencyContext';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { Users, TrendingUp, DollarSign, Package, ArrowUpRight, Activity, Wallet, ShoppingCart } from 'lucide-react';
import type { ReportExportRef, ReportProps } from './types';
import { useTenantQuery, fetchAllReportPages } from '../../hooks/useTenantQuery';
import { addExcelCanvasImage, appendDashboardExcelTable, downloadExcelWorkbook, finalizeExcelKpiRows, fitExcelImageDimensions, getBase64Image, prepareExcelCanvasClone, prepareExcelKpiColumns, sanitizeHtml2CanvasOklch, shouldIgnoreExcelCanvasElement } from '../../utils/reportExportUtils';
import { drawReportBrandMeta, drawReportKpiCards, drawReportTable, generateConfiguredReportSectionsPDF, getPdfDesignSettings, getPdfTemplateLogo, pdfDesignPaper, type ConfiguredReportSectionInput } from '../../utils/pdfGenerator';
import { buildReportDownloadFileName } from '../../utils/exportFileNames';
import { showPdfInBrowserPreview } from '../../utils/pdfBrowserPreview';
import { captureReportPdfCharts, type ReportPdfContentMode } from '../../utils/reportPdfTypes';
import { formatCurrencyNumber, getCurrencySymbol, normalizeCurrency, summarizeAmountsByCurrency, type SupportedCurrency } from '../../utils/currency';
import { buildReportDateFilters } from '../../utils/report-date-filters';
import { ACQUISITION_GROUPS, acquisitionPeriodLabel, buildCustomerAcquisitionSeries, buildCustomerAcquisitionSection, buildCustomerComposition, type AcquisitionGrouping } from '../../utils/customer-acquisition-report';

const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function getRangeDates(range: string) {
  const now = new Date();
  const start = new Date(now);
  const prevStart = new Date(now);
  const prevEnd = new Date(now);

  switch (range) {
    case 'hoy': 
      start.setHours(0, 0, 0, 0); 
      prevStart.setDate(now.getDate() - 1); prevStart.setHours(0, 0, 0, 0);
      prevEnd.setDate(now.getDate() - 1); prevEnd.setHours(23, 59, 59, 999);
      break;
    case 'ultima-semana': 
      start.setDate(now.getDate() - 7); 
      prevStart.setDate(now.getDate() - 14);
      prevEnd.setDate(now.getDate() - 7);
      break;
    case 'ultimo-mes': 
      start.setMonth(now.getMonth() - 1); 
      prevStart.setMonth(now.getMonth() - 2);
      prevEnd.setMonth(now.getMonth() - 1);
      break;
    case 'ultimo-trimestre': 
      start.setMonth(now.getMonth() - 3); 
      prevStart.setMonth(now.getMonth() - 6);
      prevEnd.setMonth(now.getMonth() - 3);
      break;
    case 'ultimo-año': 
      start.setFullYear(now.getFullYear() - 1); 
      prevStart.setFullYear(now.getFullYear() - 2);
      prevEnd.setFullYear(now.getFullYear() - 1);
      break;
    default: return { start: new Date(0), prevStart: new Date(0), prevEnd: new Date(0) };
  }
  start.setHours(0, 0, 0, 0);
  prevStart.setHours(0, 0, 0, 0);
  prevEnd.setHours(23, 59, 59, 999);
  return { start, prevStart, prevEnd };
}

export const CustomersReportTab = forwardRef<ReportExportRef, ReportProps>(({ dateRange }, ref) => {
  const { displayCurrency, displayMode, baseCurrency, valuationMode, valuationModeLabel, formatConvertedAmount: formatAmountBySource, convertDisplayAmount, formatExplicitAmount, toBaseAmount, exchangeRate } = useCurrency();
  const { themeConfig } = useTheme();
  const { canPerform } = useAuth();
  const canViewSales = canPerform('REPORTS_CLIENTS', 'view');
  const [acquisitionFrom, setAcquisitionFrom] = useState('');
  const [acquisitionTo, setAcquisitionTo] = useState('');
  const [acquisitionGrouping, setAcquisitionGrouping] = useState<AcquisitionGrouping>('year');
  const acquisitionRangeInvalid = Boolean(acquisitionFrom && acquisitionTo && acquisitionFrom > acquisitionTo);
  const reportCurrency = displayMode === 'ORIGINAL' ? baseCurrency : displayCurrency;
  const currencySymbol = getCurrencySymbol(reportCurrency);
  const formatConvertedAmount = (amount: number, sourceCurrency?: string, sourceExchangeRate?: number) =>
    formatAmountBySource(amount, sourceCurrency === 'NIO' ? baseCurrency : sourceCurrency, sourceExchangeRate);
  
  const { data: reportData, isLoading: loading } = useTenantQuery(['reports', 'customers', dateRange], async (signal) => {
    const { start } = getRangeDates(dateRange);
    const filters = { pageSize: 5000, report: true, ...buildReportDateFilters(start, new Date()) };
    const customerFilters = { pageSize: 5000, report: true, light: true };
    const [invRes, payRes, ordRes, cusRes] = await Promise.all([
      fetchAllReportPages((pageFilters) => invoicesService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => paymentsService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => salesOrdersService.getAll(pageFilters, signal), filters, signal),
      fetchAllReportPages((pageFilters) => customersService.getAll(pageFilters, signal), customerFilters, signal),
    ]);
    return { invoices: invRes, payments: payRes, orders: ordRes, customers: cusRes };
  }, { enabled: canViewSales, onError: (e) => toast.error(e.message || 'Error cargando clientes') });
  const invoices = reportData?.invoices || [];
  const payments = reportData?.payments || [];
  const orders = reportData?.orders || [];
  const customers = reportData?.customers || [];

  const fmtShort = (v: number) => {
    const num = Number(v);
    if (!Number.isFinite(num)) return `${currencySymbol} ${formatCurrencyNumber(0)}`;
    const converted = toBaseAmount(v, baseCurrency);
    return `${currencySymbol} ${formatCurrencyNumber(converted)}`;
  };

  const { start: currentStart } = useMemo(() => getRangeDates(dateRange), [dateRange]);

  const fInv = useMemo(() => invoices.filter(i => {
    const d = toDate(i.date || i.createdAt);
    return d && d >= currentStart;
  }), [invoices, currentStart]);

  const fPay = useMemo(() => payments.filter(p => {
    const d = toDate(p.date || p.createdAt);
    return d && d >= currentStart;
  }), [payments, currentStart]);

  const fCus = useMemo(() => customers.filter(c => {
    const d = toDate(c.createdAt);
    return d && d >= currentStart;
  }), [customers, currentStart]);
  const customerComposition = useMemo(() => buildCustomerComposition(customers), [customers]);
  const activeCustomers = customerComposition[0].count;
  const inactiveCustomers = customerComposition[1].count;
  const acquisitionSeries = useMemo(() => buildCustomerAcquisitionSeries(customers, acquisitionGrouping, acquisitionFrom, acquisitionTo), [customers, acquisitionGrouping, acquisitionFrom, acquisitionTo]);
  const acquisitionScope = acquisitionPeriodLabel(acquisitionGrouping, acquisitionFrom, acquisitionTo);
  const acquisitionSection = buildCustomerAcquisitionSection(acquisitionSeries, acquisitionGrouping, acquisitionFrom, acquisitionTo);

  const sourceRate = (rate?: number) => valuationMode === 'CURRENT' ? exchangeRate : (rate || exchangeRate);
  const documentTotal = (i: any) => toBaseAmount(Number(i.total ?? i.baseTotal ?? 0), i.currency, sourceRate(i.exchangeRate));
  const paymentAmount = (p: any) => toBaseAmount(Number(p.amount ?? p.baseAmount ?? 0), p.currency, sourceRate(p.exchangeRate));
  const totalSold = useMemo(() => fInv.reduce((acc, i) => acc + documentTotal(i), 0), [fInv, exchangeRate, baseCurrency, valuationMode]);
  const totalPaid = useMemo(() => fPay.reduce((acc, p) => acc + paymentAmount(p), 0), [fPay, exchangeRate, baseCurrency, valuationMode]);
  
  const payRatio = totalSold > 0 ? (totalPaid / totalSold) * 100 : 0;
  
  // Average historical billed value per registered customer. This is not LTV:
  // the system does not store a customer lifetime/churn model in this report.
  const averageSalePerCustomer = useMemo(() => {
    if (customers.length === 0) return 0;
    const validInvoices = invoices.filter(i => !['CANCELLED', 'VOIDED', 'DRAFT'].includes(String(i.status || '').toUpperCase()));
    const totalValid = validInvoices.reduce((acc, i) => acc + documentTotal(i), 0);
    return totalValid / customers.length;
  }, [invoices, customers, exchangeRate]);
  const originalCurrencies = summarizeAmountsByCurrency([...fInv, ...fPay, ...invoices.filter((invoice) => !['CANCELLED', 'VOIDED', 'DRAFT'].includes(String(invoice.status || '').toUpperCase()))], () => 0, (row: any) => row.currency || baseCurrency).map((item) => item.currency);
  const originalSum = (rows: any[], amountOf: (row: any) => number, currency: SupportedCurrency) => rows.filter((row) => normalizeCurrency(row.currency || baseCurrency) === currency).reduce((sum, row) => sum + (Number.isFinite(amountOf(row)) ? amountOf(row) : 0), 0);
  const originalSold = (currency: SupportedCurrency) => originalSum(fInv, (row) => Number(row.total ?? row.baseTotal ?? 0), currency);
  const originalPaid = (currency: SupportedCurrency) => originalSum(fPay, (row) => Number(row.amount ?? row.baseAmount ?? 0), currency);
  const originalAverageSale = (currency: SupportedCurrency) => {
    const valid = invoices.filter((invoice) => !['CANCELLED', 'VOIDED', 'DRAFT'].includes(String(invoice.status || '').toUpperCase()));
    return customers.length > 0 ? originalSum(valid, (row) => Number(row.total ?? row.baseTotal ?? 0), currency) / customers.length : 0;
  };
  const renderCustomerMoneyKpi = (title: string, total: number, amountByCurrency: (currency: SupportedCurrency) => number, color: string, detail: (currency: SupportedCurrency) => string) => displayMode === 'ORIGINAL'
    ? originalCurrencies.map((currency) => <Card key={`${title}-${currency}`} className="relative overflow-hidden border-blue-500/20 bg-gradient-to-br from-blue-500/5 to-transparent transition-all hover:shadow-lg"><CardHeader className="pb-1"><CardTitle className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground"><DollarSign className="size-3.5 text-blue-500" /> {title} ({currency})</CardTitle></CardHeader><CardContent><p className={`text-xl font-black ${color}`}>{formatExplicitAmount(amountByCurrency(currency), currency)}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{detail(currency)}</p></CardContent></Card>)
    : <Card className="relative overflow-hidden border-blue-500/20 bg-gradient-to-br from-blue-500/5 to-transparent transition-all hover:shadow-lg"><CardHeader className="pb-1"><CardTitle className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground"><DollarSign className="size-3.5 text-blue-500" /> {title} ({displayCurrency})</CardTitle></CardHeader><CardContent><p className={`text-xl font-black ${color}`}>{formatConvertedAmount(total, 'NIO')}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{valuationModeLabel}</p></CardContent></Card>;

  // ── 2 Tops ──
  const topCustomers = useMemo(() => {
    const map: Record<string, number> = {};
    fInv.forEach(inv => {
      const name = inv.customer?.name || inv.customerName || 'Consumidor Final';
      const val = documentTotal(inv);
      map[name] = (map[name] || 0) + val;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value).slice(0, 5);
  }, [fInv, exchangeRate]);

  const topProducts = useMemo(() => {
    const map: Record<string, { qty: number, total: number }> = {};
    fInv.forEach(inv => {
      if (Array.isArray(inv.items)) {
        inv.items.forEach((item: any) => {
          const name = item.product?.name || item.description || 'Producto';
          const val = toBaseAmount(Number(item.total || 0), inv.currency, sourceRate(inv.exchangeRate));
          if (!map[name]) map[name] = { qty: 0, total: 0 };
          map[name].qty += Number(item.quantity || 1);
          map[name].total += val;
        });
      }
    });
    return Object.entries(map).map(([name, v]) => ({ name, value: v.total, qty: v.qty })).sort((a,b) => b.value - a.value).slice(0, 5);
  }, [fInv, exchangeRate]);

  const topByBalance = useMemo(() => {
    return Object.entries(invoices.filter(i => !['PAID', 'CANCELLED', 'VOIDED'].includes(String(i.status || '').toUpperCase())).reduce((acc: Record<string, number>, inv: any) => {
      const n = inv.customer?.name || inv.customerName || 'Cliente';
      const balance = inv.balance ?? inv.balanceDue ?? (Number(inv.total || 0) - Number(inv.amountPaid || 0));
      acc[n] = (acc[n] || 0) + toBaseAmount(Number(balance || 0), inv.currency, sourceRate(inv.exchangeRate));
      return acc;
    }, {})).map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value).slice(0, 5);
  }, [invoices, exchangeRate, baseCurrency]);

  // ── Charts ──
  const monthlyData = useMemo(() => {
    const currentMonth = new Date().getMonth();
    const data = [];

    for (let i = 5; i >= 0; i--) {
      const monthIdx = (currentMonth - i + 12) % 12;
      const mSales = fInv.filter(inv => {
        const d = new Date(inv.date || inv.createdAt);
        return d.getMonth() === monthIdx;
      }).reduce((acc: number, i: any) => acc + documentTotal(i), 0);
      
      data.push({
        mes: MONTH_NAMES[monthIdx],
        ventas: Math.round(mSales),
      });
    }
    return data;
  }, [fInv, exchangeRate]);

  useImperativeHandle(ref, () => ({
    exportPDF: async (format, contentMode: ReportPdfContentMode = 'tables') => {
      if (acquisitionRangeInvalid) { toast.error('Corrige el rango de altas de clientes: Desde debe ser anterior o igual a Hasta.'); return; }
      try {
        toast.info("Generando PDF (Clientes), por favor espere...");
        const pdfSettings = await getPdfDesignSettings('reportes.customers');
        const doc = new jsPDF(pdfDesignPaper(pdfSettings, 'reportes.customers', format));
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const companyName = pdfSettings.showCompanyName === false ? '' : String(pdfSettings.companyName || themeConfig.tenantName || 'Mi Empresa');
        const logoUrl = getPdfTemplateLogo(pdfSettings, themeConfig.logo, 'reportes.customers');
        const primaryColor = pdfSettings.primaryColor || '#01422c';
        const primaryHex = primaryColor.startsWith('#') ? primaryColor : '#01422c';
        const rgbPrimary = primaryHex.startsWith('#') ? [parseInt(primaryHex.slice(1,3), 16), parseInt(primaryHex.slice(3,5), 16), parseInt(primaryHex.slice(5,7), 16)] : [1, 66, 44];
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
        doc.text(`Reporte de Clientes`, pageWidth / 2, currentY, { align: 'center' }); currentY += 6;
        
        const now = new Date();
        doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(120, 120, 120);
        const currencyLabel = displayMode === 'ORIGINAL' ? `Original por operación · totales en ${getCurrencySymbol(baseCurrency)}` : currencySymbol;
        doc.text(`Generado: ${now.toLocaleDateString('es-NI')} ${now.toLocaleTimeString('es-NI')}  |  Moneda: ${currencyLabel}`, pageWidth / 2, currentY, { align: 'center' });
        currentY += 5;
        currentY = drawReportBrandMeta({ doc, settings: pdfSettings, pageWidth, contentWidth, currentY });

        doc.setDrawColor(rgbPrimary[0], rgbPrimary[1], rgbPrimary[2]); doc.setLineWidth(0.8);
        doc.line(marginX, currentY, pageWidth - marginX, currentY); currentY += 10;

        const kpis = [
          { label: 'CARTERA', value: formatConvertedAmount(totalSold, 'NIO'), detail: `${customers.length} clientes`, color: [59, 130, 246] },
          { label: 'ADQUISICIÓN', value: `${fCus.length}`, detail: 'Nuevos clientes', color: [16, 185, 129] },
          { label: 'RATIO PAGO', value: `${payRatio.toFixed(1)}%`, detail: 'Eficiencia', color: [168, 85, 247] },
          { label: 'VENTA PROMEDIO / CLIENTE', value: formatConvertedAmount(averageSalePerCustomer, baseCurrency), detail: 'Facturación histórica', color: [245, 158, 11] },
        ];

        const boxH = 22;
        checkPage(boxH + 5);
        if (contentMode !== 'tables') currentY = drawReportKpiCards({ doc, kpis, marginX, contentWidth, currentY, columns: 4, boxHeight: boxH, labelFontSize: 7.5, valueFontSize: 11, detailFontSize: 6.5, primaryColor: pdfSettings.primaryColor, secondaryColor: pdfSettings.secondaryColor });

        const renderSection = (title: string, headers: string[], rows: (string | number)[][], _colorRGB: number[], id?: string) => {
          reportSections.push({ id, title, headers, rows, color: rgbPrimary });
          if (contentMode !== 'charts') currentY = drawReportTable({ doc, title, headers, rows, color: rgbPrimary, marginX, contentWidth, currentY });
        };
        const money = (value: unknown) => formatConvertedAmount(Number(value || 0), 'NIO');
        const percent = (value: unknown) => `${Number(value || 0).toFixed(1)}%`;

        renderSection('Dinámica de Crecimiento', ['Mes', 'Ventas'], monthlyData.map(point => [point.mes, money(point.ventas)]), [59, 130, 246]);
        renderSection('Salud de Operaciones', ['Indicador', 'Cantidad', 'Detalle'], [
          ['Órdenes activas', orders.filter(o => o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length, 'Órdenes no entregadas ni canceladas'],
          ['Facturas pagadas', invoices.filter(i => i.status === 'PAID').length, 'Facturas con estado pagado'],
          ['Cartera en mora', invoices.filter(i => i.status === 'OVERDUE').length, 'Facturas vencidas'],
          ['Clientes registrados', customers.length, 'Base total de clientes'],
          ['Clientes nuevos', fCus.length, 'Altas del período'],
        ], [16, 185, 129]);
        renderSection('Composición del Mercado', ['Segmento', 'Clientes', 'Participación'], [
          ['Activos', activeCustomers, percent(customers.length > 0 ? (activeCustomers / customers.length) * 100 : 0)],
          ['Inactivos', inactiveCustomers, percent(customers.length > 0 ? (inactiveCustomers / customers.length) * 100 : 0)],
        ], [59, 130, 246]);
        renderSection('Clientes con Mayor Saldo', ['Cliente', 'Saldo pendiente'], topByBalance.map(customer => [customer.name, money(customer.value)]), [245, 158, 11]);
        renderSection('Líderes de Facturación', ['Cliente', 'Ventas netas', 'Participación'], topCustomers.map(customer => [customer.name, money(customer.value), percent(totalSold > 0 ? (customer.value / totalSold) * 100 : 0)]), [59, 130, 246]);
        renderSection('Productos Estrella', ['Producto', 'Valor vendido', 'Unidades'], topProducts.map(product => [product.name, money(product.value), product.qty]), [245, 158, 11]);
        // Append at index 6: existing/custom template preferences for 0–5 retain their meaning.
        renderSection(acquisitionSection.title, acquisitionSection.headers, acquisitionSection.rows, rgbPrimary, acquisitionSection.id);

        const chartSnapshots = contentMode === 'tables' ? [] : await captureReportPdfCharts([
          { id: 'customers-chart-trend', title: 'Tendencia de clientes', type: 'area' },
          { id: 'customers-chart-pie', title: 'Composición de clientes', type: 'donut' },
          { id: 'customers-chart-acquisition', title: 'Adquisición de clientes', type: 'area', elementIncludesTitle: false },
          { id: 'customers-health-card', title: 'Estado de la cartera de clientes', type: 'bar' },
          { id: 'customers-products-card', title: 'Productos preferidos por clientes', type: 'bar' },
        ]);
        const configured = await generateConfiguredReportSectionsPDF({
          format,
          contentMode,
          targetKey: 'reportes.customers', title: 'Reporte de Clientes', tenantName: companyName, tenantLogo: logoUrl,
          sections: reportSections,
          kpis: kpis.map(({ label, value, detail }) => ({ label, value, detail })),
          charts: chartSnapshots,
          fileName: buildReportDownloadFileName(['reporte_clientes'], 'pdf', dateRange), periodLabel: dateRange,
        });
        if (configured) { toast.success("PDF generado exitosamente"); return; }

        const pageCount = (doc as any).internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
          doc.setPage(i); doc.setFontSize(7); doc.setTextColor(150);
          doc.text(`${companyName} - Reporte de Clientes - Página ${i} de ${pageCount}`, pageWidth / 2, pageHeight - 8, { align: 'center' });
        }

        showPdfInBrowserPreview(doc.output('blob'), buildReportDownloadFileName(['reporte_clientes'], 'pdf', dateRange));
        toast.success("PDF generado exitosamente");
      } catch (e: any) { console.error(e); toast.apiFailure(e, 'No se pudo generar el PDF del reporte de clientes.'); }
    },
    exportExcel: async () => {
      if (acquisitionRangeInvalid) { toast.error('Corrige el rango de altas de clientes: Desde debe ser anterior o igual a Hasta.'); return; }
      try {
        toast.info("Generando Excel (Clientes)...");
        const pdfSettings = await getPdfDesignSettings('reportes.customers', 1200);
        const wb = new ExcelJS.Workbook();
        const companyName = themeConfig.tenantName || 'Mi Empresa';
        const logoUrl = getPdfTemplateLogo(pdfSettings, themeConfig.logo, 'reportes.customers');
        const primaryHex = (themeConfig.colors.primary || '#10b981').replace('#', '');
        const currencyLabel = displayMode === 'ORIGINAL' ? `${getCurrencySymbol(baseCurrency)} · totales agregados en moneda base` : currencySymbol;

        const ws = wb.addWorksheet('Reporte de Clientes');
        ws.getColumn(1).width = 8; ws.getColumn(2).width = 35; ws.getColumn(3).width = 25; ws.getColumn(4).width = 15;

        let currentRow = 1;

        if (logoUrl) {
          const base64Logo = await getBase64Image(logoUrl);
          if (base64Logo) {
            const logoId = wb.addImage({ base64: base64Logo, extension: 'png' });
            ws.addImage(logoId, { tl: { col: 1.5, row: 0 }, ext: { width: 56, height: 40 } });
            currentRow = 3;
          }
        }

        ws.mergeCells(`A${currentRow}:D${currentRow}`);
        const cellName = ws.getCell(`A${currentRow}`); cellName.value = companyName;
        cellName.font = { size: 18, bold: true, color: { argb: `FF${primaryHex}` } }; cellName.alignment = { horizontal: 'center' }; currentRow++;

        ws.mergeCells(`A${currentRow}:D${currentRow}`);
        const cellTitle = ws.getCell(`A${currentRow}`); cellTitle.value = 'Reporte de Clientes';
        cellTitle.font = { size: 13, bold: true }; cellTitle.alignment = { horizontal: 'center' }; currentRow++;

        ws.mergeCells(`A${currentRow}:D${currentRow}`);
        const cellCurrency = ws.getCell(`A${currentRow}`);
        cellCurrency.value = `Moneda: ${currencyLabel}  |  ${new Date().toLocaleDateString('es-NI')}`;
        cellCurrency.font = { size: 10, italic: true, color: { argb: 'FF888888' } }; cellCurrency.alignment = { horizontal: 'center' }; currentRow += 2;

        const kpis = [
          { label: 'CARTERA', value: formatConvertedAmount(totalSold, 'NIO'), detail: `${customers.length} clientes`, bgColor: 'FF3B82F6' },
          { label: 'ADQUISICIÓN', value: `${fCus.length}`, detail: 'Nuevos', bgColor: 'FF10B981' },
          { label: 'RATIO PAGO', value: `${payRatio.toFixed(1)}%`, detail: 'Eficiencia', bgColor: 'FFA855F7' },
          { label: 'VENTA PROMEDIO / CLIENTE', value: formatConvertedAmount(averageSalePerCustomer, baseCurrency), detail: 'Facturación histórica', bgColor: 'FFF59E0B' },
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

        const exportImageIds = ['customers-chart-trend', 'customers-health-card', 'customers-chart-pie', 'customers-products-card', 'customers-chart-acquisition']
          .filter((elementId) => Boolean(document.getElementById(elementId)));
        const capturedImages = await Promise.all(exportImageIds.map(captureCanvas));
        capturedImages.forEach((image) => {
          if (image) currentRow = addExcelCanvasImage(wb, ws, image, currentRow);
        });

        while (ws.rowCount < currentRow) ws.addRow([]); ws.addRow([]);

        const renderTopTable = (title: string, data: any[], includeQty: boolean) => {
          const headers = ['#', 'Nombre', 'Monto', ...(includeQty ? ['Cantidad'] : [])];
          appendDashboardExcelTable(ws, title, headers, data.map((item, idx) => [
            idx + 1,
            item.name || 'Sin nombre',
            convertDisplayAmount(Number(item.value || 0), baseCurrency),
            ...(includeQty ? [Number(item.qty || 0)] : []),
          ]));
        };

        renderTopTable('Líderes de Facturación', topCustomers, false);
        renderTopTable('Productos Estrella', topProducts, true);
        appendDashboardExcelTable(ws, acquisitionSection.title, acquisitionSection.headers, acquisitionSection.rows);

        await downloadExcelWorkbook(wb, buildReportDownloadFileName(['reporte_clientes'], 'xlsx', dateRange));
        toast.success("Excel generado exitosamente");
      } catch (e: any) { console.error(e); toast.apiFailure(e, 'No se pudo generar el Excel del reporte de clientes.'); }
    }
  }));

  if (loading) {
    return (
      <div className="h-96 flex flex-col items-center justify-center gap-4 text-muted-foreground">
        <Activity className="size-12 animate-pulse text-primary opacity-50" />
        <p className="font-black uppercase tracking-widest text-[10px]">Analizando Relaciones Comerciales...</p>
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-8 animate-in fade-in duration-700">
      {/* ═══ KPI Cards (Dashboard Style) ═══ */}
      <div id="customers-report-kpis" className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {renderCustomerMoneyKpi('Cartera de Venta', totalSold, originalSold, 'text-blue-500', (currency) => `${originalCurrencies.includes(currency) ? originalSold(currency) : 0} en ventas del período`)}

        {/* Nuevos Clientes */}
        <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-500/5 to-transparent relative overflow-hidden group hover:shadow-lg transition-all">
          <div className="absolute top-2 right-2 opacity-10 group-hover:opacity-20 transition-opacity"><ArrowUpRight className="size-10" /></div>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-1.5">
              <Activity className="size-3.5 text-emerald-500" /> Nuevos clientes del período
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-black text-emerald-500">{fCus.length}</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">Nuevos prospectos convertidos</p>
          </CardContent>
        </Card>

        {renderCustomerMoneyKpi('Cobros recibidos', totalPaid, originalPaid, 'text-purple-500', (currency) => `${originalPaid(currency) ? 'Cobros' : 'Sin cobros'} del período`)}

        {renderCustomerMoneyKpi('Venta promedio por cliente', averageSalePerCustomer, originalAverageSale, 'text-amber-500', () => 'Facturación histórica por cliente')}
      </div>

      <Card className="min-w-0 border-border/50">
        <CardHeader className="space-y-3">
          <CardTitle className="flex items-center gap-2 text-sm font-black uppercase tracking-wider">
            <Users className="size-4 text-primary" /> Altas de clientes
          </CardTitle>
          <p className="text-xs text-muted-foreground">Todos los estados, por fecha de ingreso en America/Managua. Rango independiente del período global; sin fechas incluye todo el historial.</p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="customers-acquisition-from">Desde</Label>
              <Input id="customers-acquisition-from" type="date" className="min-w-0 max-w-full" value={acquisitionFrom} max={acquisitionTo || undefined} onChange={event => setAcquisitionFrom(event.target.value)} aria-invalid={acquisitionRangeInvalid} aria-describedby={acquisitionRangeInvalid ? 'customers-acquisition-error' : undefined} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="customers-acquisition-to">Hasta</Label>
              <Input id="customers-acquisition-to" type="date" className="min-w-0 max-w-full" value={acquisitionTo} min={acquisitionFrom || undefined} onChange={event => setAcquisitionTo(event.target.value)} aria-invalid={acquisitionRangeInvalid} aria-describedby={acquisitionRangeInvalid ? 'customers-acquisition-error' : undefined} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="customers-acquisition-grouping">Agrupar por</Label>
              <Select value={acquisitionGrouping} onValueChange={value => setAcquisitionGrouping(value as AcquisitionGrouping)}>
                <SelectTrigger id="customers-acquisition-grouping" className="w-full max-w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{ACQUISITION_GROUPS.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {acquisitionRangeInvalid && <p id="customers-acquisition-error" role="alert" className="text-sm text-destructive">Desde debe ser anterior o igual a Hasta.</p>}
        </CardHeader>
        <CardContent id="customers-chart-acquisition" className="min-w-0 space-y-3">
          <p className="break-words text-xs text-muted-foreground">{acquisitionScope}</p>
          <p className="text-sm font-bold">{acquisitionSeries.reduce((total, point) => total + point.count, 0).toLocaleString('es-NI')} clientes nuevos</p>
          {acquisitionSeries.length > 0 ? <>
            <div className="h-[280px] min-w-0 w-full" aria-label="Gráfico de altas de clientes por período">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={acquisitionSeries}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--foreground)', fontSize: 12 }} />
                  <Area type="linear" dataKey="count" name="Clientes nuevos" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.15} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="max-h-60 overflow-auto rounded-lg border border-border">
              <Table bare responsiveCards={false} copyableCells={false} className="w-full text-sm"><caption className="sr-only">Altas de clientes por período</caption><thead className="bg-muted"><tr><th scope="col" className="p-2 text-left">Período</th><th scope="col" className="p-2 text-right">Clientes nuevos</th></tr></thead><tbody>{acquisitionSeries.map(point => <tr key={point.period} className="border-t border-border"><th scope="row" className="p-2 text-left font-normal">{point.period}</th><td className="p-2 text-right tabular-nums">{point.count.toLocaleString('es-NI')}</td></tr>)}</tbody></Table>
            </div>
          </> : <p className="py-8 text-center text-sm text-muted-foreground">{acquisitionRangeInvalid ? 'Corrige las fechas para consultar las altas.' : 'Sin altas de clientes para mostrar.'}</p>}
        </CardContent>
      </Card>

      {/* ═══ Charts Row ═══ */}
      <div className="grid grid-cols-1 gap-6">
        <Card id="customers-chart-trend" className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" /> Dinámica de Crecimiento
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[320px] w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyData}>
                  <defs>
                    <linearGradient id="cusGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.06)" opacity={0.3} />
                  <XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 11, fontWeight: 600 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#9ca3af', fontSize: 11 }} tickFormatter={(v) => fmtShort(v)} />
                  <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '12px', fontSize: '12px' }} />
                  <Area type="monotone" dataKey="ventas" name="Ventas" stroke="#3b82f6" strokeWidth={2.5} fill="url(#cusGrad)" dot={{ r: 4, fill: '#3b82f6', strokeWidth: 2, stroke: '#fff' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card id="customers-health-card" className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <ShoppingCart className="size-4 text-primary" /> Salud de Operaciones
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6 pt-4">
             <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/10 text-center">
                   <p className="text-[10px] font-bold text-muted-foreground uppercase">Órdenes Activas</p>
                   <p className="text-2xl font-black text-amber-500">{orders.filter(o => o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length}</p>
                </div>
                <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/10 text-center">
                   <p className="text-[10px] font-bold text-muted-foreground uppercase">Facturas Pagadas</p>
                   <p className="text-2xl font-black text-emerald-500">{invoices.filter(i => i.status === 'PAID').length}</p>
                </div>
             </div>
             <div className="p-4 rounded-xl bg-orange-500/5 border border-orange-500/10 flex items-center gap-4 transition-all hover:bg-orange-500/10">
                <div className="p-3 rounded-lg bg-orange-500/10">
                   <Wallet className="size-5 text-orange-500" />
                </div>
                <div>
                   <p className="text-xs font-bold text-orange-500 uppercase">Cartera en Mora</p>
                   <p className="text-[10px] text-muted-foreground">{invoices.filter(i => i.status === 'OVERDUE').length} facturas vencidas</p>
                </div>
             </div>
          </CardContent>
        </Card>
      </div>

      {/* ═══ Distribution Charts ═══ */}
      <div className="grid grid-cols-1 gap-6">
        <Card id="customers-chart-pie" className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <Activity className="size-4 text-primary" /> Composición del Mercado
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie
                      data={[
                      { name: 'Activos', value: activeCustomers },
                      { name: 'Inactivos', value: inactiveCustomers }
                    ]}
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={0}
                    dataKey="value"
                  >
                    <Cell fill="#3b82f6" />
                    <Cell fill="#10b981" />
                    <Cell fill="#94a3b8" />
                  </Pie>
                  <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '12px', fontSize: '12px' }} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {customerComposition.map(slice => <div key={slice.name} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"><dt>{slice.name}</dt><dd className="font-bold tabular-nums">{slice.count.toLocaleString('es-NI')} · {slice.share.toFixed(1)}%</dd></div>)}
            </dl>
          </CardContent>
        </Card>

        <Card id="customers-products-card" className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
              <Package className="size-4 text-primary" /> Clientes con mayor saldo
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {topByBalance.map((p: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-orange-500/5 border border-orange-500/10 hover:bg-orange-500/10 transition-colors gap-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="size-7 rounded-lg bg-orange-500/20 flex items-center justify-center text-[10px] font-black text-orange-600 shrink-0">
                    #{idx + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate">{p.name}</p>
                    <p className="text-[10px] text-muted-foreground truncate">Saldo pendiente</p>
                  </div>
                </div>
                <span className="text-sm font-black text-orange-500 shrink-0">{formatConvertedAmount(Number(p.value), 'NIO')}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* ═══ Top Customers ═══ */}
      <Card className="border-blue-500/20 min-w-0">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
            <Users className="size-4 text-blue-500" /> Líderes de Facturación
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {topCustomers.map((c: any, idx: number) => (
            <div key={idx} className="flex items-center justify-between p-4 rounded-xl bg-blue-500/5 border border-blue-500/10 hover:bg-blue-500/10 transition-colors group gap-4">
              <div className="flex items-center gap-4 min-w-0 flex-1">
                <div className="size-10 rounded-xl bg-blue-500/20 flex items-center justify-center text-xs font-black text-blue-600 shrink-0 transition-transform group-hover:scale-110">
                  #{idx + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black truncate">{c.name}</p>
                  <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-tight truncate">Cliente de Alto Valor</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-black text-blue-500">{formatConvertedAmount(Number(c.value), 'NIO')}</p>
                <div className="h-1 w-20 bg-blue-500/10 rounded-full mt-1.5 overflow-hidden ml-auto">
                   <div 
                     className="h-full bg-blue-500/50 rounded-full" 
                     style={{ width: `${Math.min((c.value / Math.max(totalSold,1)) * 500, 100)}%` }} 
                   />
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
});
CustomersReportTab.displayName = 'CustomersReportTab';
