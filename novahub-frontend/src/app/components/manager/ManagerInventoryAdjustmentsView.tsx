import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, ClipboardCheck, Clock3, Eye, Loader2, Package, Search, Scale, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { fetchAllReportPages, useTenantQuery } from '../../hooks/useTenantQuery';
import { enterpriseGroupsService, type ManagerInventoryAdjustmentsResponse } from '../../services/enterprise-groups.service';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import type { ManagerInventoryView } from './manager-inventory.types';
import { useDetailOpeningFeedback } from '../../hooks/useDetailOpeningFeedback';
import { managerStatusLabel } from '../../utils/managerLabels';
import { ExportMenu } from '../ui/ExportMenu';
import { exportManagerReportExcel, exportManagerReportPdf } from '../../utils/managerReportExport';
import { buildManagerReportFilterSummary, buildManagerReportScopeSummary } from '../../utils/managerReportModel';
import { formatCurrencyAmount } from '../../utils/currency';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';

type BranchOption = { id: string; name: string; businessUnitId?: string | null };
type WarehouseOption = { id: string; name: string; scopeType: string; clientTenantId: string | null; businessUnitId?: string | null; authorizedBranchIds?: string[] };

const statusLabels: Record<string, string> = {
  DRAFT: 'Borrador',
  SENT: 'Enviado',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  CANCELLED: 'Cancelado',
};

const reasonLabels: Record<string, string> = {
  DISCREPANCY: 'Diferencia de inventario',
  DAMAGE: 'Daño',
  EXPIRATION: 'Vencimiento',
  THEFT: 'Pérdida / robo',
  OTHER: 'Otro',
  SURPLUS: 'Sobrante',
  LOSS: 'Pérdida',
  SHRINKAGE: 'Merma',
  SHORTAGE: 'Faltante',
  DETERIORATION: 'Deterioro',
  MIXED: 'Ajuste mixto',
};

const numberFormat = new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 });
const formatNumber = (value: unknown) => numberFormat.format(Number(value || 0));
const formatCurrency = (value: unknown, currency = 'NIO') => formatCurrencyAmount(value, currency);
const formatDate = (value: unknown) => value ? new Intl.DateTimeFormat('es-NI', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(String(value))) : '—';
const statusLabel = (value: unknown) => statusLabels[String(value || '').toUpperCase()] || managerStatusLabel(value);
const reasonLabel = (value: unknown) => reasonLabels[String(value || '').toUpperCase()] || String(value || 'Sin motivo');

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'APPROVED') return 'default';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'destructive';
  if (status === 'SENT') return 'secondary';
  return 'outline';
}

export function ManagerInventorySubnav({ value, onChange }: { value: ManagerInventoryView; onChange: (value: ManagerInventoryView) => void }) {
  return (
    <div className="flex min-w-0 gap-2 overflow-x-auto rounded-2xl border border-border/60 bg-card p-2 shadow-sm" role="tablist" aria-label="Vistas del inventario Manager">
      <button type="button" role="tab" aria-selected={value === 'overview'} onClick={() => onChange('overview')} className={`flex-none shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === 'overview' ? 'bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-lg' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}>
        Resumen de inventario
      </button>
      <button type="button" role="tab" aria-selected={value === 'adjustments'} onClick={() => onChange('adjustments')} className={`flex-none shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === 'adjustments' ? 'bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-lg' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}>
        Ajustes
      </button>
    </div>
  );
}

export function ManagerInventoryAdjustmentsView({ groupId, businessUnitId, branchId, branches, warehouses, canViewInventoryCost, canApproveAdjustments = false, canExport = true, onDetail, embedded = false, refreshKey = 0 }: {
  groupId: string;
  businessUnitId?: string;
  branchId?: string;
  branches: BranchOption[];
  warehouses: WarehouseOption[];
  canViewInventoryCost: boolean;
  canApproveAdjustments?: boolean;
  canExport?: boolean;
  onDetail?: (row: ManagerInventoryAdjustmentsResponse['data'][number]) => void;
  embedded?: boolean;
  refreshKey?: number;
}) {
  const { openingId, startOpening } = useDetailOpeningFeedback();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pendingApproval, setPendingApproval] = useState<ManagerInventoryAdjustmentsResponse['data'][number] | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const queryClient = useQueryClient();

  const visibleWarehouses = useMemo(() => warehouses.filter((warehouse) => {
    if (businessUnitId && warehouse.businessUnitId && warehouse.businessUnitId !== businessUnitId) return false;
    if (!branchId) return true;
    return warehouse.clientTenantId === branchId || warehouse.authorizedBranchIds?.includes(branchId) || (warehouse.scopeType === 'BUSINESS_UNIT' && warehouse.businessUnitId === businessUnitId);
  }), [branchId, businessUnitId, warehouses]);

  const query = useTenantQuery(
    ['manager-inventory-adjustments', refreshKey, groupId, businessUnitId || 'all', branchId || 'all', warehouseId || 'all', status || 'all', reason || 'all', search, dateFrom, dateTo, page],
    (signal) => enterpriseGroupsService.getAdjustments(groupId, { businessUnitId, branchId, warehouseId, status, reason, search, dateFrom, dateTo, page, pageSize: 25 }, signal),
    { enabled: Boolean(groupId) },
  );
  const response = query.data;
  const rows = response?.data || [];
  const metrics = response?.metrics;
  const meta = response?.meta;
  const openDetail = (row: ManagerInventoryAdjustmentsResponse['data'][number]) => startOpening(row.id, () => onDetail?.(row));

  const resetPage = () => setPage(1);
  const updateFilter = (setter: (value: string) => void, value: string) => { setter(value); resetPage(); };

  const exportReport = async (format: 'xlsx' | PdfDownloadFormat = 'xlsx') => {
    if (!canExport) return;
    setExporting(true);
    try {
      const filters = { businessUnitId, branchId, warehouseId, status, reason, search, dateFrom, dateTo, page: 1, pageSize: 5000, report: true, export: true };
      const report = await enterpriseGroupsService.getAdjustments(groupId, filters);
      const rows = await fetchAllReportPages((pageFilters) => enterpriseGroupsService.getAdjustments(groupId, { ...filters, ...pageFilters }), filters, undefined, report);
      const exportRows = rows.map((row) => ({
        Sucursal: row.branchName || '—',
        Ajuste: row.number,
        Fecha: formatDate(row.date),
        Rubro: row.businessUnitName || '—',
        Almacén: row.warehouseName || '—',
        Motivo: reasonLabel(row.reason),
        Productos: row.itemCount,
        'Unidades aumentadas': row.increasedUnits,
        'Unidades disminuidas': row.decreasedUnits,
        ...(canViewInventoryCost ? { 'Impacto monetario': row.impactAmount } : {}),
        Estado: statusLabel(row.status),
      }));
      const scopeGroupName = branches.length === 1 ? branches[0].name : 'Grupo empresarial';
      const options = {
        groupId,
        targetKey: 'manager.inventory.adjustments.pdf',
        title: 'Ajustes de inventario',
        fileBase: 'reporte_ajustes_inventario',
        tenantName: scopeGroupName,
        scopeSummary: buildManagerReportScopeSummary({ groupName: scopeGroupName, branches, businessUnitId, branchId }),
        filterSummary: buildManagerReportFilterSummary(filters),
        dateFrom,
        dateTo,
        metrics: report.metrics,
        rows: exportRows,
      };
      if (format === 'xlsx') await exportManagerReportExcel(options);
      else await exportManagerReportPdf({ ...options, pdfFormat: format === 'pdf' ? 'letter' : format });
    } finally {
      setExporting(false);
    }
  };
  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['manager-inventory-adjustments'] }); };

  const approveAuditAdjustment = async () => {
    if (!pendingApproval || !canApproveAdjustments) return;
    const target = pendingApproval;
    setApprovingId(target.id);
    try {
      await enterpriseGroupsService.approveInventoryAdjustment(groupId, target.id);
      toast.success(`Ajuste ${target.number} aprobado y aplicado al stock`);
      setPendingApproval(null);
      refresh();
      await query.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo aprobar el ajuste');
      throw error;
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      {!embedded && <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h3 className="truncate text-2xl font-black uppercase italic tracking-tight sm:text-3xl">Ajustes</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportMenu disabled={exporting || query.isLoading} onPdf={(paperFormat) => void exportReport(paperFormat)} onExcel={() => void exportReport('xlsx')} pdfDescription="PDF del consolidado de ajustes" excelDescription="Todos los ajustes filtrados" />
        </div>
      </div>}

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Ajustes encontrados" value={metrics?.total} icon={ClipboardCheck} />
        <MetricCard label="Aprobados" value={metrics?.approved} icon={Scale} tone="text-primary bg-primary/10" />
        <MetricCard label="Pendientes" value={(metrics?.drafts || 0) + (metrics?.sent || 0)} icon={Clock3} tone="text-primary bg-primary/10" />
        <MetricCard label="Productos afectados" value={metrics?.productsAffected} icon={Package} tone="text-primary bg-primary/10" />
        <MetricCard label="Unidades aumentadas" value={metrics?.increasedUnits} icon={TrendingUp} tone="text-primary bg-primary/10" />
        <MetricCard label="Unidades disminuidas" value={metrics?.decreasedUnits} icon={TrendingDown} tone="text-primary bg-primary/10" />
        {canViewInventoryCost && <>
          <MetricCard label="Impacto monetario" value={formatCurrency(metrics?.monetaryImpact, 'NIO')} icon={Scale} tone="text-primary bg-primary/10" />
          <MetricCard label="Pérdidas registradas" value={formatCurrency(metrics?.lossAmount, 'NIO')} icon={TrendingDown} tone="text-primary bg-primary/10" />
        </>}
      </div>

      <Card className="min-w-0 rounded-3xl border-border/60 shadow-sm">
        <CardHeader className="gap-4 border-b border-border/60 pb-5">
          <CardTitle className="flex items-center gap-2 text-lg font-black uppercase italic tracking-tight"><Search className="size-5 text-primary" />Filtros de consulta</CardTitle>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground xl:col-span-2"><span>Buscar ajuste o producto</span><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => updateFilter(setSearch, event.target.value)} placeholder="Número, nota, código…" className="pl-9" /></div></label>
            <FilterSelect label="Estado" value={status} onChange={(value) => updateFilter(setStatus, value)} options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />
            <FilterSelect label="Motivo" value={reason} onChange={(value) => updateFilter(setReason, value)} options={Object.entries(reasonLabels).map(([value, label]) => ({ value, label }))} />
            <FilterSelect label="Almacén / bodega" value={warehouseId} onChange={(value) => updateFilter(setWarehouseId, value)} options={visibleWarehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} />
            <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>Desde</span><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="date" value={dateFrom} onChange={(event) => updateFilter(setDateFrom, event.target.value)} className="pl-9" /></div></label>
            <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>Hasta</span><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="date" value={dateTo} onChange={(event) => updateFilter(setDateTo, event.target.value)} className="pl-9" /></div></label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{meta?.total || 0} registro(s) en el alcance seleccionado</span><Button type="button" variant="ghost" size="sm" className="rounded-lg" onClick={() => { setSearch(''); setStatus(''); setReason(''); setWarehouseId(''); setDateFrom(''); setDateTo(''); resetPage(); refresh(); }}>Limpiar filtros</Button></div>
        </CardHeader>
        <CardContent className="p-0">
          {query.isLoading && <div className="p-10 text-center text-sm text-muted-foreground">Cargando ajustes consolidados…</div>}
          {query.isError && <div className="p-10 text-center text-sm text-destructive">No se pudieron cargar los ajustes. {query.error.message}</div>}
          {!query.isLoading && !query.isError && !rows.length && <div className="p-10 text-center text-sm text-muted-foreground">No hay ajustes para los filtros seleccionados.</div>}
          {!query.isLoading && !query.isError && rows.length > 0 && <div className="sales-responsive-table min-w-0"><Table className="w-full xl:min-w-[1200px]"><TableHeader><TableRow><TableHead>Sucursal</TableHead><TableHead>Ajuste</TableHead><TableHead>Fecha</TableHead><TableHead>Rubro</TableHead><TableHead>Almacén / bodega</TableHead><TableHead>Motivo</TableHead><TableHead>Productos</TableHead><TableHead>Variación</TableHead>{canViewInventoryCost && <TableHead>Impacto</TableHead>}<TableHead className="!min-w-[7rem] !whitespace-nowrap">Estado</TableHead><TableHead data-actions-column="true" className="text-right">Acciones</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => { const isOpening = String(openingId) === String(row.id); return <TableRow key={row.id} aria-busy={isOpening || undefined} data-detail-opening={isOpening ? 'true' : undefined}><TableCell className="font-semibold text-primary">{row.branchName || '—'}</TableCell><TableCell className="font-bold"><div className="flex flex-col items-start gap-1"><span className="inline-flex items-center gap-2">{row.number}{isOpening && <span role="status" className="inline-flex items-center gap-1 font-sans text-[9px] font-black uppercase tracking-wider text-primary"><Loader2 className="size-3 animate-spin" /> Abriendo…</span>}</span>{row.auditGenerated && <Badge variant="outline" className="border-warning bg-warning/10 text-[9px] font-bold text-warning">Auditoría {row.auditNumber || 'vinculada'}</Badge>}</div></TableCell><TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.date)}</TableCell><TableCell>{row.businessUnitName || 'Sin rubro'}</TableCell><TableCell>{row.warehouseName || '—'}</TableCell><TableCell>{reasonLabel(row.reason)}</TableCell><TableCell>{formatNumber(row.itemCount)}</TableCell><TableCell><span className={row.differenceUnits < 0 ? 'font-bold text-destructive' : row.differenceUnits > 0 ? 'font-bold text-success' : 'text-muted-foreground'}>{row.differenceUnits > 0 ? '+' : ''}{formatNumber(row.differenceUnits)}</span></TableCell>{canViewInventoryCost && <TableCell className="whitespace-nowrap">{formatCurrency(row.impactAmount, row.currency || 'NIO')}</TableCell>}<TableCell className="!min-w-[7rem] !whitespace-nowrap"><Badge variant={statusVariant(String(row.status))}>{statusLabel(row.status)}</Badge></TableCell><TableCell data-actions-column="true" className="text-right"><div data-action-group="true" className="flex flex-wrap justify-end gap-2">{canApproveAdjustments && row.auditGenerated && String(row.status).toUpperCase() === 'DRAFT' && <Button type="button" size="sm" className="shrink-0 gap-1.5 rounded-lg whitespace-nowrap" onClick={() => setPendingApproval(row)} disabled={Boolean(approvingId)}><CheckCircle2 className="size-4" />Aprobar</Button>}<Button type="button" variant="ghost" size="sm" className="shrink-0 rounded-lg whitespace-nowrap" onClick={() => openDetail(row)} disabled={isOpening}><Eye className="mr-1.5 size-4" />{isOpening ? 'Abriendo…' : 'Ver detalle'}</Button></div></TableCell></TableRow>; })}</TableBody></Table></div>}
          {meta && meta.totalPages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-5 py-4 text-sm"><span className="text-muted-foreground">Página {meta.page} de {meta.totalPages}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={meta.page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</Button><Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={meta.page >= meta.totalPages} onClick={() => setPage((current) => Math.min(meta.totalPages, current + 1))}>Siguiente</Button></div></div>}
        </CardContent>
      </Card>


      <ConfirmDialog
        open={Boolean(pendingApproval)}
        onOpenChange={(open) => { if (!open && !approvingId) setPendingApproval(null); }}
        title="¿Aprobar ajuste de auditoría?"
        description={pendingApproval ? `Se aplicará el ajuste ${pendingApproval.number} y se actualizará la auditoría ${pendingApproval.auditNumber || 'vinculada'}.` : ''}
        confirmLabel="Aprobar y aplicar"
        cancelLabel="Cancelar"
        variant="default"
        contentClassName="!max-w-[520px]"
        loading={Boolean(approvingId)}
        onConfirm={approveAuditAdjustment}
      >
        {pendingApproval && <div className="mt-4 space-y-3 text-left">
          <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
            <p className="text-xs leading-relaxed text-muted-foreground">Esta acción se ejecuta desde el Manager global. Registrará los movimientos de inventario y conservará la evidencia original de la auditoría.</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5 text-center"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Productos</p><p className="mt-1 text-lg font-black tabular-nums">{pendingApproval.itemCount}</p></div>
            <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-2.5 text-center"><p className="text-[9px] font-black uppercase tracking-widest text-destructive">Faltantes</p><p className="mt-1 text-lg font-black tabular-nums text-destructive">{formatNumber(pendingApproval.decreasedUnits)}</p></div>
            <div className="rounded-xl border border-success/20 bg-success/10 p-2.5 text-center"><p className="text-[9px] font-black uppercase tracking-widest text-success">Sobrantes</p><p className="mt-1 text-lg font-black tabular-nums text-success">{formatNumber(pendingApproval.increasedUnits)}</p></div>
          </div>
          {approvingId && <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Aplicando movimientos…</div>}
        </div>}
      </ConfirmDialog>
    </div>
  );
}

function MetricCard({ label, value, icon: Icon, tone = 'text-primary bg-primary/10' }: { label: string; value: unknown; icon: typeof ClipboardCheck; tone?: string }) {
  const displayValue = value == null ? '—' : typeof value === 'number' ? formatNumber(value) : String(value);
  return <Card className="rounded-2xl border-border/60 shadow-sm"><CardContent className="flex min-w-0 items-center gap-3 p-4"><div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon className="size-5" /></div><div className="min-w-0"><p className="truncate text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</p><p className="mt-1 truncate text-xl font-black tracking-tight">{displayValue}</p></div></CardContent></Card>;
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-3 text-sm font-normal text-foreground outline-none transition focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30"><option value="">Todos</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}
