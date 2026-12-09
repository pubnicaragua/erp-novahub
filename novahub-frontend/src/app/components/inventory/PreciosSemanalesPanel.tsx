import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { DateField } from '../ui/DateField';
import { NativeSelect, ErrorState } from '../organizacion/OrgBits';
import { errorMessage } from '../organizacion/organizacion.utils';
import { useAuth } from '../../contexts/AuthContext';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { invalidateTenantQueries, useTenantQuery } from '../../hooks/useTenantQuery';
import { suppliersService } from '../../services/compras.service';
import { FUEL_FAMILY_LABEL, FUEL_ORIGIN_LABEL, fuelWeeklyPricesService, type FuelFamily, type FuelOrigin } from '../../services/fuel-weekly-prices.service';

const day = (value: string) => value.split('-').reverse().join('/');

/** Costo final por galón de cada semana, por producto, origen y proveedor. Solo para empresas con las funciones de DINICO. */
export function PreciosSemanalesPanel() {
  const enabled = useEnabledTenantFeatures().has('SALES_DINICO_CASH_FORMS');
  return enabled ? <Panel /> : null;
}

function Panel() {
  const { canPerform } = useAuth();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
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
        <Button type="button" variant="outline" onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver y registrar precios'}</Button>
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
              <Input type="number" min="0" step="0.0001" placeholder="Costo C$/gal" value={draft.unitCost} onChange={(event) => setDraft({ ...draft, unitCost: event.target.value })} className="h-9" />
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
              <table className="w-full text-xs">
                <thead className="bg-muted/50"><tr>{['Producto', 'Origen', 'Proveedor', 'Del', 'Al', 'Costo C$/gal', ''].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
                <tbody>
                  {prices.data.map((row) => (
                    <tr key={row.id} className={`border-t border-border/40 ${row.isActive ? '' : 'opacity-50'}`}>
                      <td className="px-3 py-2">{FUEL_FAMILY_LABEL[row.family]}</td><td className="px-3 py-2">{FUEL_ORIGIN_LABEL[row.origin]}</td><td className="px-3 py-2">{row.supplierName}</td>
                      <td className="px-3 py-2">{day(row.validFrom)}</td><td className="px-3 py-2">{day(row.validTo)}</td><td className="px-3 py-2 font-bold tabular-nums">{row.unitCost.toLocaleString('es-NI', { minimumFractionDigits: 4 })}</td>
                      <td className="px-3 py-2">{canEdit && <Button type="button" size="sm" variant="outline" onClick={() => void toggle(row.id, row.isActive)}>{row.isActive ? 'Desactivar' : 'Activar'}</Button>}</td>
                    </tr>
                  ))}
                  {!prices.data.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Todavía no hay precios semanales.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
