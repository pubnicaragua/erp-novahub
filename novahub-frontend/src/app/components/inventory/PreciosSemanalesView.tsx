import { Table } from "@/app/components/ui/table";
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { Badge } from '../ui/badge';
import { DateField } from '../ui/DateField';
import { NativeSelect, ErrorState } from '../organizacion/OrgBits';
import { errorMessage } from '../organizacion/organizacion.utils';
import { useAuth } from '../../contexts/AuthContext';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { invalidateTenantQueries, useTenantQuery } from '../../hooks/useTenantQuery';
import { suppliersService } from '../../services/compras.service';
import { COSTING_STATUS_LABEL, FUEL_FAMILY_LABEL, FUEL_ORIGIN_LABEL, fuelCostingService, fuelWeeklyPricesService, type CostingStatus, type FuelFamily, type FuelOrigin } from '../../services/fuel-weekly-prices.service';
import { formatCurrencyAmount, formatQuantityNumber } from '../../utils/currency';

const day = (value: string) => value.split('-').reverse().join('/');

/** Costo final por galón de cada semana, por producto, origen y proveedor. Solo para empresas con las funciones de DINICO. */
export function useWeeklyPricesEnabled() {
  return useEnabledTenantFeatures().has('SALES_DINICO_CASH_FORMS');
}

export function PreciosSemanalesView() {
  return <><Panel /><CostingSection /></>;
}

function Panel() {
  const { canPerform } = useAuth();
  const client = useQueryClient();
  const open = true;
  const [filters, setFilters] = useState({ family: '', origin: '', supplierId: '' });
  const [draft, setDraft] = useState({ family: 'DIESEL' as FuelFamily, origin: 'MANAGUA_RACK' as FuelOrigin, supplierId: '', validFrom: '', validTo: '', unitCost: '' });
  const [saving, setSaving] = useState(false);
  const prices = useTenantQuery(['fuel-weekly-prices', filters.family, filters.origin, filters.supplierId], (signal) => fuelWeeklyPricesService.list({ ...filters, includeInactive: true }, signal), { enabled: open });
  const suppliers = useTenantQuery(['fuel-weekly-prices-suppliers'], (signal) => suppliersService.getAllLookup({}, signal), { enabled: open });
  const canEdit = canPerform('INVENTORY_MOVEMENTS', 'edit');
  const refresh = async () => { await invalidateTenantQueries(client); await prices.refetch(); };

  const add = async () => {
    setSaving(true);
    try {
      await fuelWeeklyPricesService.create({ ...draft, unitCost: Number(draft.unitCost) });
      toast.success('Precio semanal guardado');
      setDraft({ ...draft, validFrom: '', validTo: '', unitCost: '' });
      await refresh();
    } catch (error) { toast.error(errorMessage(error)); } finally { setSaving(false); }
  };
  const toggle = async (id: string, isActive: boolean) => {
    try { await fuelWeeklyPricesService.update(id, { isActive: !isActive }); await refresh(); } catch (error) { toast.error(errorMessage(error)); }
  };

  return (
    <section className="mb-4 min-w-0 rounded-2xl border border-border/60 bg-card p-4" data-testid="weekly-prices-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-black"><CalendarRange className="size-4" aria-hidden="true" />Precios semanales</h2>
          <p className="text-xs text-muted-foreground">Costo final por galón de gasolina, diésel y bunker (con sus variantes), según el origen y el proveedor, para un rango de fechas.</p>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          {canEdit && (
            <div className="grid gap-2 rounded-xl border border-border/60 p-3 md:grid-cols-6">
              <NativeSelect value={draft.family} onChange={(event) => setDraft({ ...draft, family: event.target.value as FuelFamily })} className="h-9">{Object.entries(FUEL_FAMILY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
              <NativeSelect value={draft.origin} onChange={(event) => setDraft({ ...draft, origin: event.target.value as FuelOrigin })} className="h-9">{Object.entries(FUEL_ORIGIN_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
              <NativeSelect value={draft.supplierId} onChange={(event) => setDraft({ ...draft, supplierId: event.target.value })} className="h-9"><option value="">Proveedor…</option>{(suppliers.data || []).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</NativeSelect>
              <DateField value={draft.validFrom} onChange={(validFrom) => setDraft({ ...draft, validFrom })} maxDate={draft.validTo || undefined} className="h-9" placeholder="Desde" title="Desde" />
              <DateField value={draft.validTo} onChange={(validTo) => setDraft({ ...draft, validTo })} minDate={draft.validFrom || undefined} className="h-9" placeholder="Hasta" title="Hasta" />
              <Input type="number" min="0" step="0.0001" placeholder="Costo C$/gal" value={draft.unitCost} onChange={(event) => setDraft({ ...draft, unitCost: event.target.value })} className="h-9"  currencyPrecision/>
              <div className="md:col-span-6"><Button type="button" onClick={() => void add()} disabled={saving || !draft.supplierId || !draft.validFrom || !draft.validTo || !draft.unitCost}>{saving ? 'Guardando…' : 'Agregar precio de la semana'}</Button></div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <NativeSelect value={filters.family} onChange={(event) => setFilters({ ...filters, family: event.target.value })} className="h-9 w-52"><option value="">Todos los productos</option>{Object.entries(FUEL_FAMILY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
            <NativeSelect value={filters.origin} onChange={(event) => setFilters({ ...filters, origin: event.target.value })} className="h-9 w-44"><option value="">Todos los orígenes</option>{Object.entries(FUEL_ORIGIN_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
            <NativeSelect value={filters.supplierId} onChange={(event) => setFilters({ ...filters, supplierId: event.target.value })} className="h-9 w-56"><option value="">Todos los proveedores</option>{(suppliers.data || []).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</NativeSelect>
          </div>
          {prices.isLoading && <Skeleton className="h-24 w-full" />}
          {prices.error && <ErrorState message={errorMessage(prices.error)} onRetry={() => void prices.refetch()} />}
          {prices.data && (
            <div className="max-w-full overflow-x-auto rounded-xl border border-border/60">
              <Table bare responsiveCards={false} copyableCells={false} className="w-full text-xs">
                <thead className="bg-muted/50"><tr>{['Producto', 'Origen', 'Proveedor', 'Del', 'Al', 'Costo C$/gal', ''].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
                <tbody>
                  {prices.data.map((row) => (
                    <tr key={row.id} className={`border-t border-border/40 ${row.isActive ? '' : 'opacity-50'}`}>
                      <td className="px-3 py-2">{FUEL_FAMILY_LABEL[row.family]}</td><td className="px-3 py-2">{FUEL_ORIGIN_LABEL[row.origin]}</td><td className="px-3 py-2">{row.supplierName}</td>
                      <td className="px-3 py-2">{day(row.validFrom)}</td><td className="px-3 py-2">{day(row.validTo)}</td><td className="px-3 py-2 font-bold tabular-nums">{formatCurrencyAmount(row.unitCost, 'NIO')}</td>
                      <td className="px-3 py-2">{canEdit && <Button type="button" size="sm" variant="outline" onClick={() => void toggle(row.id, row.isActive)}>{row.isActive ? 'Desactivar' : 'Activar'}</Button>}</td>
                    </tr>
                  ))}
                  {!prices.data.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Todavía no hay precios semanales.</td></tr>}
                </tbody>
              </Table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const STATUS_TONE: Record<CostingStatus, string> = {
  COSTED: 'border-emerald-500/40 text-emerald-700', PENDING: 'border-amber-500/50 text-amber-700',
  NO_PRICE: 'border-rose-500/40 text-rose-700', NO_LINK: 'border-rose-500/40 text-rose-700', BLOCKED: 'border-slate-400/60 text-slate-600',
};
const monday = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const todayKey = () => new Date().toISOString().slice(0, 10);

/** Costo semanal aplicado de una vez a todas las compras y ventas del rango; nada se corrige una por una. */
function CostingSection() {
  const { canPerform } = useAuth();
  const client = useQueryClient();
  const [range, setRange] = useState({ from: monday(), to: todayKey() });
  const [filter, setFilter] = useState({ kind: '', status: '', search: '' });
  const [applying, setApplying] = useState(false);
  const [report, setReport] = useState<{ applied: number; failed: Array<{ document: string; product: string; reason: string }>; remaining: number } | null>(null);
  const result = useTenantQuery(['fuel-costing', range.from, range.to], (signal) => fuelCostingService.get({ ...range, status: 'ALL', kind: 'ALL' }, signal), { enabled: Boolean(range.from && range.to && range.from <= range.to) });
  const canEdit = canPerform('INVENTORY_MOVEMENTS', 'edit');
  const rows = (result.data?.rows || []).filter((row) => (!filter.kind || row.kind === filter.kind) && (!filter.status || row.status === filter.status)
    && (!filter.search || [row.document, row.product, row.supplierName, row.bolt, row.supplierInvoice].some((value) => String(value || '').toLowerCase().includes(filter.search.toLowerCase()))));
  const summary = result.data?.summary;

  const apply = async () => {
    setApplying(true);
    try {
      const outcome = await fuelCostingService.apply({ ...range });
      setReport(outcome);
      toast[outcome.failed.length ? 'info' : 'success'](`Costo semanal aplicado a ${outcome.applied} movimiento${outcome.applied === 1 ? '' : 's'}${outcome.failed.length ? `; ${outcome.failed.length} no se pudieron ajustar` : ''}.`);
      await invalidateTenantQueries(client); await result.refetch();
    } catch (error) { toast.error(errorMessage(error)); } finally { setApplying(false); }
  };

  return (
    <section className="min-w-0 rounded-2xl border border-border/60 bg-card p-4" data-testid="weekly-costing">
      <h2 className="text-base font-black">Aplicar el costo semanal</h2>
      <p className="text-xs text-muted-foreground">Compras (recepciones) y ventas (facturas) de gasolina, diésel y bunker del rango. La venta toma proveedor y origen de la compra amarrada por el BOLT de su remisión.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold">Desde<DateField value={range.from} onChange={(from) => setRange({ ...range, from })} maxDate={range.to || undefined} className="mt-1 h-9 w-44" /></label>
        <label className="text-xs font-semibold">Hasta<DateField value={range.to} onChange={(to) => setRange({ ...range, to })} minDate={range.from || undefined} className="mt-1 h-9 w-44" /></label>
        {canEdit && <Button type="button" onClick={() => void apply()} disabled={applying || !summary?.pending}>{applying ? 'Aplicando…' : `Aplicar a ${formatQuantityNumber(summary?.pending ?? 0)} pendiente${summary?.pending === 1 ? '' : 's'}`}</Button>}
      </div>
      {summary && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {([['Compras', summary.purchases, ''], ['Ventas', summary.sales, ''], ['Pendientes de costo', summary.pending, 'PENDING'], ['Con costo semanal', summary.costed, 'COSTED'], ['Sin precio o vínculo', summary.noPrice + summary.noLink, 'NO_PRICE'], ['No ajustables', summary.blocked, 'BLOCKED']] as const).map(([label, value, status]) => (
            <button key={label} type="button" onClick={() => setFilter({ ...filter, status: status === 'NO_PRICE' ? (filter.status === 'NO_PRICE' ? 'NO_LINK' : 'NO_PRICE') : status })}
              className="rounded-xl border border-border/60 p-3 text-left hover:bg-muted/50"><p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-black tabular-nums">{value}</p></button>
          ))}
        </div>
      )}
      {report && report.failed.length > 0 && (
        <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <p className="font-bold">No se pudieron ajustar {report.failed.length}:</p>
          <ul className="mt-1 list-disc pl-5">{report.failed.slice(0, 12).map((item, index) => <li key={index}>{item.document} · {item.product}: {item.reason}</li>)}</ul>
          {report.remaining > 0 && <p className="mt-1">Quedan {report.remaining} más; vuelva a aplicar.</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <NativeSelect value={filter.kind} onChange={(event) => setFilter({ ...filter, kind: event.target.value })} className="h-9 w-44"><option value="">Compras y ventas</option><option value="PURCHASE">Solo compras</option><option value="SALE">Solo ventas</option></NativeSelect>
        <NativeSelect value={filter.status} onChange={(event) => setFilter({ ...filter, status: event.target.value })} className="h-9 w-56"><option value="">Todos los estados</option>{Object.entries(COSTING_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
        <Input value={filter.search} onChange={(event) => setFilter({ ...filter, search: event.target.value })} placeholder="Buscar documento, BOLT, proveedor…" className="h-9 w-64" />
      </div>
      {result.isLoading && <Skeleton className="mt-3 h-24 w-full" />}
      {result.error && <ErrorState message={errorMessage(result.error)} onRetry={() => void result.refetch()} />}
      {result.data && (
        <div className="mt-3 max-w-full overflow-x-auto rounded-xl border border-border/60">
          <Table bare responsiveCards={false} copyableCells={false} className="w-full text-xs">
            <thead className="bg-muted/50"><tr>{['Fecha', 'Tipo', 'Documento', 'Producto', 'Proveedor', 'Origen', 'BOLT', 'Fact. proveedor', 'Galones', 'Costo actual', 'Costo semanal', 'Estado'].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border/40">
                  <td className="px-3 py-2">{row.date.split('-').reverse().join('/')}</td><td className="px-3 py-2">{row.kind === 'PURCHASE' ? 'Compra' : 'Venta'}</td><td className="px-3 py-2 font-bold">{row.document}</td>
                  <td className="px-3 py-2">{row.product}</td><td className="px-3 py-2">{row.supplierName || '—'}</td><td className="px-3 py-2">{row.origin ? FUEL_ORIGIN_LABEL[row.origin] : '—'}</td>
                  <td className="px-3 py-2 font-mono">{row.bolt || '—'}</td><td className="px-3 py-2">{row.supplierInvoice || '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{formatQuantityNumber(row.quantity, true)}</td><td className="px-3 py-2 tabular-nums">{formatCurrencyAmount(row.unitCost, 'NIO')}</td>
                  <td className="px-3 py-2 tabular-nums font-bold">{row.weeklyCost === null ? '—' : formatCurrencyAmount(row.weeklyCost, 'NIO')}</td>
                  <td className="px-3 py-2"><Badge variant="outline" className={`text-[10px] ${STATUS_TONE[row.status]}`} title={row.note || undefined}>{COSTING_STATUS_LABEL[row.status]}</Badge></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={12} className="px-3 py-6 text-center text-muted-foreground">No hay compras ni ventas de combustible con esos filtros.</td></tr>}
            </tbody>
          </Table>
        </div>
      )}
    </section>
  );
}
