import { Fragment, createElement, useMemo, useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from '@/app/services/toast';
import { ArrowRight, ArrowUpRight, Boxes, Building2, CalendarDays, ChevronRight, ClipboardCheck, Eye, FileUp, History, Landmark, Package, Plus, RefreshCw, Search, Scale, ShieldCheck, Tags, TrendingDown, TrendingUp, Warehouse, Wrench } from 'lucide-react';
import { fetchAllReportPages, useTenantQuery } from '../../hooks/useTenantQuery';
import { enterpriseGroupsService, type ManagerInventoryModuleResponse } from '../../services/enterprise-groups.service';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { ScrollArea } from '../ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { ManagerInventoryAdjustmentsView } from './ManagerInventoryAdjustmentsView';
import { ManagerInventoryImportView } from './ManagerInventoryImportDialog';
import { MANAGER_INVENTORY_VIEWS, type ManagerInventoryView } from './manager-inventory.types';
import { ManagerBranchCell } from './ManagerBranchCell';
import { exportManagerReportExcel, exportManagerReportPdf } from '../../utils/managerReportExport';
import { buildManagerReportFilterSummary, buildManagerReportScopeSummary } from '../../utils/managerReportModel';
import { ExportMenu } from '../ui/ExportMenu';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';
import { useManagerShellNavigation } from '../ManagerShell';
import { getCustomerDisplayName, getCustomerDisplaySubtitle, getCustomerPickerDescription } from '../../utils/customer-display';
import { CurrencyDisplayAmount } from '../ui/CurrencyValuation';
import { managerStatusLabel } from '../../utils/managerLabels';
import { cn } from '../ui/utils';
import { ViewLayoutSelect, useCardsOnlyBelowTableBreakpoint, type ViewLayoutMode } from '../ui/ViewLayoutSelect';
import { useUserViewLayoutMode } from '../../hooks/useUserViewLayoutMode';
import { useManagerTableColumnPreferences } from './ManagerTableColumnPreferences';

type BranchOption = { id: string; name: string; businessUnitId?: string | null };
type WarehouseOption = { id: string; name: string; scopeType: string; clientTenantId: string | null; businessUnitId?: string | null; authorizedBranchIds?: string[] };
type BusinessUnitOption = { id: string; name: string; isActive?: boolean };

const viewLabels: Record<ManagerInventoryView, string> = {
  overview: 'Resumen de inventario', branchInventory: 'Inventario de mi sucursal', corporateInventory: 'Inventario de almacén corporativo', products: 'Productos', services: 'Servicios', brands: 'Marcas por cliente', warehouses: 'Bodegas', corporateWarehouses: 'Almacenes', transfers: 'Transferencias', adjustments: 'Ajustes', audits: 'Auditorías', losses: 'Pérdidas', movements: 'Movimientos', assets: 'Mobiliario y equipos',
};
const statusLabels: Record<string, string> = { PENDING: 'Pendiente', IN_TRANSIT: 'En tránsito', COMPLETED: 'Completada', APPROVED: 'Aprobada', CANCELLED: 'Cancelada', OPEN: 'Abierta', IN_PROGRESS: 'En progreso', CLOSED: 'Cerrada', REOPENED: 'Reabierta', ADJUSTMENT_PENDING: 'Ajuste pendiente', AVAILABLE: 'Disponible', ASSIGNED: 'Asignado', IN_REPAIR: 'En reparación', DISPOSED: 'Dada de baja', DAMAGED: 'Dañada' };
const assetCategoryLabels: Record<string, string> = { BUILDING: 'Edificio', VEHICLE: 'Vehículo', OFFICE_FURNITURE: 'Mobiliario y equipo de oficina', COMPUTER_EQUIPMENT: 'Equipo de cómputo', MACHINERY: 'Maquinaria y equipo', OTHER: 'Otro' };
const assetStatusLabels: Record<string, string> = { AVAILABLE: 'Disponible', ASSIGNED: 'Asignado', IN_REPAIR: 'En reparación', DAMAGED: 'Dañado', DISPOSED: 'Dado de baja' };
const movementTypeLabels: Record<string, string> = { IN: 'Entrada', OUT: 'Salida', TRANSFER_IN: 'Transferencia de entrada', TRANSFER_OUT: 'Transferencia de salida', ADJUSTMENT: 'Ajuste' };
const formatStatus = (value: unknown) => statusLabels[String(value || '').toUpperCase()] || managerStatusLabel(value);
const formatAssetCategory = (value: unknown) => assetCategoryLabels[String(value || '').toUpperCase()] || String(value || 'Sin categoría');
const formatAssetStatus = (value: unknown) => assetStatusLabels[String(value || '').toUpperCase()] || formatStatus(value);
const formatMovementType = (value: unknown) => movementTypeLabels[String(value || '').toUpperCase()] || String(value || '—');
const formatMovementReference = (value: unknown) => {
  const reference = String(value || '').trim();
  if (!reference) return '—';
  return reference.replace(/\s*(?:·\s*)?MANAGER_IMPORT:[^\s]+/i, '').trim() || '—';
};
const formatNumber = (value: unknown) => new Intl.NumberFormat('es-NI', { maximumFractionDigits: 2 }).format(Number(value || 0));
const ManagerMoney = ({ value, currency = 'NIO', sourceExchangeRate }: { value: unknown; currency?: string; sourceExchangeRate?: number }) => <CurrencyDisplayAmount amount={Number(value || 0)} sourceCurrency={currency} sourceExchangeRate={sourceExchangeRate} />;
const formatDate = (value: unknown) => value ? new Intl.DateTimeFormat('es-NI', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(String(value))) : '—';
const formatDateOnly = (value: unknown) => {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('es-NI', { dateStyle: 'medium' }).format(date);
};
const formatApproverName = (approver: unknown) => {
  if (typeof approver === 'string' && approver.trim()) return approver.trim();
  if (approver && typeof approver === 'object') {
    const record = approver as { name?: string | null; email?: string | null };
    return record.name || record.email || 'No registrado';
  }
  return 'No registrado';
};
function normalizeAuditItem(item: any) {
  const originalStock = Number(item.originalSystemStock ?? item.systemStock ?? item.snapshotStock ?? item.theoreticalStock ?? 0);
  const countedStock = Number(item.countedStock ?? 0);
  const difference = item.difference === null || item.difference === undefined ? countedStock - originalStock : Number(item.difference);
  return {
    code: item.code || item.productCode || '—',
    name: item.name || item.productName || 'Producto',
    variantName: item.variantName,
    originalStock,
    countedStock,
    difference,
    finalStock: item.adjustedStock ?? item.finalStock ?? item.stockFinal,
  };
}
const viewIcon = (view: ManagerInventoryView) => ({ overview: Boxes, branchInventory: Package, corporateInventory: Warehouse, products: Package, services: Wrench, brands: Tags, warehouses: Warehouse, corporateWarehouses: Warehouse, transfers: ArrowRight, adjustments: Scale, audits: ClipboardCheck, losses: TrendingDown, movements: History, assets: Landmark }[view] || Package);

export function ManagerInventoryModule({ view, onViewChange, groupId, businessUnitId, branchId, branches, warehouses, businessUnits, canCreateTransfers, canApproveTransfers = false, canApproveAdjustments = false, approvingTransferId = '', onApproveTransfer, canImportInventory, canViewInventoryCost, canViewCorporateWarehouses = false, corporateWarehouseContent, onEnterBranch, enterableBranchIds = new Set<string>(), onRefreshScope, canExport = true, availableViews }: { view: ManagerInventoryView; onViewChange: (view: ManagerInventoryView) => void; groupId: string; businessUnitId?: string; branchId?: string; branches: BranchOption[]; warehouses: WarehouseOption[]; businessUnits: BusinessUnitOption[]; canCreateTransfers: boolean; canApproveTransfers?: boolean; canApproveAdjustments?: boolean; approvingTransferId?: string; onApproveTransfer?: (transfer: any) => void; canImportInventory: boolean; canViewInventoryCost: boolean; canViewCorporateWarehouses?: boolean; corporateWarehouseContent?: ReactNode; onEnterBranch?: (groupId: string, branchId: string) => Promise<void>; enterableBranchIds?: Set<string>; onRefreshScope?: () => Promise<unknown> | void; canExport?: boolean; availableViews?: string[] }) {
  const { sidebarCollapsed } = useManagerShellNavigation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [movementType, setMovementType] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [catalogBranchId, setCatalogBranchId] = useState('');
  const [warehouseType, setWarehouseType] = useState<'' | 'BODEGA' | 'ALMACEN'>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<any | null>(null);
  const [createTransferOpen, setCreateTransferOpen] = useState(false);
  const [sourceBranchId, setSourceBranchId] = useState(branchId || branches[0]?.id || '');
  const [destBranchId, setDestBranchId] = useState(branchId || branches[0]?.id || '');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [transferProductId, setTransferProductId] = useState('');
  const [transferQuantity, setTransferQuantity] = useState('1');
  const [exporting, setExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const viewLayout = useUserViewLayoutMode(!['overview', 'adjustments', 'corporateWarehouses', 'warehouses'].includes(view) ? `manager.inventory.${view}` : undefined);
  const compactTableViewport = useCardsOnlyBelowTableBreakpoint();
  const effectiveLayoutMode: ViewLayoutMode = compactTableViewport ? 'cards' : viewLayout.mode;
  const selectedBranchId = branchId || catalogBranchId;
  const effectiveWarehouseType: '' | 'BODEGA' | 'ALMACEN' = view === 'branchInventory' ? 'BODEGA' : view === 'corporateInventory' ? 'ALMACEN' : warehouseType;
  const moduleQuery = useTenantQuery(
    ['manager-inventory-module', groupId, view, businessUnitId || 'all', selectedBranchId || 'all', effectiveWarehouseType || 'all', warehouseId || 'all', status || 'all', movementType || 'all', search, dateFrom, dateTo, page],
    (signal) => enterpriseGroupsService.getInventoryModule(groupId, { view, businessUnitId, branchId: selectedBranchId || undefined, warehouseId: warehouseId || undefined, warehouseType: effectiveWarehouseType || undefined, status: status || undefined, type: movementType || undefined, search, dateFrom, dateTo, page, pageSize: 25 }, signal),
    { enabled: Boolean(groupId) && !importOpen && view !== 'adjustments' && view !== 'corporateWarehouses' },
  );
  const response = moduleQuery.data as ManagerInventoryModuleResponse | undefined;
  const rows = response?.data || [];
  const metrics = response?.metrics || {};
  const brandCustomers = response?.customers || [];
  const activeViewLabel = viewLabels[view];
  const showImportSubview = view === 'products' && importOpen;
  const branchWarehouseCount = warehouses.filter((warehouse) => Boolean(warehouse.clientTenantId)).length;
  const corporateWarehouseCount = warehouses.filter((warehouse) => !warehouse.clientTenantId).length;

  const transferProductsQuery = useTenantQuery(
    ['manager-inventory-transfer-products', groupId, businessUnitId || 'all', sourceBranchId],
    (signal) => enterpriseGroupsService.getInventoryModule(groupId, { view: 'branchInventory', businessUnitId, branchId: sourceBranchId, report: true, page: 1, pageSize: 5000 }, signal),
    { enabled: view === 'transfers' && createTransferOpen && Boolean(sourceBranchId) },
  );
  const transferProducts = transferProductsQuery.data?.data || [];
  const transferProductOptions = useMemo(() => {
    const grouped = new Map<string, any>();
    transferProducts.forEach((row: any) => {
      const identity = row.variantId ? `variant:${row.variantId}` : `product:${row.productId || row.id}`;
      const current = grouped.get(identity);
      if (current) {
        current.available += Number(row.available || 0);
        current.quantity += Number(row.quantity || 0);
        return;
      }
      grouped.set(identity, {
        value: row.variantId || `product:${row.productId || row.id}`,
        label: `${row.code || '—'} · ${row.name || 'Producto'}${row.sku ? ` · ${row.sku}` : ''}${row.variantName ? ` · ${row.variantName}` : ''}`,
        available: Number(row.available || 0),
        quantity: Number(row.quantity || 0),
      });
    });
    return Array.from(grouped.values()).map((option) => ({
      value: option.value,
      label: `${option.label} · disponible: ${formatNumber(option.available)}`,
    }));
  }, [transferProducts]);
  const sourceWarehouses = useMemo(() => warehousesForBranch(warehouses, sourceBranchId), [warehouses, sourceBranchId]);
  const destinationWarehouses = useMemo(() => warehousesForBranch(warehouses, destBranchId), [warehouses, destBranchId]);
  const visibleBranches = useMemo(() => branches.filter((branch) => !businessUnitId || !branch.businessUnitId || branch.businessUnitId === businessUnitId), [branches, businessUnitId]);
  const visibleWarehouses = useMemo(() => warehouses.filter((warehouse) => !businessUnitId || !warehouse.businessUnitId || warehouse.businessUnitId === businessUnitId), [warehouses, businessUnitId]);
  const filteredWarehouses = useMemo(() => visibleWarehouses.filter((warehouse) => {
    const belongsToBranch = !selectedBranchId || warehouse.clientTenantId === selectedBranchId || (!warehouse.clientTenantId && (!warehouse.authorizedBranchIds?.length || warehouse.authorizedBranchIds.includes(selectedBranchId)));
    const matchesType = !effectiveWarehouseType || (effectiveWarehouseType === 'BODEGA' ? warehouse.scopeType === 'BRANCH' : warehouse.scopeType === 'BUSINESS_UNIT');
    return belongsToBranch && matchesType;
  }), [visibleWarehouses, selectedBranchId, effectiveWarehouseType]);

  const transferMutation = useMutation({
    mutationFn: () => {
      const selected = transferProducts.find((row: any) => (row.variantId || `product:${row.productId || row.id}`) === transferProductId);
      return enterpriseGroupsService.createInterTenantTransfer(groupId, {
        sourceBranchId,
        destBranchId,
        fromWarehouseId,
        toWarehouseId,
        items: [{
          productId: selected?.productId || (transferProductId.startsWith('product:') ? transferProductId.slice('product:'.length) : transferProductId),
          ...(selected?.variantId ? { variantId: selected.variantId } : {}),
          quantity: Number(transferQuantity),
        }],
      });
    },
    onSuccess: () => { toast.success('Transferencia creada'); setCreateTransferOpen(false); setTransferProductId(''); setTransferQuantity('1'); void moduleQuery.refetch(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const brandCustomerMutation = useMutation({
    mutationFn: ({ brandId, customerId }: { brandId: string; customerId: string | null }) => enterpriseGroupsService.updateManagerBrandCustomer(groupId, brandId, customerId),
    onSuccess: () => { toast.success('Cliente de la marca actualizado'); void moduleQuery.refetch(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateFilter = (setter: (value: string) => void, value: string) => { setter(value); setPage(1); };
  const clearFilters = () => { setSearch(''); setStatus(''); setMovementType(''); setCatalogBranchId(''); setWarehouseType(''); setWarehouseId(''); setDateFrom(''); setDateTo(''); setPage(1); };

  const exportReport = async (format: 'xlsx' | PdfDownloadFormat = 'xlsx') => {
    if (!canExport) return;
    setExporting(true);
    try {
      const filters = { view, businessUnitId, branchId: selectedBranchId || undefined, warehouseId: warehouseId || undefined, warehouseType: effectiveWarehouseType || undefined, status: status || undefined, type: movementType || undefined, search, dateFrom, dateTo, report: true, export: true, page: 1, pageSize: 5000 };
      const report = await enterpriseGroupsService.getInventoryModule(groupId, filters);
      const rows = await fetchAllReportPages((pageFilters) => enterpriseGroupsService.getInventoryModule(groupId, { ...filters, ...pageFilters }), filters, undefined, report);
      const exportRows = rows.map((row: any) => exportRow(view, row, canViewInventoryCost));
      const scopeGroupName = branches.length === 1 ? branches[0].name : 'Grupo empresarial';
      const options = {
        groupId,
        targetKey: `manager.inventory.${view}.pdf`,
        title: viewLabels[view],
        fileBase: `reporte_inventario_${viewLabels[view]}`,
        tenantName: scopeGroupName,
        scopeSummary: buildManagerReportScopeSummary({ groupName: scopeGroupName, branches, businessUnitId, branchId: selectedBranchId || branchId }),
        filterSummary: buildManagerReportFilterSummary(filters),
        dateFrom,
        dateTo,
        currency: String(report.metrics?.amountCurrency || ''),
        metrics: report.metrics,
        rows: exportRows,
      };
      if (format === 'xlsx') await exportManagerReportExcel(options);
      else await exportManagerReportPdf({ ...options, pdfFormat: format === 'pdf' ? 'letter' : format });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo generar el reporte');
    } finally {
      setExporting(false);
    }
  };

  const hasFilters = Boolean(search || status || movementType || catalogBranchId || warehouseType || warehouseId || dateFrom || dateTo);
  return <div className="inventory-module mx-auto min-w-0 w-full max-w-[1700px] space-y-4 overflow-x-hidden p-3 pb-20 sm:p-6 md:p-10">
    <div className="flex min-w-0 flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-[66px] shrink-0 items-center justify-center rounded-xl bg-primary/10"><Boxes className="size-9 text-primary" /></div>
        <div className="min-w-0">
          <h1 className="nh-module-title flex flex-wrap items-center gap-x-3 gap-y-1">Inventario <span className="text-primary">de Mercancías</span></h1>
          <div className="mt-2 flex items-center gap-2"><Badge className="rounded-md border-primary/20 bg-primary/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-primary">{branches.length} sucursales · {branchWarehouseCount} bodegas · {corporateWarehouseCount} almacenes corporativos · vista Manager</Badge></div>
        </div>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:justify-end">
        {!showImportSubview && <><>{view === 'products' && canImportInventory && <Button type="button" size="sm" className="min-w-0 flex-1 rounded-xl font-bold sm:flex-none" onClick={() => setImportOpen(true)}><FileUp className="mr-2 size-4" />Importar por rubro</Button>}</><Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 rounded-xl font-bold sm:flex-none" onClick={() => { setRefreshKey((current) => current + 1); void moduleQuery.refetch(); if (onRefreshScope) void onRefreshScope(); }} disabled={moduleQuery.isFetching}><RefreshCw className={`mr-2 size-4 ${moduleQuery.isFetching ? 'animate-spin' : ''}`} />Actualizar</Button>{canExport && view !== 'corporateWarehouses' && <ExportMenu size="sm" className="min-w-0 flex-1 rounded-xl font-bold sm:flex-none" disabled={exporting || moduleQuery.isLoading} onPdf={(format) => void exportReport(format)} onExcel={() => void exportReport('xlsx')} pdfDescription="Reporte consolidado de inventario de Manager" excelDescription="Todos los registros filtrados" />}</>}
      </div>
    </div>

    {!showImportSubview && sidebarCollapsed && <div className="manager-module-subnav flex min-w-0 gap-2 overflow-x-auto rounded-2xl border border-border/40 bg-gradient-to-br from-muted/30 to-muted/50 p-1.5 backdrop-blur-sm" role="tablist" aria-label="Vistas de Inventario">
      {MANAGER_INVENTORY_VIEWS.filter((item) => item.id !== 'corporateWarehouses' || canViewCorporateWarehouses).filter((item) => !availableViews || availableViews.includes(item.id)).map((item) => { const Icon = viewIcon(item.id); return <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => onViewChange(item.id)} className={cn('flex-none shrink-0 rounded-xl px-3 py-2.5 text-[11px] font-black uppercase tracking-wide text-muted-foreground transition-all hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', view === item.id && 'bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-lg hover:from-primary hover:to-primary/80 hover:text-primary-foreground')}><Icon className="mr-1.5 inline size-4" /><span>{item.label}</span></button>; })}
    </div>}

    {!showImportSubview && <div className="flex min-w-0 flex-col gap-1 px-1">
      <h2 className="nh-module-title">{activeViewLabel}</h2>
    </div>}

    {showImportSubview ? <ManagerInventoryImportView onBack={() => setImportOpen(false)} groupId={groupId} businessUnitId={businessUnitId} businessUnits={businessUnits} onImported={() => { setRefreshKey((current) => current + 1); void moduleQuery.refetch(); }} /> : view === 'corporateWarehouses' ? corporateWarehouseContent : view === 'adjustments' ? <><ManagerInventoryAdjustmentsView groupId={groupId} businessUnitId={businessUnitId} branchId={branchId} branches={branches} warehouses={warehouses} canViewInventoryCost={canViewInventoryCost} canApproveAdjustments={canApproveAdjustments} canExport={canExport} onDetail={setDetail} embedded refreshKey={refreshKey} /><InventoryDetailSheet view={view} row={detail} canViewInventoryCost={canViewInventoryCost} groupId={groupId} onEnterBranch={onEnterBranch} enterableBranchIds={enterableBranchIds} onClose={() => setDetail(null)} /></> : <>

    <Metrics view={view} metrics={metrics} branchWarehouseCount={branchWarehouseCount} canViewInventoryCost={canViewInventoryCost} />
    {view !== 'overview' && <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader className="gap-4 pb-4"><CardTitle className="flex items-center gap-2 text-base font-black uppercase italic tracking-tight"><Search className="size-5 text-primary" />Filtros de consulta</CardTitle><div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"><label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground xl:col-span-2"><span>Buscar</span><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => updateFilter(setSearch, event.target.value)} placeholder="Código, nombre, número…" className="pl-9" /></div></label><FilterSelect label="Sucursal" value={selectedBranchId} onChange={(value) => updateFilter(setCatalogBranchId, value)} options={visibleBranches.map((branch) => ({ value: branch.id, label: branch.name }))} disabled={Boolean(branchId)} /><FilterSelect label="Tipo de ubicación" value={effectiveWarehouseType} onChange={(value) => { setWarehouseType(value as '' | 'BODEGA' | 'ALMACEN'); setWarehouseId(''); setPage(1); }} options={view === 'branchInventory' ? [{ value: 'BODEGA', label: 'Bodega de sucursal' }] : view === 'corporateInventory' ? [{ value: 'ALMACEN', label: 'Almacén corporativo' }] : [{ value: 'BODEGA', label: 'Bodega de sucursal' }, { value: 'ALMACEN', label: 'Almacén corporativo' }]} disabled={view === 'branchInventory' || view === 'corporateInventory'} /><FilterSelect label="Bodega / almacén" value={warehouseId} onChange={(value) => updateFilter(setWarehouseId, value)} options={filteredWarehouses.map((warehouse) => ({ value: warehouse.id, label: `${warehouse.name}${warehouse.scopeType === 'BUSINESS_UNIT' ? ' · Corporativo' : ''}` }))} />{['transfers', 'audits', 'losses', 'assets'].includes(view) && <FilterSelect label="Estado" value={status} onChange={(value) => updateFilter(setStatus, value)} options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />}{view === 'movements' && <FilterSelect label="Tipo de movimiento" value={movementType} onChange={(value) => updateFilter(setMovementType, value)} options={[{ value: 'IN', label: 'Entrada' }, { value: 'OUT', label: 'Salida' }, { value: 'TRANSFER_IN', label: 'Transferencia entrada' }, { value: 'TRANSFER_OUT', label: 'Transferencia salida' }, { value: 'ADJUSTMENT', label: 'Ajuste' }]} />}{['transfers', 'audits', 'losses', 'movements'].includes(view) && <DateFilter label="Desde" value={dateFrom} onChange={(value) => updateFilter(setDateFrom, value)} />}{['transfers', 'audits', 'losses', 'movements'].includes(view) && <DateFilter label="Hasta" value={dateTo} onChange={(value) => updateFilter(setDateTo, value)} />}</div><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{response?.meta.total || 0} registro(s) en el alcance seleccionado</span><div className="flex items-center gap-2">{!['adjustments', 'corporateWarehouses', 'warehouses'].includes(view) && <ViewLayoutSelect preferenceKey={`manager.inventory.${view}`} value={viewLayout.mode} onChange={(mode) => viewLayout.setMode(mode)} ariaLabel="Vista de inventario" />} {hasFilters && <Button type="button" variant="ghost" size="sm" className="rounded-lg" onClick={clearFilters}>Limpiar filtros</Button>}</div></div></CardHeader></Card>}

    {view === 'overview' && <OverviewPanel branches={branches} warehouses={warehouses} />}
    {moduleQuery.isLoading && <div className="flex min-h-[240px] items-center justify-center text-muted-foreground"><RefreshCw className="mr-2 size-5 animate-spin" />Cargando vista del alcance…</div>}
    {moduleQuery.isError && <Card className="rounded-3xl border-destructive/40"><CardContent className="p-10 text-center text-sm text-destructive">No se pudo cargar esta vista. {moduleQuery.error.message}</CardContent></Card>}
    {!moduleQuery.isLoading && !moduleQuery.isError && view !== 'overview' && !rows.length && <Card className="rounded-3xl border-dashed"><CardContent className="p-10 text-center text-sm text-muted-foreground">No hay información para el alcance y filtros seleccionados.</CardContent></Card>}
    {!moduleQuery.isLoading && !moduleQuery.isError && rows.length > 0 && <ViewTable view={view} layoutMode={effectiveLayoutMode} rows={rows} customers={brandCustomers} onAssignBrandCustomer={(brandId, customerId) => brandCustomerMutation.mutate({ brandId, customerId })} assigningBrandId={brandCustomerMutation.isPending ? brandCustomerMutation.variables?.brandId : undefined} onDetail={setDetail} canViewInventoryCost={canViewInventoryCost} canApproveTransfers={canApproveTransfers} approvingTransferId={approvingTransferId} onApproveTransfer={onApproveTransfer} onCreateTransfer={canCreateTransfers ? () => { setSourceBranchId(branchId || branches[0]?.id || ''); setDestBranchId(branchId || branches[0]?.id || ''); setCreateTransferOpen(true); } : undefined} />}
    {response?.meta && response.meta.totalPages > 1 && <Pagination page={response.meta.page} totalPages={response.meta.totalPages} onChange={setPage} />}

    {view === 'products' ? <ProductDetailSheet key={detail?.id || 'empty'} row={detail} canViewInventoryCost={canViewInventoryCost} groupId={groupId} onEnterBranch={onEnterBranch} enterableBranchIds={enterableBranchIds} onClose={() => setDetail(null)} /> : <InventoryDetailSheet view={view} row={detail} canViewInventoryCost={canViewInventoryCost} groupId={groupId} onEnterBranch={onEnterBranch} enterableBranchIds={enterableBranchIds} onClose={() => setDetail(null)} />}
    {view === 'transfers' && canCreateTransfers && <Dialog open={createTransferOpen} onOpenChange={(open) => { if (!open && transferMutation.isPending) return; setCreateTransferOpen(open); }}><DialogContent className="max-w-3xl rounded-3xl"><DialogHeader><DialogTitle className="text-xl font-black uppercase italic">Nueva transferencia</DialogTitle><DialogDescription>Transfiere existencias entre una bodega de sucursal y un almacén corporativo, o entre dos ubicaciones autorizadas del mismo rubro.</DialogDescription></DialogHeader><div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2"><SelectField label="Sucursal origen" value={sourceBranchId} onChange={(value) => { setSourceBranchId(value); setFromWarehouseId(''); setTransferProductId(''); }} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} /><SelectField label="Sucursal destino" value={destBranchId} onChange={(value) => { setDestBranchId(value); setToWarehouseId(''); }} options={branches.map((branch) => ({ value: branch.id, label: branch.name }))} /><SelectField label="Origen" value={fromWarehouseId} onChange={setFromWarehouseId} options={sourceWarehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} /><SelectField label="Destino" value={toWarehouseId} onChange={setToWarehouseId} options={destinationWarehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} /><SelectField label="Producto / variante" value={transferProductId} onChange={setTransferProductId} options={transferProductOptions} /><label className="space-y-1.5 text-xs font-bold text-muted-foreground"><span>Cantidad</span><Input type="number" min="0.01" step="0.01" showStepper value={transferQuantity} onChange={(event) => setTransferQuantity(event.target.value)} /></label></div><DialogFooter><Button type="button" variant="outline" className="rounded-xl" onClick={() => setCreateTransferOpen(false)} disabled={transferMutation.isPending}>Cancelar</Button><Button type="button" className="rounded-xl" disabled={!sourceBranchId || !destBranchId || !fromWarehouseId || !toWarehouseId || !transferProductId || Number(transferQuantity) <= 0 || transferMutation.isPending} onClick={() => transferMutation.mutate()}>{transferMutation.isPending ? 'Creando…' : 'Crear transferencia'}</Button></DialogFooter></DialogContent></Dialog>}
    </>}
  </div>;
}

function Metrics({ view, metrics, branchWarehouseCount, canViewInventoryCost }: { view: ManagerInventoryView; metrics: Record<string, any>; branchWarehouseCount: number; canViewInventoryCost: boolean }) {
  const sourceValue = (source: string, value: ReactNode) => Number(metrics.sourceBranchCounts?.[source] || 0) > 0 ? value : '—';
  const cards: Array<{ label: string; value: ReactNode; icon: any; tone?: string }> = view === 'overview'
    ? [
      { label: 'Productos', value: sourceValue('products', metrics.products), icon: Package },
      { label: 'Servicios', value: sourceValue('services', metrics.services), icon: Wrench, tone: 'text-info bg-info/10' },
      { label: 'Stock de sucursales', value: sourceValue('branchInventory', metrics.branchInventoryUnits), icon: Package, tone: 'text-success bg-success/10' },
      { label: 'Reservado en sucursales', value: sourceValue('branchInventory', metrics.branchReservedUnits), icon: Scale, tone: 'text-warning bg-warning/10' },
      { label: 'Stock corporativo', value: sourceValue('corporateInventory', metrics.corporateInventoryUnits), icon: Warehouse, tone: 'text-info bg-info/10' },
      { label: 'Reservado corporativo', value: sourceValue('corporateInventory', metrics.corporateReservedUnits), icon: Scale, tone: 'text-warning bg-warning/10' },
      { label: 'Bodegas', value: sourceValue('warehouses', branchWarehouseCount), icon: Warehouse, tone: 'text-warning bg-warning/10' },
      { label: 'Transferencias', value: sourceValue('transfers', metrics.transfers), icon: ArrowRight, tone: 'text-info bg-info/10' },
      { label: 'Movimientos', value: sourceValue('movements', metrics.movements), icon: History, tone: 'text-info bg-info/10' },
      { label: 'Auditorías', value: sourceValue('audits', metrics.audits), icon: ClipboardCheck, tone: 'text-warning bg-warning/10' },
      { label: 'Lotes vencidos', value: sourceValue('lots', metrics.expiredLotLines), icon: History, tone: 'text-destructive bg-destructive/10' },
      { label: 'Lotes por vencer · 30 días', value: sourceValue('lots', metrics.expiringLotLinesWithin30Days), icon: History, tone: 'text-warning bg-warning/10' },
      { label: 'Productos sin movimiento · 90 días', value: sourceValue('products', metrics.lowRotationProducts90Days), icon: Package, tone: 'text-info bg-info/10' },
    ]
    : view === 'branchInventory' || view === 'corporateInventory'
      ? [{ label: 'Líneas visibles', value: metrics.lines, icon: Package }, { label: 'Productos', value: metrics.products, icon: ShieldCheck, tone: 'text-info bg-info/10' }, { label: 'Stock disponible', value: metrics.availableUnits, icon: Boxes, tone: view === 'branchInventory' ? 'text-success bg-success/10' : 'text-info bg-info/10' }, { label: 'Reservado', value: metrics.reservedUnits, icon: Scale, tone: 'text-warning bg-warning/10' }]
    : view === 'products' || view === 'services'
      ? [{ label: view === 'products' ? 'Productos por sucursal' : 'Servicios', value: metrics.products, icon: view === 'products' ? Package : Wrench }, { label: 'Sucursales', value: metrics.branches, icon: ShieldCheck, tone: 'text-info bg-info/10' }, { label: 'Bodegas', value: branchWarehouseCount, icon: Warehouse, tone: 'text-warning bg-warning/10' }, { label: view === 'products' ? 'Stock de sucursal' : 'Unidades', value: metrics.inventoryUnits, icon: Boxes, tone: 'text-success bg-success/10' }, { label: 'Valor al costo', value: <ManagerMoney value={metrics.inventoryValue} currency={(metrics as any).inventoryValueCurrency || 'NIO'} />, icon: Scale, tone: 'text-info bg-info/10' }]
      : view === 'brands' ? [{ label: 'Marcas', value: metrics.brands, icon: Tags }, { label: 'Con propietarios', value: metrics.assignedBrands, icon: ShieldCheck, tone: 'text-success bg-success/10' }, { label: 'Sin propietarios', value: metrics.unassignedBrands, icon: Search, tone: 'text-warning bg-warning/10' }, { label: 'Productos', value: metrics.products, icon: Package }, { label: 'Unidades disponibles', value: metrics.availableUnits, icon: Boxes, tone: 'text-info bg-info/10' }]
      : view === 'warehouses' ? [{ label: 'Ubicaciones activas', value: metrics.warehouses, icon: Warehouse }, { label: 'Almacenes corporativos', value: metrics.corporateWarehouses, icon: Landmark, tone: 'text-info bg-info/10' }, { label: 'Bodegas de sucursal', value: metrics.branchWarehouses, icon: Boxes, tone: 'text-warning bg-warning/10' }, { label: 'Sucursales abastecidas', value: metrics.linkedBranches, icon: ShieldCheck, tone: 'text-success bg-success/10' }, { label: 'Unidades ubicadas', value: metrics.inventoryUnits, icon: Package, tone: 'text-info bg-info/10' }]
      : view === 'transfers' ? [{ label: 'Transferencias', value: metrics.transfers, icon: ArrowRight }, { label: 'Pendientes', value: metrics.pending, icon: RefreshCw, tone: 'text-warning bg-warning/10' }, { label: 'Completadas', value: metrics.completed, icon: ShieldCheck, tone: 'text-success bg-success/10' }, { label: 'Unidades movilizadas', value: metrics.units, icon: Boxes, tone: 'text-info bg-info/10' }]
      : view === 'audits' ? [{ label: 'Auditorías', value: metrics.audits, icon: ClipboardCheck }, { label: 'Abiertas', value: metrics.open, icon: Search, tone: 'text-warning bg-warning/10' }, { label: 'En progreso', value: metrics.inProgress, icon: RefreshCw, tone: 'text-info bg-info/10' }, { label: 'Diferencia registrada', value: metrics.differences, icon: Scale, tone: 'text-destructive bg-destructive/10' }]
      : view === 'losses' ? [{ label: 'Registros con pérdida', value: metrics.losses, icon: TrendingDown, tone: 'text-destructive bg-destructive/10' }, { label: 'Unidades perdidas', value: metrics.units, icon: Boxes, tone: 'text-warning bg-warning/10' }, { label: 'Productos afectados', value: metrics.products, icon: Package }, { label: 'Monto de pérdida', value: <ManagerMoney value={metrics.amount} currency={(metrics as any).amountCurrency || 'NIO'} />, icon: Scale, tone: 'text-info bg-info/10' }]
      : view === 'movements' ? [{ label: 'Movimientos', value: metrics.movements, icon: History }, { label: 'Entradas', value: metrics.entries, icon: TrendingUp, tone: 'text-success bg-success/10' }, { label: 'Salidas', value: metrics.exits, icon: TrendingDown, tone: 'text-destructive bg-destructive/10' }, { label: 'Unidades salientes', value: metrics.unitsOut, icon: Boxes, tone: 'text-warning bg-warning/10' }]
      : [{ label: 'Activos registrados', value: metrics.assets, icon: Wrench }, { label: 'Activos activos', value: metrics.active, icon: ShieldCheck, tone: 'text-success bg-success/10' }, { label: 'Valor acumulado', value: <ManagerMoney value={metrics.value} currency={(metrics as any).valueCurrency || 'NIO'} />, icon: Landmark, tone: 'text-info bg-info/10' }];
  const visibleCards = canViewInventoryCost ? cards : cards.filter((card) => !['Valor al costo', 'Monto de pérdida', 'Valor acumulado'].includes(card.label));
  return <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{visibleCards.map((card) => <Card key={card.label} className="rounded-2xl border-border/60 shadow-sm"><CardContent className="flex min-w-0 items-center gap-3 p-4"><div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${card.tone || 'text-primary bg-primary/10'}`}><card.icon className="size-5" /></div><div className="min-w-0"><p className="truncate text-[10px] font-black uppercase tracking-widest text-muted-foreground">{card.label}</p><div className="mt-1 truncate text-xl font-black tracking-tight">{card.value === undefined || card.value === null ? '—' : typeof card.value === 'number' ? formatNumber(card.value) : card.value}</div></div></CardContent></Card>)}</div>;
}

function OverviewPanel({ branches, warehouses }: { branches: BranchOption[]; warehouses: WarehouseOption[] }) {
  return <Card className="rounded-3xl border-border/60 bg-gradient-to-br from-primary/5 via-card to-card shadow-sm"><CardContent className="grid min-w-0 gap-6 p-5 md:grid-cols-[minmax(0,1fr)_minmax(260px,360px)] md:p-7"><div><p className="text-xs font-black uppercase tracking-[0.2em] text-primary">Mapa operativo</p><h3 className="mt-2 text-2xl font-black uppercase italic tracking-tight">Existencias con contexto</h3><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">El Manager puede leer el catálogo compartido dentro del rubro, la existencia por sucursal y el desglose por bodega o almacén autorizado. Las cuentas de cada sucursal siguen separadas.</p><div className="mt-5 flex flex-wrap gap-2">{branches.map((branch) => <Badge key={branch.id} variant="outline" className="rounded-md px-3 py-1">{branch.name}</Badge>)}{!branches.length && <span className="text-sm text-muted-foreground">No hay sucursales visibles.</span>}</div></div><div className="rounded-2xl border border-border/60 bg-background/70 p-4"><p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Alcance físico</p><div className="mt-4 space-y-3">{warehouses.slice(0, 5).map((warehouse) => <div key={warehouse.id} className="flex items-start gap-3"><div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Warehouse className="size-4" /></div><div className="min-w-0"><p className="truncate text-sm font-semibold">{warehouse.name}</p><p className="text-xs text-muted-foreground">{warehouse.scopeType === 'BUSINESS_UNIT' ? 'Almacén corporativo' : 'Bodega de sucursal'}</p></div></div>)}{!warehouses.length && <p className="text-sm text-muted-foreground">No hay ubicaciones visibles.</p>}</div></div></CardContent></Card>;
}

function ViewTable({ view, layoutMode, rows, customers = [], onAssignBrandCustomer, assigningBrandId, onDetail, canViewInventoryCost, canApproveTransfers = false, approvingTransferId = '', onApproveTransfer, onCreateTransfer }: { view: ManagerInventoryView; layoutMode: ViewLayoutMode; rows: any[]; customers?: Array<{ id: string; name: string; code: string; clientTenantId: string }>; onAssignBrandCustomer?: (brandId: string, customerId: string | null) => void; assigningBrandId?: string; onDetail: (row: any) => void; canViewInventoryCost: boolean; canApproveTransfers?: boolean; approvingTransferId?: string; onApproveTransfer?: (transfer: any) => void; onCreateTransfer?: () => void }) {
  if (layoutMode === 'cards') return <InventoryRecordCards view={view} rows={rows} customers={customers} onAssignBrandCustomer={onAssignBrandCustomer} assigningBrandId={assigningBrandId} onDetail={onDetail} canViewInventoryCost={canViewInventoryCost} canApproveTransfers={canApproveTransfers} approvingTransferId={approvingTransferId} onApproveTransfer={onApproveTransfer} onCreateTransfer={onCreateTransfer} />;
  if (view === 'branchInventory' || view === 'corporateInventory') {
    const corporate = view === 'corporateInventory';
    return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader><CardTitle className="flex flex-wrap items-center gap-2 text-lg font-black uppercase italic tracking-tight"><span>{corporate ? 'Inventario de almacén corporativo' : 'Inventario de mi sucursal'}</span><Badge variant="outline" className="normal-case not-italic">Stock independiente</Badge></CardTitle><p className="text-sm text-muted-foreground">{corporate ? 'Existencias de abastecimiento del almacén autorizado para esta sucursal.' : 'Existencias físicas disponibles en la sucursal seleccionada.'}</p></CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow><TableHead>Sucursal</TableHead><TableHead>Producto</TableHead><TableHead>Código / SKU</TableHead><TableHead>{corporate ? 'Almacén corporativo' : 'Bodega de sucursal'}</TableHead><TableHead>Stock</TableHead><TableHead>Reservado</TableHead><TableHead>Disponible</TableHead><TableHead /></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.id}><TableCell className="whitespace-normal"><ManagerBranchCell name={row.branchName} /></TableCell><TableCell><p className="font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.variantName || row.unit}</p></TableCell><TableCell><span className="font-mono font-bold">{row.code}</span><p className="text-xs text-muted-foreground">{row.sku || '—'}</p></TableCell><TableCell>{row.warehouseName}</TableCell><TableCell className="font-black">{formatNumber(row.quantity)}</TableCell><TableCell>{formatNumber(row.reserved)}</TableCell><TableCell className="font-black text-success">{formatNumber(row.available)}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" className="rounded-lg" onClick={() => onDetail(row)}><Eye className="mr-1.5 size-4" />Detalle</Button></TableCell></TableRow>)}</TableBody></ResponsiveTable></CardContent></Card>;
  }
  if (view === 'transfers') return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader className="flex flex-wrap items-center justify-between gap-3"><CardTitle className="text-lg font-black uppercase italic tracking-tight">Historial de transferencias</CardTitle>{onCreateTransfer && <Button type="button" className="rounded-xl" onClick={onCreateTransfer}><Plus className="mr-2 size-4" />Nueva transferencia</Button>}</CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow><TableHead>Sucursal de origen</TableHead><TableHead>Transferencia</TableHead><TableHead>Fecha</TableHead><TableHead>Destino</TableHead><TableHead>Productos</TableHead><TableHead>Unidades</TableHead><TableHead>Estado</TableHead><TableHead>Acción</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => { const transferStatus = String(row.status || '').toUpperCase(); const canApproveRow = canApproveTransfers && Boolean(onApproveTransfer) && ['PENDING', 'IN_TRANSIT', 'COMPLETED'].includes(transferStatus); const isApproving = String(approvingTransferId) === String(row.id); return <TableRow key={row.id}><TableCell className="whitespace-normal"><ManagerBranchCell name={row.sourceBranchName} /></TableCell><TableCell className="font-bold">{row.number}</TableCell><TableCell>{formatDate(row.date)}</TableCell><TableCell>{row.to?.name || '—'}</TableCell><TableCell>{formatNumber(row.itemCount)}</TableCell><TableCell>{formatNumber(row.units)}</TableCell><TableCell><Badge variant="outline">{formatStatus(row.status)}</Badge></TableCell><TableCell className="text-right"><div className="flex flex-wrap justify-end gap-2"><Button variant="ghost" size="sm" className="rounded-lg" onClick={() => onDetail(row)} disabled={isApproving}><Eye className="mr-1.5 size-4" />Detalle</Button>{canApproveRow && <Button type="button" size="sm" variant={transferStatus === 'COMPLETED' ? 'outline' : 'default'} className="shrink-0 rounded-xl whitespace-nowrap" disabled={Boolean(approvingTransferId)} onClick={() => onApproveTransfer?.(row)}>{isApproving ? (transferStatus === 'COMPLETED' ? 'Sincronizando…' : 'Aprobando…') : (transferStatus === 'COMPLETED' ? 'Sincronizar' : 'Aprobar')}</Button>}</div></TableCell></TableRow>; })}</TableBody></ResponsiveTable></CardContent></Card>;
  if (view === 'brands') return <BrandMappingsTable rows={rows} customers={customers} onAssignBrandCustomer={onAssignBrandCustomer} assigningBrandId={assigningBrandId} />;
  if (view === 'products' || view === 'services') return <ProductCatalogTable view={view} rows={rows} onDetail={onDetail} canViewInventoryCost={canViewInventoryCost} />;
  if (view === 'warehouses') return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader><CardTitle className="text-lg font-black uppercase italic tracking-tight">Bodegas y almacenes por rubro</CardTitle></CardHeader><CardContent className="grid min-w-0 grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">{rows.map((row) => <button type="button" key={row.id} onClick={() => onDetail(row)} className="min-w-0 rounded-2xl border border-border/60 bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"><div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Warehouse className="size-5" /></div><div className="min-w-0"><p className="truncate font-bold">{row.name}</p><p className="truncate text-xs text-muted-foreground">{row.businessUnitName || 'Sin rubro'}</p></div></div><Badge variant="outline">{row.isCorporate ? 'Corporativo' : 'Bodega'}</Badge></div><div className="mt-4 grid grid-cols-2 gap-2 text-xs"><div className="rounded-xl bg-muted/30 px-3 py-2"><p className="text-muted-foreground">Stock visible</p><p className="mt-1 font-black">{formatNumber(row.stockTotal)}</p></div><div className="rounded-xl bg-muted/30 px-3 py-2"><p className="text-muted-foreground">Disponible</p><p className="mt-1 font-black text-success">{formatNumber(row.availableTotal)}</p></div></div><p className="mt-4 text-xs text-muted-foreground">{row.isCorporate ? 'Sucursales que puede abastecer:' : 'Sucursal propietaria:'}</p><div className="mt-2 flex flex-wrap gap-1.5">{row.branches.map((branch: any) => <Badge key={branch.id} variant="secondary" className="h-auto max-w-full whitespace-normal break-words px-2 py-1 text-left leading-4 [overflow-wrap:anywhere]">{branch.name}</Badge>)}{!row.branches.length && <span className="text-xs text-muted-foreground">Sin sucursal vinculada</span>}</div></button>)}</CardContent></Card>;
  if (view === 'audits') return <SimpleTable preferenceKey={`manager.inventory.${view}`} title="Recuento de auditorías" headers={['Sucursal', 'Acta', 'Fecha', 'Ubicación', 'Responsable', 'Productos', 'Diferencia', 'Estado']} rows={rows} onDetail={onDetail} render={(row) => [row.branchName || 'Sucursal no identificada', row.number, formatDate(row.auditDate), row.warehouseName, row.supervisorName || row.stockKeeperName || '—', formatNumber(row.itemCount), formatNumber(row.difference), formatStatus(row.status)]} />;
  if (view === 'losses') return <SimpleTable preferenceKey={`manager.inventory.${view}`} title="Pérdidas registradas" headers={canViewInventoryCost ? ['Sucursal', 'Ajuste', 'Fecha', 'Ubicación', 'Unidades', 'Monto', 'Motivo'] : ['Sucursal', 'Ajuste', 'Fecha', 'Ubicación', 'Unidades', 'Motivo']} rows={rows} onDetail={onDetail} render={(row) => canViewInventoryCost ? [row.branchName || 'Sucursal no identificada', row.number, formatDate(row.date), row.warehouseName, formatNumber(row.lossUnits), <ManagerMoney value={row.lossAmount} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />, formatAdjustmentReason(row.reason)] : [row.branchName || 'Sucursal no identificada', row.number, formatDate(row.date), row.warehouseName, formatNumber(row.lossUnits), formatAdjustmentReason(row.reason)]} />;
  if (view === 'movements') return <SimpleTable preferenceKey={`manager.inventory.${view}`} title="Kardex por ubicación" headers={['Sucursal', 'Fecha', 'Producto', 'Ubicación', 'Tipo', 'Cantidad', 'Saldo resultante', 'Referencia']} rows={rows} onDetail={onDetail} render={(row) => [row.branchName || 'Sucursal no identificada', formatDate(row.date), `${row.product?.code || '—'} · ${row.product?.name || 'Producto'}`, row.warehouse?.name || '—', formatMovementType(row.type), formatNumber(row.quantity), formatNumber(row.resultingQty), formatMovementReference(row.reference)]} />;
  return <SimpleTable preferenceKey={`manager.inventory.${view}`} title="Mobiliario y equipos" headers={canViewInventoryCost ? ['Sucursal', 'Código', 'Activo', 'Categoría', 'Estado', 'Costo', 'Ubicación'] : ['Sucursal', 'Código', 'Activo', 'Categoría', 'Estado', 'Ubicación']} rows={rows} onDetail={onDetail} render={(row) => canViewInventoryCost ? [row.branchName || 'Sucursal no identificada', row.code, row.name, formatAssetCategory(row.category), formatAssetStatus(row.status), <ManagerMoney value={row.cost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />, row.location || '—'] : [row.branchName || 'Sucursal no identificada', row.code, row.name, formatAssetCategory(row.category), formatAssetStatus(row.status), row.location || '—']} />;
}

function InventoryRecordCards({ view, rows, customers, onAssignBrandCustomer, assigningBrandId, onDetail, canViewInventoryCost, canApproveTransfers, approvingTransferId, onApproveTransfer, onCreateTransfer }: { view: ManagerInventoryView; rows: any[]; customers: Array<{ id: string; name: string; companyName?: string | null; code: string; clientTenantId: string }>; onAssignBrandCustomer?: (brandId: string, customerId: string | null) => void; assigningBrandId?: string; onDetail: (row: any) => void; canViewInventoryCost: boolean; canApproveTransfers: boolean; approvingTransferId: string; onApproveTransfer?: (transfer: any) => void; onCreateTransfer?: () => void }) {
  const sourceRows = view === 'products' || view === 'services' ? consolidateProductRows(rows) : rows;
  const getTitle = (row: any) => view === 'movements' ? `${row.product?.code || '—'} · ${row.product?.name || 'Producto'}` : row.number || row.name || row.code || row.productName || row.id;
  const getValues = (row: any): Array<[string, ReactNode]> => {
    if (view === 'branchInventory' || view === 'corporateInventory') return [['Sucursal', row.branchName], ['Código / SKU', `${row.code || '—'} · ${row.sku || '—'}`], ['Bodega', row.warehouseName], ['Stock', formatNumber(row.quantity)], ['Reservado', formatNumber(row.reserved)], ['Disponible', formatNumber(row.available)]];
    if (view === 'transfers') return [['Origen', row.sourceBranchName], ['Fecha', formatDate(row.date)], ['Destino', row.to?.name || '—'], ['Productos', formatNumber(row.itemCount)], ['Unidades', formatNumber(row.units)], ['Estado', formatStatus(row.status)]];
    if (view === 'products' || view === 'services') return [['Código / SKU', `${row.code || '—'} · ${row.sku || '—'}`], ['Marca', row.brand || '—'], ['Categoría', row.category || '—'], ['Unidad', row.unit || '—'], [view === 'products' ? 'Stock total' : 'Unidades', formatNumber(row.branchStock)], ['Disponible', formatNumber(row.branchAvailable)], ['Ubicaciones', formatNumber(row.locationCount)], ...(canViewInventoryCost ? [['Costo', <ManagerMoney value={row.costPrice} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : [])];
    if (view === 'brands') return [['Sucursal', row.branchName], ['Rubro', row.businessUnitName || '—'], ['Productos', formatNumber(row.productCount)], ['Disponible', formatNumber(row.availableUnits)], ['Propietario', row.customerName ? `${row.customerName}${row.customerContactName ? ` · ${row.customerContactName}` : ''} · ${row.customerCode}` : 'Sin propietario']];
    if (view === 'audits') return [['Sucursal', row.branchName], ['Fecha', formatDate(row.auditDate)], ['Ubicación', row.warehouseName], ['Responsable', row.supervisorName || row.stockKeeperName || '—'], ['Productos', formatNumber(row.itemCount)], ['Diferencia', formatNumber(row.difference)], ['Estado', formatStatus(row.status)]];
    if (view === 'losses') return [['Sucursal', row.branchName], ['Fecha', formatDate(row.date)], ['Ubicación', row.warehouseName], ['Unidades', formatNumber(row.lossUnits)], ...(canViewInventoryCost ? [['Monto', <ManagerMoney value={row.lossAmount} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : []), ['Motivo', formatAdjustmentReason(row.reason)]];
    if (view === 'movements') return [['Sucursal', row.branchName], ['Fecha', formatDate(row.date)], ['Ubicación', row.warehouse?.name], ['Tipo', formatMovementType(row.type)], ['Cantidad', formatNumber(row.quantity)], ['Saldo resultante', formatNumber(row.resultingQty)], ['Referencia', formatMovementReference(row.reference)]];
    if (view === 'assets') return [['Sucursal', row.branchName], ['Categoría', formatAssetCategory(row.category)], ['Estado', formatAssetStatus(row.status)], ...(canViewInventoryCost ? [['Costo', <ManagerMoney value={row.cost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : []), ['Ubicación', row.location || '—']];
    return [['Sucursal', row.branchName], ['Rubro', row.businessUnitName || '—'], ['Tipo', row.isCorporate ? 'Corporativo' : 'Bodega'], ['Stock visible', formatNumber(row.stockTotal)], ['Disponible', formatNumber(row.availableTotal)], ['Ubicaciones', (row.branches || []).map((branch: any) => branch.name).join(', ') || '—']];
  };
  return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader className="flex flex-wrap items-center justify-between gap-3"><CardTitle className="text-lg font-black uppercase italic tracking-tight">{viewLabels[view]}</CardTitle><div className="flex gap-2">{view === 'transfers' && onCreateTransfer && <Button type="button" className="rounded-xl" onClick={onCreateTransfer}><Plus className="mr-2 size-4" />Nueva transferencia</Button>}</div></CardHeader><CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{sourceRows.map((row: any) => {
    const transferStatus = String(row.status || '').toUpperCase();
    const canApproveRow = view === 'transfers' && canApproveTransfers && Boolean(onApproveTransfer) && ['PENDING', 'IN_TRANSIT', 'COMPLETED'].includes(transferStatus);
    const isApproving = String(approvingTransferId) === String(row.id);
    return <Card key={row.id} className="rounded-2xl border-border/60 bg-background/40"><CardContent className="space-y-3 p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-mono text-sm font-black text-primary">{getTitle(row)}</p><p className="text-xs text-muted-foreground">{row.branchName || row.sourceBranchName || row.businessUnitName || viewLabels[view]}</p></div>{row.status && <Badge variant="outline">{formatStatus(row.status)}</Badge>}</div><div className="space-y-2">{getValues(row).map(([label, value]) => <div key={label} className="flex items-start justify-between gap-3 border-b border-border/40 pb-1.5 text-xs last:border-0"><span className="text-muted-foreground">{label}</span><span className="min-w-0 break-words text-right font-semibold">{value || '—'}</span></div>)}</div>{view === 'brands' && <Select value={row.customerId || '__unassigned__'} onValueChange={(value) => onAssignBrandCustomer?.(String(row.id), value === '__unassigned__' ? null : value)} disabled={!onAssignBrandCustomer || assigningBrandId === String(row.id)}><SelectTrigger className="h-9 w-full rounded-lg text-xs" aria-label={`Cliente propietario de la marca ${row.name}`}><SelectValue placeholder="Sin propietario" /></SelectTrigger><SelectContent><SelectItem value="__unassigned__">Sin propietario</SelectItem>{customers.filter((customer) => customer.clientTenantId === row.branchId).map((customer) => <SelectItem key={customer.id} value={String(customer.id)}>{getCustomerDisplayName(customer)}{getCustomerPickerDescription(customer) ? ` · ${getCustomerPickerDescription(customer)}` : ''}</SelectItem>)}</SelectContent></Select>}{(view === 'transfers' && canApproveRow) && <Button type="button" size="sm" variant={transferStatus === 'COMPLETED' ? 'outline' : 'default'} className="w-full rounded-xl" disabled={Boolean(approvingTransferId)} onClick={() => onApproveTransfer?.(row)}>{isApproving ? 'Actualizando…' : transferStatus === 'COMPLETED' ? 'Sincronizar' : 'Aprobar'}</Button>}<Button variant="outline" size="sm" className="w-full rounded-xl" onClick={() => onDetail(row)}><Eye className="mr-1.5 size-4" />Detalle</Button></CardContent></Card>;
  })}</CardContent></Card>;
}

function BrandMappingsTable({ rows, customers = [], onAssignBrandCustomer, assigningBrandId }: { rows: any[]; customers?: Array<{ id: string; name: string; companyName?: string | null; contactName?: string | null; contacts?: Array<{ name?: string | null }>; code: string; clientTenantId: string }>; onAssignBrandCustomer?: (brandId: string, customerId: string | null) => void; assigningBrandId?: string }) {
  return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader><CardTitle className="flex items-center gap-2 text-lg font-black uppercase italic tracking-tight"><Tags className="size-5 text-primary" />Marcas y clientes propietarios</CardTitle><p className="text-sm text-muted-foreground">Cada marca puede tener un solo cliente propietario dentro de su tenant. Todos los productos asociados a la marca heredan esta asignación.</p></CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow><TableHead>Marca</TableHead><TableHead>Sucursal</TableHead><TableHead>Rubro</TableHead><TableHead>Productos</TableHead><TableHead>Disponible</TableHead><TableHead>Cliente propietario</TableHead><TableHead>Asignación</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.id} className="hover:bg-muted/25"><TableCell><div className="flex items-center gap-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Tags className="size-4" /></div><div><p className="font-bold">{row.name}</p><p className="font-mono text-[10px] text-muted-foreground">{row.normalizedName}</p></div></div></TableCell><TableCell><p className="font-medium">{row.branchName}</p><p className="text-xs text-muted-foreground">{row.branchId}</p></TableCell><TableCell>{row.businessUnitName || '—'}</TableCell><TableCell className="font-mono tabular-nums">{formatNumber(row.productCount)}</TableCell><TableCell className="font-mono font-bold tabular-nums text-success">{formatNumber(row.availableUnits)}</TableCell><TableCell>{row.customerName ? <Badge variant="secondary" className="max-w-56 truncate">{row.customerName}{row.customerContactName ? ` · ${row.customerContactName}` : ''} · {row.customerCode}</Badge> : <span className="text-sm text-muted-foreground">Sin propietario asignado</span>}</TableCell><TableCell><Select value={row.customerId || '__unassigned__'} onValueChange={(value) => onAssignBrandCustomer?.(String(row.id), value === '__unassigned__' ? null : value)} disabled={!onAssignBrandCustomer || assigningBrandId === String(row.id)}><SelectTrigger className="h-8 w-full min-w-[180px] max-w-[240px] rounded-lg text-xs" aria-label={`Cliente propietario de la marca ${row.name}`}><SelectValue placeholder="Sin propietario" /></SelectTrigger><SelectContent><SelectItem value="__unassigned__">Sin propietario</SelectItem>{customers.filter((customer) => customer.clientTenantId === row.branchId).map((customer) => <SelectItem key={customer.id} value={String(customer.id)}>{getCustomerDisplayName(customer)}{getCustomerPickerDescription(customer) ? ` · ${getCustomerPickerDescription(customer)}` : ''}</SelectItem>)}</SelectContent></Select></TableCell></TableRow>)}</TableBody></ResponsiveTable></CardContent></Card>;
}

function ProductCatalogTable({ view, rows, onDetail, canViewInventoryCost }: { view: 'products' | 'services'; rows: any[]; onDetail: (row: any) => void; canViewInventoryCost: boolean }) {
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const catalogRows = useMemo(() => consolidateProductRows(rows), [rows]);
  const isProductView = view === 'products';
  const columnCount = canViewInventoryCost ? 11 : 10;
  return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader><CardTitle className="text-lg font-black uppercase italic tracking-tight">{isProductView ? 'Catálogo por SKU · stock separado por ubicación' : 'Catálogo de servicios'}</CardTitle><p className="text-sm text-muted-foreground">Cada SKU aparece una sola vez; el detalle conserva la sucursal, bodega o almacén de cada existencia.</p></CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow><TableHead>Sucursales</TableHead><TableHead>Código / SKU</TableHead><TableHead>Producto / servicio</TableHead><TableHead>Marca</TableHead><TableHead>Categoría</TableHead><TableHead>Unidad</TableHead>{canViewInventoryCost && <TableHead>Costo</TableHead>}<TableHead>{isProductView ? 'Stock total' : 'Unidades'}</TableHead><TableHead>Disponible</TableHead><TableHead>Ubicaciones</TableHead><TableHead /></TableRow></TableHeader><TableBody>{catalogRows.map((row) => {
    const isExpanded = isProductView && expandedProductId === row.id;
    return <Fragment key={row.id}><TableRow tabIndex={0} role="button" aria-label={`${isExpanded ? 'Contraer' : 'Expandir'} ${row.name || 'producto'}`} aria-expanded={isProductView ? isExpanded : undefined} className={`cursor-pointer transition-colors hover:bg-muted/35 focus-visible:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50 ${isExpanded ? 'bg-primary/5' : ''}`} onClick={() => isProductView ? setExpandedProductId((current) => current === row.id ? null : row.id) : onDetail(row)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (isProductView) setExpandedProductId((current) => current === row.id ? null : row.id); else onDetail(row); } }}>
      <TableCell><p className="font-semibold">{row.branchCount || 0}</p><p className="max-w-64 whitespace-normal break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.branchNames?.join(' · ') || '—'}</p></TableCell><TableCell><span className="font-mono font-bold">{row.code}</span><p className="text-xs text-muted-foreground">SKU: {row.sku || row.code || '—'}</p></TableCell><TableCell><p className="font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">Identidad consolidada por SKU</p></TableCell><TableCell><p className="font-semibold">{row.brand || '—'}</p>{row.brandCustomerName && <p className="text-xs text-primary">{row.brandCustomerName}</p>}</TableCell><TableCell>{row.category}</TableCell><TableCell>{row.unit}</TableCell>{canViewInventoryCost && <TableCell><ManagerMoney value={row.costPrice} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} /></TableCell>}<TableCell>{isProductView ? formatNumber(row.branchStock) : '—'}</TableCell><TableCell className="font-bold text-success">{isProductView ? formatNumber(row.branchAvailable) : '—'}</TableCell><TableCell>{formatNumber(row.locationCount)}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" className="rounded-lg" onClick={(event) => { event.stopPropagation(); onDetail(row); }}><Eye className="mr-1.5 size-4" />Detalle</Button></TableCell>
    </TableRow>{isExpanded && <TableRow className="bg-muted/5"><TableCell colSpan={columnCount} className="p-0"><div id={`product-distribution-${row.id}`} className="border-y border-primary/10 bg-muted/5 px-4 py-4 sm:px-6"><ProductDistribution row={row} canViewInventoryCost={canViewInventoryCost} compact /></div></TableCell></TableRow>}</Fragment>;
  })}</TableBody></ResponsiveTable></CardContent></Card>;
}

function LegacyProductCatalogTable({ view, rows, onDetail, canViewInventoryCost }: { view: 'products' | 'services'; rows: any[]; onDetail: (row: any) => void; canViewInventoryCost: boolean }) {
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const catalogRows = useMemo(() => consolidateProductRows(rows), [rows]);
  const isProductView = view === 'products';
  const columnCount = canViewInventoryCost ? 10 : 9;
  const toggleProduct = (row: any) => setExpandedProductId((current) => current === row.id ? null : row.id);

  return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader><CardTitle className="text-lg font-black uppercase italic tracking-tight">{isProductView ? 'Catálogo por SKU · stock separado por ubicación' : 'Catálogo de servicios'}</CardTitle><p className="text-sm text-muted-foreground">Cada SKU aparece una sola vez; el detalle conserva la sucursal, bodega o almacén de cada existencia.</p></CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow><TableHead>Sucursales</TableHead><TableHead>Código / SKU</TableHead><TableHead>Producto / servicio</TableHead><TableHead>Categoría</TableHead><TableHead>Unidad</TableHead>{canViewInventoryCost && <TableHead>Costo</TableHead>}<TableHead>{isProductView ? 'Stock total' : 'Unidades'}</TableHead><TableHead>Disponible</TableHead><TableHead>Ubicaciones</TableHead><TableHead /></TableRow></TableHeader><TableBody>{catalogRows.map((row) => {
    const isExpanded = isProductView && expandedProductId === row.id;
    return <Fragment key={row.id}>
      <TableRow tabIndex={0} role="button" aria-label={`${isExpanded ? 'Contraer' : 'Expandir'} ${row.name || 'producto'}`} aria-expanded={isProductView ? isExpanded : undefined} className={`cursor-pointer transition-colors hover:bg-muted/35 focus-visible:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50 ${isExpanded ? 'bg-primary/5' : ''}`} onClick={() => isProductView ? toggleProduct(row) : onDetail(row)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (isProductView) toggleProduct(row); else onDetail(row); } }}>
        <TableCell><p className="font-semibold">{row.branchCount || 0}</p><p className="max-w-64 whitespace-normal break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.branchNames?.join(' · ') || '—'}</p></TableCell><TableCell><span className="font-mono font-bold">{row.code}</span><p className="text-xs text-muted-foreground">SKU: {row.sku || row.code || '—'}</p></TableCell><TableCell><p className="font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">Identidad consolidada por SKU</p></TableCell><TableCell>{row.category}</TableCell><TableCell>{row.unit}</TableCell>{canViewInventoryCost && <TableCell><ManagerMoney value={row.costPrice} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} /></TableCell>}<TableCell>{isProductView ? formatNumber(row.branchStock) : '—'}</TableCell><TableCell className="font-bold text-success">{isProductView ? formatNumber(row.branchAvailable) : '—'}</TableCell><TableCell>{formatNumber(row.locationCount)}</TableCell><TableCell className="text-right"><Button variant="ghost" size="sm" className="rounded-lg" onClick={(event) => { event.stopPropagation(); onDetail(row); }}><Eye className="mr-1.5 size-4" />Detalle</Button></TableCell>
      </TableRow>
      {isExpanded && <TableRow className="bg-muted/5"><TableCell colSpan={columnCount} className="p-0"><div id={`product-distribution-${row.id}`} className="border-y border-primary/10 bg-muted/5 px-4 py-4 sm:px-6"><ProductDistribution row={row} canViewInventoryCost={canViewInventoryCost} compact /></div></TableCell></TableRow>}
    </Fragment>;
  })}</TableBody></ResponsiveTable></CardContent></Card>;
}

function consolidateProductRows(rows: any[]) {
  const grouped = new Map<string, any>();
  rows.forEach((row, index) => {
    const identity = String(row.sku || row.code || row.productId || row.id || `product-${index}`).trim().toUpperCase();
    const current = grouped.get(identity) || { ...row, id: row.id || identity, locations: [], pricesByBranch: [], branchNames: [] };
    const sourceLocations = Array.isArray(row.locations) ? row.locations : [];
    current.locations = mergeLocationRows(current.locations, sourceLocations);
    current.pricesByBranch = mergeBranchPrices(current.pricesByBranch, Array.isArray(row.pricesByBranch) ? row.pricesByBranch : []);
    current.branchNames = uniqueStrings([
      ...current.branchNames,
      ...(Array.isArray(row.branchNames) ? row.branchNames : []),
    ]);
    grouped.set(identity, current);
  });

  return Array.from(grouped.values()).map((row) => {
    const hasLocations = row.locations.length > 0;
    const branchNames = row.branchNames.length ? row.branchNames : uniqueStrings(row.locations.map((location: any) => location.branchName));
    const branchStock = hasLocations ? row.locations.reduce((total: number, location: any) => total + Number(location.quantity || 0), 0) : Number(row.branchStock || 0);
    const branchAvailable = hasLocations ? row.locations.reduce((total: number, location: any) => total + locationAvailable(location), 0) : Number(row.branchAvailable || 0);
    return { ...row, branchNames, branchCount: branchNames.length || row.branchCount || 0, locationCount: row.locations.length || row.locationCount || 0, branchStock, branchAvailable };
  });
}

function mergeLocationRows(existingLocations: any[], incomingLocations: any[]) {
  const merged = new Map<string, any>();
  [...existingLocations, ...incomingLocations].forEach((location, index) => {
    const key = `${location.branchId || location.branchName || 'branch'}:${location.warehouseId || location.warehouseName || `location-${index}`}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...location, quantity: Number(location.quantity || 0), reserved: Number(location.reserved || 0), available: locationAvailable(location) });
      return;
    }
    current.quantity += Number(location.quantity || 0);
    current.reserved += Number(location.reserved || 0);
    current.available += locationAvailable(location);
  });
  return Array.from(merged.values());
}

function mergeBranchPrices(existingPrices: any[], incomingPrices: any[]) {
  const merged = new Map<string, any>();
  [...existingPrices, ...incomingPrices].forEach((price, index) => {
    const key = String(price.branchId || price.branchName || `branch-${index}`);
    if (!merged.has(key)) merged.set(key, price);
  });
  return Array.from(merged.values());
}

function uniqueStrings(values: unknown[]) {
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)));
}

function SimpleTable({ title, headers, rows, render, onDetail, preferenceKey }: { title: string; headers: string[]; rows: any[]; render: (row: any) => ReactNode[]; onDetail: (row: any) => void; preferenceKey: string }) {
  const hasBranchColumn = headers[0] === 'Sucursal';
  const columnPrefs = useManagerTableColumnPreferences(preferenceKey, headers.map((header) => ({ key: header, label: header })));
  return <Card className="rounded-3xl border-border/60 shadow-sm"><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle className="text-lg font-black uppercase italic tracking-tight">{title}</CardTitle>{columnPrefs.columnSettings}</CardHeader><CardContent className="p-0"><ResponsiveTable><TableHeader><TableRow>{columnPrefs.visibleColumns.map((column) => <TableHead key={column.key}>{column.label}</TableHead>)}<TableHead /></TableRow></TableHeader><TableBody>{rows.map((row) => { const cells = render(row); return <TableRow key={row.id}>{columnPrefs.visibleColumns.map((column) => { const index = headers.indexOf(column.label); const cell = cells[index]; return <TableCell key={`${row.id}-${column.key}`} className={cn('max-w-56', hasBranchColumn && index === 0 ? 'whitespace-normal' : 'truncate')}>{hasBranchColumn && index === 0 ? <ManagerBranchCell name={cell} /> : cell ?? '—'}</TableCell>; })}<TableCell className="text-right"><Button variant="ghost" size="sm" className="rounded-lg" onClick={() => onDetail(row)}><Eye className="mr-1.5 size-4" />Detalle</Button></TableCell></TableRow>; })}</TableBody></ResponsiveTable></CardContent></Card>;
}

function ResponsiveTable({ children }: { children: ReactNode }) { return <div className="sales-responsive-table overflow-x-auto"><Table className="min-w-[980px]">{children}</Table></div>; }
function FilterSelect({ label, value, onChange, options, disabled = false }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; disabled?: boolean }) { return <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-3 text-sm font-normal text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"><option value="">Todos</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>{label}</span><div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="date" value={value} onChange={(event) => onChange(event.target.value)} className="pl-9" /></div></label>; }
function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) { return <label className="min-w-0 space-y-1.5 text-xs font-bold text-muted-foreground"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground"><option value="">Seleccionar</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) { return <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Página {page} de {totalPages}</span><div className="flex gap-2"><Button variant="outline" size="sm" className="rounded-lg" disabled={page <= 1} onClick={() => onChange(page - 1)}>Anterior</Button><Button variant="outline" size="sm" className="rounded-lg" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Siguiente</Button></div></div>; }

function ProductDetailSheet({ row, canViewInventoryCost, groupId, onEnterBranch, enterableBranchIds, onClose }: { row: any | null; canViewInventoryCost: boolean; groupId: string; onEnterBranch?: (groupId: string, branchId: string) => Promise<void>; enterableBranchIds: Set<string>; onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<'general' | 'distribution'>('general');
  const locations = Array.isArray(row?.locations) ? row.locations : [];
  const branchTargets = resolveRecordBranchTargets(row);

  return <Sheet open={Boolean(row)} onOpenChange={(open) => !open && onClose()}>
    <SheetContent side="right" className="erp-detail-panel flex w-full min-w-0 flex-col gap-0 overflow-hidden border-l border-border/50 bg-background p-0">
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'general' | 'distribution')} className="flex min-h-0 flex-1 flex-col gap-0">
        <SheetHeader className="sticky top-0 z-10 space-y-3 border-b border-border/50 bg-background/95 px-6 py-5 backdrop-blur-md">
          <div className="flex items-start gap-4 pr-8">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-inner"><Package className="size-6" /></div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle className="truncate text-lg font-black uppercase tracking-tight text-foreground">{row?.name || 'Detalle del producto'}</SheetTitle>
                {row && <Badge variant="outline" className="text-[9px] font-black uppercase tracking-wider">Producto</Badge>}
              </div>
              <SheetDescription className="flex flex-wrap items-center gap-2 text-xs"><span className="font-mono font-bold">{row?.code || '—'}</span><span>·</span><span>SKU: {row?.sku || row?.code || '—'}</span><span>·</span><span className="font-semibold text-primary">{row?.branchNames?.join(' · ') || 'Sucursales del alcance'}</span></SheetDescription>
            </div>
          </div>
          <TabsList className="h-9 w-full justify-start overflow-x-auto rounded-xl border border-border/40 bg-muted/40 p-1 text-xs font-bold">
            <TabsTrigger value="general" className="gap-1.5 rounded-lg px-3 py-1 text-xs font-bold"><Package className="size-3.5" /> General</TabsTrigger>
            <TabsTrigger value="distribution" className="gap-1.5 rounded-lg px-3 py-1 text-xs font-bold"><Warehouse className="size-3.5" /> Distribución ({locations.length})</TabsTrigger>
          </TabsList>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1 overflow-hidden">
          <div className="space-y-5 p-6">
            <TabsContent value="general" className="mt-0 space-y-5 outline-none">
              <Card className="rounded-2xl border-primary/20 bg-primary/5 p-5 shadow-sm"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Código / SKU" value={`${row?.code || '—'} · ${row?.sku || row?.code || '—'}`} mono /><ProductDetailField label="Sucursales" value={row?.branchNames?.join(' · ') || row?.branchName || '—'} /><ProductDetailField label="Categoría" value={row?.category || '—'} /><ProductDetailField label="Unidad" value={row?.unit || '—'} /><ProductDetailField label="Stock total" value={formatNumber(row?.branchStock)} /><ProductDetailField label="Disponible total" value={formatNumber(row?.branchAvailable)} /></div></Card>
              <ProductDetailSection title="Identificación del producto"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Nombre" value={row?.name || '—'} /><ProductDetailField label="Ubicaciones" value={`${formatNumber(row?.locationCount || locations.length)} ubicación(es)`} /><ProductDetailField label="Sucursal(es) visibles" value={row?.branchNames?.join(' · ') || '—'} /><ProductDetailField label="Tipo" value={row?.type === 'SERVICE' ? 'Servicio' : 'Producto'} /></div></ProductDetailSection>
              {canViewInventoryCost && <ProductDetailSection title="Valoración"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Costo unitario" value={<ManagerMoney value={row?.costPrice} currency={row?.currency || 'NIO'} sourceExchangeRate={row?.exchangeRate} />} /><ProductDetailField label="Valor del stock" value={<ManagerMoney value={Number(row?.branchStock || 0) * Number(row?.costPrice || 0)} currency={row?.currency || 'NIO'} sourceExchangeRate={row?.exchangeRate} />} /></div></ProductDetailSection>}
            </TabsContent>
            <TabsContent value="distribution" className="mt-0 outline-none">{row && <ProductDistribution row={row} canViewInventoryCost={canViewInventoryCost} />}</TabsContent>
          </div>
        </ScrollArea>
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 bg-background/95 px-6 py-3 backdrop-blur-md"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Consulta de solo lectura</p><div className="flex flex-wrap items-center justify-end gap-2">{onEnterBranch && branchTargets.filter((branch) => enterableBranchIds.has(branch.id)).map((branch) => <Button key={branch.id} variant="outline" size="sm" onClick={() => { onClose(); void onEnterBranch(groupId, branch.id); }} className="gap-1.5 rounded-xl text-xs font-bold text-primary hover:text-primary"><Building2 className="size-3.5" /> {branchTargets.length === 1 ? 'Ir a su sucursal' : `Ir a ${branch.name}`} <ArrowUpRight className="size-3.5" /></Button>)}<Button variant="outline" size="sm" onClick={onClose} className="gap-1.5 rounded-xl text-xs font-bold">Cerrar <ChevronRight className="size-3" /></Button></div></div>
      </Tabs>
    </SheetContent>
  </Sheet>;
}

function ProductDetailSection({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="space-y-4 rounded-2xl border-border/60 bg-card p-5 shadow-sm"><h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground/80"><Package className="size-4 text-primary" />{title}</h3>{children}</Card>;
}

function ProductDetailField({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">{label}</p><p className={`mt-1 break-words text-sm font-semibold ${mono ? 'font-mono text-xs' : ''}`}>{value}</p></div>;
}

function DetailMetric({ label, value, tone = 'text-foreground' }: { label: string; value: ReactNode; tone?: string }) {
  return <div className="min-w-0 rounded-2xl border border-border/60 bg-muted/20 p-3"><p className="whitespace-normal break-words text-[9px] font-black uppercase leading-3 tracking-widest text-muted-foreground">{label}</p><p className={`mt-1 break-words text-lg font-black tabular-nums ${tone}`}>{value}</p></div>;
}

function ProductDistribution({ row, canViewInventoryCost, compact = false }: { row: any; canViewInventoryCost: boolean; compact?: boolean }) {
  const locations = Array.isArray(row.locations) ? row.locations : [];
  const prices = Array.isArray(row.pricesByBranch) ? row.pricesByBranch : [];
  const groups = groupLocationsByBranch(locations);
  const totalStock = Number(row.branchStock ?? locations.reduce((total: number, location: any) => total + Number(location.quantity || 0), 0));
  const totalAvailable = Number(row.branchAvailable ?? locations.reduce((total: number, location: any) => total + locationAvailable(location), 0));

  if (compact) return <ExpandedProductDistribution row={row} groups={groups} canViewInventoryCost={canViewInventoryCost} />;

  return <div className={compact ? 'space-y-0' : 'space-y-4'}>
    {!compact && <div className="rounded-2xl border border-border/60 bg-muted/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Distribución por sucursal</p>
          <p className="mt-1 text-sm text-muted-foreground">Cada ubicación conserva su existencia independiente.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="outline">{groups.length} sucursal(es)</Badge>
          <Badge variant="outline">{locations.length} ubicación(es)</Badge>
          <Badge className="border-success/20 bg-success/10 text-success">{formatNumber(totalAvailable)} disponibles</Badge>
        </div>
      </div>
    </div>}

    {locations.length === 0 ? <DetailList title="Desglose por sucursal y ubicación" rows={[]} /> : <div className="overflow-x-auto rounded-2xl border border-border/60">
      <Table className="min-w-[760px]">
        <TableHeader><TableRow className="bg-muted/30"><TableHead>Sucursal</TableHead><TableHead>Bodega / almacén</TableHead><TableHead className="text-right">Stock</TableHead><TableHead className="text-right">Disponible</TableHead><TableHead>Estado</TableHead></TableRow></TableHeader>
        <TableBody>
          {groups.map((group) => <Fragment key={group.key}>
            <TableRow className="bg-muted/15">
              <TableCell><p className="font-semibold">{group.locations.length}</p><p className="text-xs text-muted-foreground">{group.name}</p></TableCell>
              <TableCell className="text-xs text-muted-foreground">{group.locations.length === 1 ? '1 ubicación' : `${group.locations.length} ubicaciones`}</TableCell>
              <TableCell className="text-right font-black tabular-nums">{formatNumber(group.stock)}</TableCell>
              <TableCell className="text-right font-black tabular-nums text-success">{formatNumber(group.available)}</TableCell>
              <TableCell><DistributionStatus available={group.available} quantity={group.stock} /></TableCell>
            </TableRow>
            {group.locations.map((location: any, index: number) => <TableRow key={`${group.key}-${location.warehouseId || location.warehouseName || index}`} className="hover:bg-muted/20">
              <TableCell className="pl-10 text-xs text-muted-foreground"><span className="mr-2 text-border">└</span>{group.name}</TableCell>
              <TableCell><div className="flex items-center gap-2"><Warehouse className="size-3.5 text-muted-foreground" /><span className="font-medium">{location.warehouseName || 'Sin bodega'}</span>{location.isCorporate && <Badge variant="outline" className="text-[9px]">Corporativo</Badge>}</div></TableCell>
              <TableCell className="text-right font-mono tabular-nums">{formatNumber(location.quantity)}</TableCell>
              <TableCell className="text-right font-mono font-bold tabular-nums text-success">{formatNumber(locationAvailable(location))}</TableCell>
              <TableCell><DistributionStatus available={locationAvailable(location)} quantity={Number(location.quantity || 0)} /></TableCell>
            </TableRow>)}
          </Fragment>)}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/40 bg-muted/15 px-4 py-3 text-xs"><span className="font-bold">Total distribuido</span><span className="tabular-nums">{formatNumber(totalStock)} stock · <span className="font-bold text-success">{formatNumber(totalAvailable)} disponibles</span></span></div>
    </div>}

    {!compact && prices.length > 0 && <DetailList title="Precios por sucursal" rows={prices.map((price: any, index: number) => <span key={`${price.branchId || price.branchName || 'branch'}-${index}`}>{price.branchName || 'Sucursal'}: <ManagerMoney value={price.price} currency={price.currency || 'NIO'} sourceExchangeRate={price.exchangeRate} /></span>)} />}
    {!compact && canViewInventoryCost && <p className="text-[10px] text-muted-foreground">La distribución muestra existencias físicas por ubicación; los valores de costo permanecen en el resumen del producto.</p>}
  </div>;
}

function ExpandedProductDistribution({ row, groups, canViewInventoryCost }: { row: any; groups: Array<{ key: string; name: string; locations: any[]; stock: number; available: number }>; canViewInventoryCost: boolean }) {
  const locationRows = groups.flatMap((group) => group.locations.map((location: any, groupIndex: number) => ({ group, location, groupIndex })));
  const columnCount = canViewInventoryCost ? 9 : 8;

  return <div className="space-y-2">
    <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Distribución del producto por sucursal y ubicación</p>
    <div className="overflow-x-auto rounded-xl border border-border/60 bg-background/60">
      <Table className="min-w-[980px]">
        <TableHeader><TableRow className="bg-muted/30"><TableHead>Sucursales</TableHead><TableHead>Código / SKU</TableHead><TableHead>Producto / servicio</TableHead><TableHead>Categoría</TableHead><TableHead>Unidad</TableHead>{canViewInventoryCost && <TableHead>Costo</TableHead>}<TableHead>Stock total</TableHead><TableHead>Disponible</TableHead><TableHead>Ubicaciones</TableHead></TableRow></TableHeader>
        <TableBody>
          {locationRows.length === 0 ? <TableRow><TableCell colSpan={columnCount} className="py-6 text-center text-sm text-muted-foreground">Sin ubicaciones registradas.</TableCell></TableRow> : locationRows.map(({ group, location, groupIndex }, index) => <TableRow key={`${group.key}-${location.warehouseId || location.warehouseName || index}`} className="hover:bg-muted/20">
            {groupIndex === 0 && <TableCell rowSpan={group.locations.length} className="align-top"><p className="font-semibold">{group.locations.length}</p><p className="text-xs text-muted-foreground">{group.name}</p><p className="mt-1 text-[10px] text-muted-foreground">{group.locations.length === 1 ? '1 ubicación' : `${group.locations.length} ubicaciones`}</p></TableCell>}
            {index === 0 && <>
              <TableCell rowSpan={locationRows.length} className="align-top"><span className="font-mono font-bold">{row.code || '—'}</span><p className="text-xs text-muted-foreground">SKU: {row.sku || row.code || '—'}</p></TableCell>
              <TableCell rowSpan={locationRows.length} className="align-top"><p className="font-semibold">{row.name || 'Producto'}</p></TableCell>
              <TableCell rowSpan={locationRows.length} className="align-top">{row.category || '—'}</TableCell>
              <TableCell rowSpan={locationRows.length} className="align-top">{row.unit || '—'}</TableCell>
              {canViewInventoryCost && <TableCell rowSpan={locationRows.length} className="align-top"><ManagerMoney value={row.costPrice} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} /></TableCell>}
            </>}
            <TableCell className="font-mono tabular-nums">{formatNumber(location.quantity)}</TableCell>
            <TableCell className="font-mono font-bold tabular-nums text-success">{formatNumber(locationAvailable(location))}</TableCell>
            <TableCell className="font-medium"><div className="flex items-center gap-2"><Warehouse className="size-3.5 text-muted-foreground" /><span>{location.warehouseName || 'Sin bodega'}</span>{location.isCorporate && <Badge variant="outline" className="text-[9px]">Corporativo</Badge>}</div></TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
  </div>;
}

function groupLocationsByBranch(locations: any[]) {
  const groups = new Map<string, { key: string; name: string; locations: any[]; stock: number; available: number }>();
  locations.forEach((location, index) => {
    const key = String(location.branchId || location.branchName || `branch-${index}`);
    const current = groups.get(key) || { key, name: location.branchName || 'Sin sucursal', locations: [] as any[], stock: 0, available: 0 };
    current.locations.push(location);
    current.stock += Number(location.quantity || 0);
    current.available += locationAvailable(location);
    groups.set(key, current);
  });
  return Array.from(groups.values());
}

function locationAvailable(location: any) {
  return Number(location.available ?? location.quantity ?? 0);
}

function DistributionStatus({ available, quantity }: { available: number; quantity: number }) {
  const status = available > 0
    ? { label: 'Disponible', className: 'border-success/20 bg-success/10 text-success' }
    : quantity > 0
      ? { label: 'Reservado', className: 'border-warning/20 bg-warning/10 text-warning' }
      : { label: 'Sin stock', className: 'border-destructive/20 bg-destructive/10 text-destructive' };
  return <Badge variant="outline" className={`text-[9px] font-black uppercase tracking-wider ${status.className}`}>{status.label}</Badge>;
}
function InventoryDetailSheet({ view, row, canViewInventoryCost, groupId, onEnterBranch, enterableBranchIds, onClose }: { view: ManagerInventoryView; row: any | null; canViewInventoryCost: boolean; groupId: string; onEnterBranch?: (groupId: string, branchId: string) => Promise<void>; enterableBranchIds: Set<string>; onClose: () => void }) {
  const recordBranchId = resolveRecordBranchId(row);
  const detailPanelClassName = ['adjustments', 'losses', 'services', 'assets'].includes(view) ? 'erp-detail-panel erp-detail-panel--wide' : 'erp-detail-panel';
  const title = view === 'movements'
    ? row?.product?.name || 'Movimiento de inventario'
    : row?.name || row?.number || row?.code || viewLabels[view];
  const descriptor = view === 'movements'
    ? [row?.product?.code, row?.branchName, row?.warehouse?.name || row?.warehouseName].filter(Boolean).join(' · ')
    : view === 'transfers' || view === 'adjustments'
    ? `${formatDate(row?.date)} · ${formatStatus(row?.status)}`
    : [row?.code, row?.sku || row?.product?.code, row?.branchName, row?.warehouseName].filter(Boolean).join(' · ');

  return <Sheet open={Boolean(row)} onOpenChange={(open) => !open && onClose()}>
    <SheetContent side="right" className={`${detailPanelClassName} flex w-full min-w-0 flex-col gap-0 overflow-hidden border-l border-border/50 bg-background p-0`}>
      <SheetHeader className="sticky top-0 z-10 space-y-0 border-b border-border/50 bg-background/95 px-4 py-4 pr-12 backdrop-blur-md sm:px-6 sm:py-5">
        <div className="flex items-start gap-4 pr-8">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-inner">{createElement(viewIcon(view), { className: 'size-6' })}</div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <SheetTitle className="truncate text-lg font-black uppercase tracking-tight text-foreground">{title}</SheetTitle>
              {row && <Badge variant="outline" className="text-[9px] font-black uppercase tracking-wider">{viewLabels[view]}</Badge>}
            </div>
            <SheetDescription className="flex flex-wrap items-center gap-2 text-xs"><span className="font-mono font-bold">{descriptor || 'Consulta de inventario'}</span></SheetDescription>
          </div>
        </div>
      </SheetHeader>
      <ScrollArea className="min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 space-y-5 p-4 sm:p-6">
          {row && <InventoryDetailContent view={view} row={row} canViewInventoryCost={canViewInventoryCost} />}
        </div>
      </ScrollArea>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 bg-background/95 px-6 py-3 backdrop-blur-md"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Consulta de solo lectura</p><div className="flex flex-wrap items-center justify-end gap-2">{onEnterBranch && recordBranchId && enterableBranchIds.has(recordBranchId) && <Button variant="outline" size="sm" onClick={() => { onClose(); void onEnterBranch(groupId, recordBranchId); }} className="gap-1.5 rounded-xl text-xs font-bold text-primary hover:text-primary"><Building2 className="size-3.5" /> Ir a su sucursal <ArrowUpRight className="size-3.5" /></Button>}<Button variant="outline" size="sm" onClick={onClose} className="gap-1.5 rounded-xl text-xs font-bold">Cerrar <ChevronRight className="size-3" /></Button></div></div>
    </SheetContent>
  </Sheet>;
}

function LossDetailContent({ row, canViewInventoryCost }: { row: any; canViewInventoryCost: boolean }) {
  const items = Array.isArray(row.items) ? row.items : [];
  const totalUnits = items.reduce((sum: number, item: any) => sum + Number(item.lossUnits ?? Math.abs(Math.min(Number(item.difference || 0), 0))), 0);
  const sourceExchangeRate = row.exchangeRate || items[0]?.exchangeRate;

  return <>
    <Card className="rounded-2xl border-destructive/20 bg-destructive/5 p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive"><TrendingDown className="size-5" /></div>
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-destructive">Pérdida registrada</p>
            <p className="mt-1 text-2xl font-black tabular-nums tracking-tight text-destructive">-{formatNumber(totalUnits)}</p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Unidades afectadas</p>
          </div>
        </div>
        <Badge className="shrink-0 bg-success/10 text-[10px] font-black uppercase tracking-widest text-success">{formatStatus(row.status)}</Badge>
      </div>
    </Card>

    <InfoGrid items={[
      ['Ajuste', row.number || '—'],
      ['Fecha', formatDate(row.date)],
      ['Rubro', row.businessUnitName || '—'],
      ['Sucursal', row.branchName || '—'],
      ['Almacén / bodega', row.warehouseName || '—'],
      ['Motivo', formatAdjustmentReason(row.reason)],
      ['Estado', formatAdjustmentStatus(row.status)],
      ['Aprobado por', formatApproverName(row.approvedBy || row.approvedByName)],
      ['Fecha de aprobación', formatDate(row.approvedAt)],
      ['Unidades perdidas', formatNumber(totalUnits)],
      ...(canViewInventoryCost ? [['Monto de pérdida', <ManagerMoney value={row.lossAmount} currency={row.currency || 'NIO'} sourceExchangeRate={sourceExchangeRate} />] as [string, ReactNode]] : []),
    ]} />

    {row.notes && <Card className="rounded-2xl border-border/60 p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas</p><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{row.notes}</p></Card>}

    <ProductDetailSection title="Productos afectados">
      <div className="space-y-3 md:hidden">
        {items.length === 0 && <p className="rounded-xl border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">Sin artículos registrados.</p>}
        {items.map((item: any, index: number) => {
          const itemDifference = Number(item.difference || 0);
          return <div key={item.id || item.productId || `loss-${index}`} className="rounded-xl border border-border/60 bg-muted/10 p-3">
            <div className="flex items-start justify-between gap-3 border-b border-border/50 pb-3"><div className="min-w-0"><p className="break-words text-xs font-semibold leading-4">{item.productName || 'Producto'}</p><p className="mt-1 break-words font-mono text-[10px] leading-3 text-muted-foreground">{item.productCode || '—'}{item.variantName ? ` · ${item.variantName}` : ''}</p></div><Badge variant="outline" className="max-w-[8rem] whitespace-normal text-center text-[9px]">{formatAdjustmentReason(item.reason || row.reason)}</Badge></div>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3"><DetailMetric label="Existencia actual" value={formatNumber(item.currentStock)} /><DetailMetric label="Existencia real" value={formatNumber(item.actualStock)} /><DetailMetric label="Diferencia" value={formatNumber(itemDifference)} tone="text-destructive" />{canViewInventoryCost && <><DetailMetric label="Costo unitario" value={<ManagerMoney value={item.unitCost ?? item.baseCost} currency={item.currency || row.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} />} tone="text-info" /><DetailMetric label="Impacto" value={<span className="text-destructive">-<ManagerMoney value={item.lossAmount} currency={item.currency || row.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} /></span>} tone="text-destructive" /></>}</div>
          </div>;
        })}
      </div>
      <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-border/60 md:block">
        <Table className="w-full table-fixed text-xs">
          <TableHeader><TableRow><TableHead className={canViewInventoryCost ? 'w-[25%] whitespace-normal break-words px-2 text-[10px]' : 'w-[34%] whitespace-normal break-words px-2 text-[10px]'}>Producto</TableHead><TableHead className="w-[14%] whitespace-normal break-words px-2 text-[10px]">Existencia actual</TableHead><TableHead className="w-[14%] whitespace-normal break-words px-2 text-[10px]">Existencia real</TableHead><TableHead className="w-[12%] whitespace-normal break-words px-2 text-[10px]">Diferencia</TableHead><TableHead className={canViewInventoryCost ? 'w-[15%] whitespace-normal break-words px-2 text-[10px]' : 'w-[26%] whitespace-normal break-words px-2 text-[10px]'}>Motivo</TableHead>{canViewInventoryCost && <><TableHead className="w-[10%] whitespace-normal break-words px-2 text-[10px]">Costo unitario</TableHead><TableHead className="w-[10%] whitespace-normal break-words px-2 text-[10px]">Impacto</TableHead></>}</TableRow></TableHeader>
          <TableBody>{items.length === 0 ? <TableRow><TableCell colSpan={canViewInventoryCost ? 7 : 5} className="py-8 text-center text-xs text-muted-foreground">Sin artículos registrados.</TableCell></TableRow> : items.map((item: any) => <TableRow key={item.id}>
            <TableCell className="min-w-0 whitespace-normal break-words px-2 align-top"><p className="break-words font-semibold leading-4">{item.productName || 'Producto'}</p><p className="break-words text-[10px] leading-3 text-muted-foreground">{item.productCode || '—'}{item.variantName ? ` · ${item.variantName}` : ''}</p></TableCell>
            <TableCell className="whitespace-nowrap px-2 align-top tabular-nums">{formatNumber(item.currentStock)}</TableCell><TableCell className="whitespace-nowrap px-2 align-top tabular-nums">{formatNumber(item.actualStock)}</TableCell><TableCell className="whitespace-nowrap px-2 align-top font-bold tabular-nums text-destructive">{formatNumber(item.difference)}</TableCell><TableCell className="min-w-0 whitespace-normal break-words px-2 align-top"><Badge variant="outline" className="max-w-full whitespace-normal break-words text-center text-[10px]">{formatAdjustmentReason(item.reason || row.reason)}</Badge></TableCell>
            {canViewInventoryCost && <><TableCell className="whitespace-normal break-words px-2 align-top tabular-nums"><ManagerMoney value={item.unitCost ?? item.baseCost} currency={item.currency || row.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} /></TableCell><TableCell className="whitespace-normal break-words px-2 align-top font-bold tabular-nums text-destructive">-<ManagerMoney value={item.lossAmount} currency={item.currency || row.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} /></TableCell></>}
          </TableRow>)}</TableBody>
        </Table>
      </div>
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{items.length} {items.length === 1 ? 'producto afectado' : 'productos afectados'}</p>
    </ProductDetailSection>
  </>;
}

function ServiceDetailContent({ row, canViewInventoryCost }: { row: any; canViewInventoryCost: boolean }) {
  const locations = Array.isArray(row.locations) ? row.locations : [];
  const prices = Array.isArray(row.pricesByBranch) ? row.pricesByBranch : [];
  const branches = row.branchNames?.length ? row.branchNames : uniqueStrings(locations.map((location: any) => location.branchName));
  const primaryPrice = prices[0];
  const isActive = row.isActive !== false;

  return <>
    <Card className="rounded-2xl border-info/20 bg-info/5 p-4 shadow-sm sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Wrench className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-words text-lg font-black leading-tight">{row.name || 'Servicio'}</p>
            <Badge variant="outline" className="shrink-0 border-info/20 bg-info/5 text-[10px] font-black uppercase tracking-wider text-info">Servicio</Badge>
          </div>
          <p className="mt-1 break-words font-mono text-xs text-muted-foreground">{row.code || '—'}{row.sku ? ` · SKU: ${row.sku}` : ''}</p>
        </div>
      </div>
      <div className="mt-5 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
        <DetailMetric label="Estado" value={isActive ? 'Activo' : 'Inactivo'} tone={isActive ? 'text-success' : 'text-muted-foreground'} />
        <DetailMetric label="Categoría" value={row.category || 'Sin categoría'} />
        <DetailMetric label="Sucursales" value={formatNumber(row.branchCount || branches.length)} tone="text-info" />
        <DetailMetric label="Precio base" value={primaryPrice ? <ManagerMoney value={primaryPrice.price} currency={primaryPrice.currency || 'NIO'} sourceExchangeRate={primaryPrice.exchangeRate} /> : '—'} tone="text-info" />
      </div>
    </Card>

    <ProductDetailSection title="Información del servicio">
      <InfoGrid items={[
        ['Código', row.code || '—'],
        ['SKU', row.sku || row.code || '—'],
        ['Categoría', row.category || 'Sin categoría'],
        ['Unidad de medida', row.unit || 'unidad'],
        ['Estado', isActive ? 'Activo' : 'Inactivo'],
        ['Sucursales', branches.join(' · ') || '—'],
        ...(canViewInventoryCost ? [['Costo unitario', <ManagerMoney value={row.costPrice} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : []),
      ]} />
    </ProductDetailSection>

    <ProductDetailSection title="Disponibilidad por ubicación">
      {locations.length === 0 ? <div className="rounded-xl border border-dashed border-border/70 bg-muted/10 px-4 py-5 text-sm leading-6 text-muted-foreground">Este servicio no maneja existencias físicas por bodega o almacén.</div> : <>
        <div className="space-y-3 md:hidden">{locations.map((location: any, index: number) => <div key={`${location.branchId || location.branchName}-${location.warehouseId || index}`} className="rounded-xl border border-border/60 bg-muted/10 p-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{location.warehouseName || 'Ubicación'}</p><p className="mt-1 break-words text-xs text-muted-foreground">{location.branchName || 'Sucursal'} · {location.scopeType === 'BUSINESS_UNIT' ? 'Almacén corporativo' : 'Bodega de sucursal'}</p></div><div className="mt-3 grid grid-cols-2 gap-3"><DetailMetric label="Existencia" value={formatNumber(location.quantity)} /><DetailMetric label="Disponible" value={formatNumber(location.available)} tone="text-success" /></div></div>)}</div>
        <div className="hidden overflow-hidden rounded-xl border border-border/60 md:block"><Table className="w-full table-fixed text-xs"><TableHeader><TableRow><TableHead className="w-[32%]">Sucursal</TableHead><TableHead className="w-[38%]">Bodega / almacén</TableHead><TableHead className="w-[15%] text-right">Existencia</TableHead><TableHead className="w-[15%] text-right">Disponible</TableHead></TableRow></TableHeader><TableBody>{locations.map((location: any, index: number) => <TableRow key={`${location.branchId || location.branchName}-${location.warehouseId || index}`}><TableCell className="whitespace-normal break-words align-top">{location.branchName || 'Sucursal'}</TableCell><TableCell className="whitespace-normal break-words align-top">{location.warehouseName || 'Ubicación'}</TableCell><TableCell className="text-right align-top tabular-nums">{formatNumber(location.quantity)}</TableCell><TableCell className="text-right align-top font-bold tabular-nums text-success">{formatNumber(location.available)}</TableCell></TableRow>)}</TableBody></Table></div>
      </>}
    </ProductDetailSection>

    <ProductDetailSection title="Precios por sucursal">
      {prices.length === 0 ? <p className="text-sm text-muted-foreground">Sin precios configurados.</p> : <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">{prices.map((price: any, index: number) => <div key={`${price.branchId || price.branchName || 'branch'}-${index}`} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/10 px-4 py-3"><span className="min-w-0 break-words text-sm font-semibold">{price.branchName || 'Sucursal'}</span><span className="shrink-0 font-black tabular-nums text-info"><ManagerMoney value={price.price} currency={price.currency || 'NIO'} sourceExchangeRate={price.exchangeRate} /></span></div>)}</div>}
    </ProductDetailSection>
  </>;
}

function AssetDetailContent({ row, canViewInventoryCost }: { row: any; canViewInventoryCost: boolean }) {
  const status = String(row.status || 'AVAILABLE').toUpperCase();
  const statusTone = status === 'AVAILABLE' ? 'text-success' : status === 'ASSIGNED' ? 'text-info' : status === 'IN_REPAIR' ? 'text-warning' : 'text-destructive';

  return <>
    <Card className="rounded-2xl border-warning/20 bg-warning/5 p-4 shadow-sm sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-warning/10 text-warning"><Landmark className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-words text-lg font-black leading-tight">{row.name || 'Activo'}</p>
            <Badge variant="outline" className={`shrink-0 text-[10px] font-black uppercase tracking-wider ${statusTone}`}>{formatAssetStatus(status)}</Badge>
          </div>
          <p className="mt-1 break-words font-mono text-xs text-muted-foreground">{row.code || 'Código no disponible'}</p>
        </div>
      </div>
      <div className="mt-5 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
        <DetailMetric label="Estado" value={formatAssetStatus(status)} tone={statusTone} />
        <DetailMetric label="Categoría" value={formatAssetCategory(row.category)} />
        <DetailMetric label="Sucursal" value={row.branchName || '—'} />
        {canViewInventoryCost ? <DetailMetric label="Costo" value={<ManagerMoney value={row.cost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />} tone="text-info" /> : <DetailMetric label="Adquisición" value={formatDateOnly(row.acquisitionDate)} />}
      </div>
    </Card>

    <ProductDetailSection title="Identificación del activo">
      <InfoGrid items={[
        ['Código', row.code || '—'],
        ['Categoría', formatAssetCategory(row.category)],
        ['Marca', row.brand || '—'],
        ['Modelo', row.model || '—'],
        ['Número de serie', row.serialNumber || '—'],
        ['Estado', formatAssetStatus(status)],
        ['Fecha de adquisición', formatDateOnly(row.acquisitionDate)],
        ...(canViewInventoryCost ? [['Costo de adquisición', <ManagerMoney value={row.cost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : []),
      ]} />
    </ProductDetailSection>

    <ProductDetailSection title="Ubicación y asignación">
      <InfoGrid items={[
        ['Sucursal', row.branchName || '—'],
        ['Rubro', row.businessUnitName || '—'],
        ['Ubicación física', row.location || 'Sin ubicación registrada'],
      ]} />
    </ProductDetailSection>

    {row.observations && <Card className="rounded-2xl border-border/60 p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Observaciones</p><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{row.observations}</p></Card>}
  </>;
}

function InventoryDetailContent({ view, row, canViewInventoryCost }: { view: ManagerInventoryView; row: any; canViewInventoryCost: boolean }) {
  const branches = Array.isArray(row.branches) ? row.branches : [];

  if (view === 'branchInventory' || view === 'corporateInventory') return <>
    <Card className="rounded-2xl border-primary/20 bg-primary/5 p-5 shadow-sm"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Producto" value={row.name || '—'} /><ProductDetailField label="Código / SKU" value={`${row.code || '—'} · ${row.sku || row.code || '—'}`} mono /><ProductDetailField label="Sucursal" value={row.branchName || 'Almacén corporativo'} /><ProductDetailField label="Bodega / almacén" value={row.warehouseName || '—'} /><ProductDetailField label="Stock" value={formatNumber(row.quantity)} /><ProductDetailField label="Disponible" value={formatNumber(row.available)} /></div></Card>
    <ProductDetailSection title="Existencia de la ubicación"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Reservado" value={formatNumber(row.reserved)} /><ProductDetailField label="Stock mínimo" value={formatNumber(row.minStock)} /><ProductDetailField label="Tipo de ubicación" value={row.inventoryScope === 'CORPORATE_WAREHOUSE' ? 'Almacén corporativo' : 'Bodega de sucursal'} /><ProductDetailField label="Rubro" value={row.businessUnitName || '—'} /></div></ProductDetailSection>
  </>;

  if (view === 'services') return <ServiceDetailContent row={row} canViewInventoryCost={canViewInventoryCost} />;

  if (view === 'assets') return <AssetDetailContent row={row} canViewInventoryCost={canViewInventoryCost} />;

  if (view === 'warehouses') return <>
    <Card className="rounded-2xl border-primary/20 bg-primary/5 p-5 shadow-sm"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Almacén / bodega" value={row.name || '—'} /><ProductDetailField label="Tipo de ubicación" value={row.isCorporate ? 'Almacén corporativo' : 'Bodega de sucursal'} /><ProductDetailField label="Rubro" value={row.businessUnitName || '—'} /><ProductDetailField label="Ubicación física" value={row.location || '—'} /></div></Card>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><DetailMetric label="Stock visible" value={formatNumber(row.stockTotal)} /><DetailMetric label="Disponible" value={formatNumber(row.availableTotal)} tone="text-success" /><DetailMetric label="Reservado" value={formatNumber(row.reservedTotal)} tone="text-warning" /><DetailMetric label="Líneas" value={formatNumber(row.inventoryLines)} tone="text-primary" /></div>
    <ProductDetailSection title="Cobertura de sucursales"><div className="space-y-3"><p className="text-sm text-muted-foreground">{row.isCorporate ? 'Sucursales autorizadas para abastecerse desde este almacén.' : 'Sucursal propietaria de esta bodega.'}</p><div className="flex flex-wrap gap-2">{branches.length ? branches.map((branch: any) => <Badge key={branch.id} variant="secondary" className="rounded-lg px-3 py-1.5 text-xs font-bold"><Building2 className="mr-1.5 size-3.5" />{branch.name}</Badge>) : <span className="text-sm text-muted-foreground">Sin sucursales vinculadas.</span>}</div></div></ProductDetailSection>
    <ProductDetailSection title="Capacidad operativa"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Líneas de inventario" value={formatNumber(row.inventoryLines)} /><ProductDetailField label="Unidades ubicadas" value={formatNumber(row.stockTotal)} /><ProductDetailField label="Unidades disponibles" value={formatNumber(row.availableTotal)} /><ProductDetailField label="Unidades reservadas" value={formatNumber(row.reservedTotal)} /></div></ProductDetailSection>
  </>;

  if (view === 'adjustments') return <>
    <InfoGrid items={[["Fecha", formatDate(row.date)], ["Rubro", row.businessUnitName || '—'], ["Sucursal", row.branchName || '—'], ["Almacén / bodega", row.warehouseName || '—'], ["Motivo", row.reason ? formatAdjustmentReason(row.reason) : '—'], ["Estado", formatAdjustmentStatus(row.status)], ["Aprobado por", formatApproverName(row.approvedBy || row.approvedByName)], ["Fecha de aprobación", formatDate(row.approvedAt)], ["Variación", formatNumber(row.differenceUnits)], ...(canViewInventoryCost ? [["Impacto", <ManagerMoney value={row.impactAmount} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : [])]} />
    {row.notes && <Card className="rounded-2xl border-border/60 p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas</p><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{row.notes}</p></Card>}
    <div className="min-w-0 rounded-2xl border border-border/60"><Table className={canViewInventoryCost ? 'min-w-[980px]' : 'min-w-[680px]'}><TableHeader><TableRow><TableHead>Producto</TableHead><TableHead>Existencia actual</TableHead><TableHead>Existencia real</TableHead><TableHead>Diferencia</TableHead><TableHead>Motivo</TableHead>{canViewInventoryCost && <><TableHead>Costo unitario</TableHead><TableHead>Impacto</TableHead></>}</TableRow></TableHeader><TableBody>{(Array.isArray(row.items) ? row.items : []).map((item: any) => <TableRow key={item.id}><TableCell><p className="break-words font-semibold">{item.productName || 'Producto'}</p><p className="break-words text-xs text-muted-foreground">{item.productCode || '—'}{item.variantName ? ` · ${item.variantName}` : ''}</p></TableCell><TableCell>{formatNumber(item.currentStock)}</TableCell><TableCell>{formatNumber(item.actualStock)}</TableCell><TableCell className={item.difference < 0 ? 'font-bold text-destructive' : item.difference > 0 ? 'font-bold text-success' : ''}>{item.difference > 0 ? '+' : ''}{formatNumber(item.difference)}</TableCell><TableCell><Badge variant="outline" className="whitespace-normal text-[10px]">{formatAdjustmentReason(item.reason || (item.difference > 0 ? 'SURPLUS' : item.difference < 0 ? 'SHORTAGE' : ''))}</Badge></TableCell>{canViewInventoryCost && <><TableCell><ManagerMoney value={item.unitCost ?? item.baseCost} currency={item.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} /></TableCell><TableCell><ManagerMoney value={item.impactAmount} currency={item.currency || 'NIO'} sourceExchangeRate={item.exchangeRate} /></TableCell></>}</TableRow>)}</TableBody></Table></div>
  </>;

  if (view === 'transfers') return <TransferDetailContent row={row} />;

  if (view === 'audits') {
    const auditItems = Array.isArray(row.items) ? row.items : [];
    return <>
      <InfoGrid items={[["Acta", row.number], ["Fecha", formatDate(row.auditDate)], ["Sucursal", row.branchName], ["Ubicación", row.warehouseName], ["Estado", formatStatus(row.status)], ["Responsable", row.supervisorName || row.stockKeeperName || '—'], ["Productos", formatNumber(row.itemCount)], ["Diferencia", formatNumber(row.difference)]]} />
      <ProductDetailSection title="Productos inspeccionados">
        <div className="space-y-3 sm:hidden">
          {auditItems.map((item: any, index: number) => {
            const auditItem = normalizeAuditItem(item);
            return <div key={item.id || item.productId || `${auditItem.code}-${index}`} className="rounded-xl border border-border/60 bg-muted/10 p-3">
              <div className="flex items-start justify-between gap-3 border-b border-border/50 pb-3"><div className="min-w-0"><p className="break-words font-semibold leading-4">{auditItem.name}</p>{auditItem.variantName && <p className="mt-1 text-[10px] leading-3 text-muted-foreground">{auditItem.variantName}</p>}</div><span className="shrink-0 font-mono text-[10px] font-bold text-muted-foreground">{auditItem.code}</span></div>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3"><AuditValue label="Stock sistema original" value={formatNumber(auditItem.originalStock)} /><AuditValue label="Contado" value={formatNumber(auditItem.countedStock)} /><AuditValue label="Diferencia" value={`${auditItem.difference > 0 ? '+' : ''}${formatNumber(auditItem.difference)}`} tone={auditItem.difference < 0 ? 'text-destructive' : auditItem.difference > 0 ? 'text-success' : undefined} /><AuditValue label="Stock final" value={auditItem.finalStock === null || auditItem.finalStock === undefined ? '—' : formatNumber(auditItem.finalStock)} /></div>
            </div>;
          })}
        </div>
        <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-border/60 sm:block">
          <Table className="w-full table-fixed text-xs">
            <TableHeader><TableRow><TableHead className="h-auto w-[16%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Código</TableHead><TableHead className="h-auto w-[29%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Producto</TableHead><TableHead className="h-auto w-[20%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Stock sistema original</TableHead><TableHead className="h-auto w-[12%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Contado</TableHead><TableHead className="h-auto w-[12%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Diferencia</TableHead><TableHead className="h-auto w-[11%] whitespace-normal break-words px-2 py-2 text-[10px] leading-3">Stock final</TableHead></TableRow></TableHeader>
            <TableBody>{auditItems.map((item: any, index: number) => {
              const auditItem = normalizeAuditItem(item);
              return <TableRow key={item.id || item.productId || `${item.code || 'producto'}-${index}`}>
                <TableCell className="whitespace-normal break-words px-2 py-2 align-top font-mono text-[10px] font-bold leading-3">{auditItem.code}</TableCell>
                <TableCell className="whitespace-normal break-words px-2 py-2 align-top"><p className="font-semibold leading-4">{auditItem.name}</p>{auditItem.variantName && <p className="mt-1 text-[10px] leading-3 text-muted-foreground">{auditItem.variantName}</p>}</TableCell>
                <TableCell className="whitespace-normal break-words px-2 py-2 align-top tabular-nums">{formatNumber(auditItem.originalStock)}</TableCell>
                <TableCell className="whitespace-normal break-words px-2 py-2 align-top tabular-nums">{formatNumber(auditItem.countedStock)}</TableCell>
                <TableCell className={`whitespace-normal break-words px-2 py-2 align-top tabular-nums ${auditItem.difference < 0 ? 'font-bold text-destructive' : auditItem.difference > 0 ? 'font-bold text-success' : 'font-semibold'}`}>{auditItem.difference > 0 ? '+' : ''}{formatNumber(auditItem.difference)}</TableCell>
                <TableCell className="whitespace-normal break-words px-2 py-2 align-top tabular-nums">{auditItem.finalStock === null || auditItem.finalStock === undefined ? '—' : formatNumber(auditItem.finalStock)}</TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
        </div>
      </ProductDetailSection>
      {row.notes && <Card className="rounded-2xl border-border/60 p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas</p><p className="mt-2 break-words text-sm leading-6 text-muted-foreground">{row.notes}</p></Card>}
    </>;
  }

  if (view === 'losses') return <LossDetailContent row={row} canViewInventoryCost={canViewInventoryCost} />;

  if (view === 'movements') {
    const product = row.product || {};
    return <>
      <Card className="rounded-2xl border-primary/20 bg-primary/5 p-5 shadow-sm"><div className="flex items-start gap-3"><div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Package className="size-5" /></div><div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Producto movimentado</p><p className="mt-1 break-words text-base font-black">{product.name || 'Producto'}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{product.code || 'Código no disponible'}</p></div><Badge variant="outline" className="shrink-0 text-[9px] font-black uppercase tracking-wider">{formatMovementType(row.type)}</Badge></div></Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><DetailMetric label="Existencia anterior" value={formatNumber(row.previousQty)} tone="text-muted-foreground" /><DetailMetric label="Cantidad movida" value={formatNumber(row.quantity)} tone={row.type === 'OUT' ? 'text-destructive' : 'text-success'} /><DetailMetric label="Saldo resultante" value={formatNumber(row.resultingQty)} tone="text-primary" />{canViewInventoryCost ? <DetailMetric label="Costo unitario" value={<ManagerMoney value={row.unitCost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />} tone="text-info" /> : <DetailMetric label="Estado" value="Registrado" tone="text-success" />}</div>
      <ProductDetailSection title="Ubicación y contexto"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Fecha" value={formatDate(row.date)} /><ProductDetailField label="Sucursal" value={row.branchName || '—'} /><ProductDetailField label="Rubro" value={row.businessUnitName || '—'} /><ProductDetailField label="Bodega / almacén" value={row.warehouse?.name || row.warehouseName || '—'} /><ProductDetailField label="Tipo de ubicación" value={row.warehouse?.scopeType === 'BUSINESS_UNIT' ? 'Almacén corporativo' : 'Bodega de sucursal'} /></div></ProductDetailSection>
      <ProductDetailSection title="Trazabilidad"><div className="space-y-3"><ProductDetailField label="Referencia operativa" value={formatMovementReference(row.reference)} /><p className="text-xs leading-5 text-muted-foreground">Este registro refleja el cambio aplicado al saldo de inventario en la ubicación seleccionada.</p></div></ProductDetailSection>
    </>;
  }

  return <InfoGrid items={[["Código", row.code || row.id], ["Activo", row.name], ["Categoría", row.category], ["Sucursal", row.branchName], ["Estado", formatStatus(row.status)], ...(canViewInventoryCost ? [["Costo", <ManagerMoney value={row.cost} currency={row.currency || 'NIO'} sourceExchangeRate={row.exchangeRate} />] as [string, ReactNode]] : []), ["Ubicación", row.location || row.warehouseName || '—']]} />;
}

function TransferDetailContent({ row }: { row: any }) {
  const items = Array.isArray(row.items) ? row.items : [];
  const transferUnits = Number(row.units || items.reduce((total: number, item: any) => total + Number(item.quantity || 0), 0));
  return <>
    <Card className="rounded-2xl border-primary/20 bg-primary/5 p-5 shadow-sm"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><ProductDetailField label="Número" value={row.number || '—'} mono /><ProductDetailField label="Fecha" value={formatDate(row.date)} /><ProductDetailField label="Estado" value={formatStatus(row.status)} /><ProductDetailField label="Sucursal de origen" value={row.sourceBranchName || '—'} /><ProductDetailField label="Productos" value={formatNumber(row.itemCount)} /><ProductDetailField label="Unidades" value={formatNumber(transferUnits)} /><ProductDetailField label="Aprobado por" value={formatApproverName(row.approvedBy || row.approvedByName)} /><ProductDetailField label="Fecha de aprobación" value={formatDate(row.approvedAt)} /></div></Card>
    <ProductDetailSection title="Ruta de la transferencia"><div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1fr]"><TransferEndpoint label="Salida" endpoint={row.from} delta={-transferUnits} /><div className="flex items-center justify-center gap-2 rounded-full border border-border/60 bg-muted/20 px-3 py-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><span className="hidden sm:inline">Transferencia</span><ArrowRight className="size-4 rotate-90 text-primary sm:rotate-0" /></div><TransferEndpoint label="Entrada" endpoint={row.to} delta={transferUnits} /></div></ProductDetailSection>
    <DetailList title="Productos transferidos" rows={items.map((item: any) => `${item.code || item.productCode || 'Producto'} · ${item.name || 'Producto'} · ${formatNumber(item.quantity)} unidades`)} />
  </>;
}

function TransferEndpoint({ label, endpoint, delta }: { label: string; endpoint?: any; delta: number }) {
  const isEntry = delta >= 0;
  return <div className={`rounded-2xl border p-4 shadow-sm ${isEntry ? 'border-success/20 bg-success/5' : 'border-destructive/20 bg-destructive/5'}`}><div className="flex items-start justify-between gap-3"><div><p className={`text-[10px] font-black uppercase tracking-widest ${isEntry ? 'text-success' : 'text-destructive'}`}>{label}</p><p className="mt-1 font-semibold">{endpoint?.name || '—'}</p></div><Badge variant="outline" className={`shrink-0 text-sm font-black tabular-nums ${isEntry ? 'border-success/30 text-success' : 'border-destructive/30 text-destructive'}`}>{delta > 0 ? '+' : ''}{formatNumber(delta)}</Badge></div><p className="mt-2 text-xs text-muted-foreground">{endpoint?.scopeType === 'BRANCH' ? 'Bodega de sucursal' : endpoint?.scopeType === 'BUSINESS_UNIT' ? 'Almacén corporativo' : 'Ubicación no especificada'}</p><p className={`mt-1 text-[10px] font-bold uppercase tracking-wider ${isEntry ? 'text-success' : 'text-destructive'}`}>{isEntry ? 'Unidades que ingresan' : 'Unidades que salen'}</p></div>;
}

function formatAdjustmentStatus(value: unknown) {
  return ({ DRAFT: 'Borrador', SENT: 'Enviado', APPROVED: 'Aprobado', REJECTED: 'Rechazado', CANCELLED: 'Cancelado' } as Record<string, string>)[String(value || '').toUpperCase()] || managerStatusLabel(value);
}

function formatAdjustmentReason(value: unknown) {
  return ({ DISCREPANCY: 'Diferencia de inventario', DAMAGE: 'Daño', EXPIRATION: 'Vencimiento', THEFT: 'Pérdida / robo', OTHER: 'Otro', SURPLUS: 'Sobrante', SHRINKAGE: 'Merma', SHORTAGE: 'Faltante', LOSS: 'Pérdida', DETERIORATION: 'Deterioro', MIXED: 'Ajuste mixto' } as Record<string, string>)[String(value || '').toUpperCase()] || String(value || 'Sin motivo');
}

function resolveRecordBranchTargets(row: any | null) {
  const candidates: Array<{ id: string; name: string }> = [];
  const directBranchId = row?.branchId || row?.clientTenantId;
  if (directBranchId) candidates.push({ id: String(directBranchId), name: String(row?.branchName || 'Sucursal') });
  if (Array.isArray(row?.branches)) row.branches.forEach((branch: any) => { if (branch?.id) candidates.push({ id: String(branch.id), name: String(branch.name || 'Sucursal') }); });
  if (Array.isArray(row?.locations)) row.locations.forEach((location: any) => { if (location?.branchId) candidates.push({ id: String(location.branchId), name: String(location.branchName || 'Sucursal') }); });

  const unique = new Map<string, { id: string; name: string }>();
  candidates.forEach((candidate) => { if (!unique.has(candidate.id)) unique.set(candidate.id, candidate); });
  return Array.from(unique.values());
}

function resolveRecordBranchId(row: any | null) {
  const directBranchId = row?.branchId || row?.clientTenantId;
  if (directBranchId) return String(directBranchId);
  const targets = resolveRecordBranchTargets(row);
  return targets.length === 1 ? targets[0].id : '';
}

function AuditValue({ label, value, tone = 'text-foreground' }: { label: string; value: string; tone?: string }) {
  return <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">{label}</p><p className={`mt-1 break-words text-sm font-bold tabular-nums ${tone}`}>{value}</p></div>;
}

function InfoGrid({ items }: { items: Array<[string, ReactNode]> }) { return <div className="grid min-w-0 grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(([label, value]) => <div key={label} className="min-w-0"><p className="whitespace-normal break-words text-[10px] font-black uppercase leading-3 tracking-widest text-muted-foreground">{label}</p><div className="mt-1 whitespace-normal break-words text-sm font-semibold leading-5">{value ?? '—'}</div></div>)}</div>; }
function DetailList({ title, rows }: { title: string; rows: ReactNode[] }) { return <div className="rounded-2xl border border-border/60 p-4"><p className="text-xs font-black uppercase tracking-widest text-muted-foreground">{title}</p><div className="mt-3 space-y-2">{rows.length ? rows.map((row, index) => <div key={index} className="rounded-xl bg-muted/30 px-3 py-2 text-sm">{row}</div>) : <p className="text-sm text-muted-foreground">Sin información.</p>}</div></div>; }
function warehousesForBranch(warehouses: WarehouseOption[], branchId: string) { return warehouses.filter((warehouse) => warehouse.clientTenantId === branchId || warehouse.authorizedBranchIds?.includes(branchId)); }
function exportRow(view: ManagerInventoryView, row: any, canViewInventoryCost: boolean) { if (view === 'branchInventory' || view === 'corporateInventory') return { Sucursal: row.branchName || 'Sucursal no identificada', Alcance: view === 'branchInventory' ? 'Mi sucursal' : 'Almacén corporativo', Código: row.code, Producto: row.name, SKU: row.sku, Ubicación: row.warehouseName, Stock: row.quantity, Reservado: row.reserved, Disponible: row.available }; if (view === 'products' || view === 'services') return { Sucursales: row.branchNames?.join(', ') || row.branchName || 'Sucursal no identificada', Código: row.code, SKU: row.sku || row.code, Nombre: row.name, Categoría: row.category, Unidad: row.unit, ...(canViewInventoryCost ? { Costo: row.costPrice } : {}), 'Stock total': row.branchStock, 'Disponible total': row.branchAvailable, Ubicaciones: row.locationCount, Desglose: row.locations.map((location: any) => `${location.branchName} / ${location.warehouseName}: ${location.quantity}`).join(' | ') }; if (view === 'warehouses') return { Sucursales: row.branches.map((branch: any) => branch.name).join(', ') || 'Sucursal no identificada', Nombre: row.name, Rubro: row.businessUnitName, Tipo: row.isCorporate ? 'Corporativo' : 'Bodega de sucursal', Ubicación: row.location, 'Stock visible': row.stockTotal, Disponible: row.availableTotal }; if (view === 'transfers') return { 'Sucursal de origen': row.sourceBranchName || 'Sucursal no identificada', Número: row.number, Fecha: formatDate(row.date), Origen: row.from?.name, Destino: row.to?.name, Estado: formatStatus(row.status), Productos: row.itemCount, Unidades: row.units }; if (view === 'audits') return { Sucursal: row.branchName || 'Sucursal no identificada', Acta: row.number, Fecha: formatDate(row.auditDate), Ubicación: row.warehouseName, Estado: formatStatus(row.status), Productos: row.itemCount, Diferencia: row.difference }; if (view === 'losses') return { Sucursal: row.branchName || 'Sucursal no identificada', Ajuste: row.number, Fecha: formatDate(row.date), Ubicación: row.warehouseName, Unidades: row.lossUnits, ...(canViewInventoryCost ? { Monto: row.lossAmount } : {}), Motivo: formatAdjustmentReason(row.reason) }; if (view === 'movements') return { Sucursal: row.branchName || 'Sucursal no identificada', Fecha: formatDate(row.date), Código: row.product?.code, Producto: row.product?.name, Ubicación: row.warehouse?.name, Tipo: formatMovementType(row.type), Cantidad: row.quantity, Saldo: row.resultingQty, Referencia: formatMovementReference(row.reference) }; return { Sucursal: row.branchName || 'Sucursal no identificada', Código: row.code, Activo: row.name, Categoría: row.category, Estado: formatStatus(row.status), ...(canViewInventoryCost ? { Costo: row.cost } : {}), Ubicación: row.location };
}
