import { Table } from "@/app/components/ui/table";
import { formatQuantityNumber } from '../../utils/currency';
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { DateField } from '../ui/DateField';
import { ErrorState, Field } from '../organizacion/OrgBits';
import { errorMessage } from '../organizacion/organizacion.utils';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { orderEntryReportService, type OrderEntryRow } from '../../services/order-entry-report.service';
import { createReportWorkbook } from '../../utils/reportWorkbook';
import { buildDatedDownloadFileName } from '../../utils/exportFileNames';

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const day = (value: string) => String(value).slice(0, 10).split('-').reverse().join('/');
const kindLabel = (kind: string) => (kind === 'VENTA' ? 'Orden de venta' : 'Orden de compra');
const daysText = (row: OrderEntryRow) => row.orderDays.map((item) => `${day(item.day)}${item.count > 1 ? ` (${item.count})` : ''}`).join(', ');

/** Cuántas órdenes de venta y de compra ingresa cada usuario por día y a qué días corresponden. */
export function OrderEntryReport() {
  const { canPerform } = useAuth();
  return canPerform('SALES_ORDERS', 'view') ? <OrderEntryPanel /> : null;
}

function OrderEntryPanel() {
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(today));
  const [user, setUser] = useState('');
  const [kind, setKind] = useState('');
  const report = useTenantQuery(['order-entry-report', from, to], (signal) => orderEntryReportService.report({ from, to }, signal));
  const users = useMemo(() => [...new Set((report.data?.rows || []).map((row) => row.user))].sort(), [report.data]);
  const rows = useMemo(() => (report.data?.rows || []).filter((row) => (!user || row.user === user) && (!kind || row.kind === kind)), [report.data, user, kind]);
  const detail = useMemo(() => (report.data?.detail || []).filter((row) => (!user || row.user === user) && (!kind || row.kind === kind)), [report.data, user, kind]);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const earlier = rows.reduce((sum, row) => sum + row.ordersFromEarlierDays, 0);

  const exportExcel = () => createReportWorkbook({
    fileName: buildDatedDownloadFileName(['ordenes_ingresadas_por_dia'], 'xlsx'),
    sheets: [
      { name: 'Resumen', rows: rows.map((row) => ({ 'Día que se ingresó': day(row.entryDay), Usuario: row.user, Tipo: kindLabel(row.kind), 'Órdenes ingresadas': row.count, 'De días anteriores': row.ordersFromEarlierDays, 'Días a los que corresponden': daysText(row) })) },
      { name: 'Detalle', rows: detail.map((row) => ({ 'Día que se ingresó': day(row.entryDay), Usuario: row.user, Tipo: kindLabel(row.kind), Orden: row.number, 'Fecha de la orden': day(row.orderDay), Estado: row.status, Total: row.total })) },
    ],
    filters: { Desde: from, Hasta: to, ...(user ? { Usuario: user } : {}), ...(kind ? { Tipo: kindLabel(kind) } : {}) },
  });

  return (
    <section className="mb-6 min-w-0 max-w-full space-y-3 rounded-2xl border border-border/60 bg-card p-4" data-testid="order-entry-report">
      <div>
        <h2 className="text-base font-black">Órdenes ingresadas por día</h2>
        <p className="text-xs text-muted-foreground">Cuántas órdenes de venta y de compra ingresó cada usuario en cada día, y a qué fechas corresponden esas órdenes. «De días anteriores» cuenta las que se ingresaron después de su fecha.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde" htmlFor="oe-from"><DateField value={from} onChange={setFrom} maxDate={to || undefined} className="h-10 w-[170px]" placeholder="Desde" title="Desde" /></Field>
        <Field label="Hasta" htmlFor="oe-to"><DateField value={to} onChange={setTo} minDate={from || undefined} className="h-10 w-[170px]" placeholder="Hasta" title="Hasta" /></Field>
        <Field label="Usuario" htmlFor="oe-user">
          <select id="oe-user" value={user} onChange={(event) => setUser(event.target.value)} className="h-10 w-56 rounded-md border border-input bg-background px-3 text-sm">
            <option value="">Todos</option>
            {users.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </Field>
        <Field label="Tipo" htmlFor="oe-kind">
          <select id="oe-kind" value={kind} onChange={(event) => setKind(event.target.value)} className="h-10 w-48 rounded-md border border-input bg-background px-3 text-sm">
            <option value="">Ventas y compras</option>
            <option value="VENTA">Órdenes de venta</option>
            <option value="COMPRA">Órdenes de compra</option>
          </select>
        </Field>
        <div className="ml-auto"><Button type="button" variant="outline" onClick={exportExcel} disabled={!rows.length}><Download className="size-4" aria-hidden="true" /> Excel</Button></div>
      </div>
      {report.isLoading && <Skeleton className="h-32 w-full" />}
      {report.error && <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />}
      {report.data && (
        <>
          <dl className="grid gap-2 sm:grid-cols-3">
            {([['Órdenes ingresadas', total], ['De días anteriores', earlier], ['Días con ingreso', new Set(rows.map((row) => row.entryDay)).size]] as Array<[string, number]>).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border/60 p-3"><dt className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</dt><dd className="text-lg font-black tabular-nums">{value}</dd></div>
            ))}
          </dl>
          <div className="max-w-full overflow-x-auto rounded-xl border border-border/60">
            <Table bare responsiveCards={false} copyableCells={false} className="w-max min-w-full text-xs">
              <thead className="bg-muted/50"><tr>{['Día que se ingresó', 'Usuario', 'Tipo', 'Ingresadas', 'De días anteriores', 'Días a los que corresponden'].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.entryDay}-${row.user}-${row.kind}`} className="border-t border-border/40">
                    <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">{day(row.entryDay)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{row.user}</td>
                    <td className="whitespace-nowrap px-3 py-2">{kindLabel(row.kind)}</td>
                    <td className="px-3 py-2 font-bold tabular-nums">{formatQuantityNumber(row.count)}</td>
                    <td className={`px-3 py-2 tabular-nums ${row.ordersFromEarlierDays ? 'font-bold text-amber-600' : ''}`}>{row.ordersFromEarlierDays}</td>
                    <td className="px-3 py-2">{daysText(row)}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">No se ingresaron órdenes en esas fechas.</td></tr>}
              </tbody>
            </Table>
          </div>
          <details className="rounded-xl border border-border/60">
            <summary className="cursor-pointer px-3 py-2 text-xs font-bold">Detalle por orden ({detail.length})</summary>
            <div className="max-w-full overflow-x-auto">
              <Table bare responsiveCards={false} copyableCells={false} className="w-max min-w-full text-xs">
                <thead className="bg-muted/50"><tr>{['Día que se ingresó', 'Usuario', 'Tipo', 'Orden', 'Fecha de la orden', 'Estado'].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
                <tbody>
                  {detail.map((row) => (
                    <tr key={`${row.kind}-${row.number}`} className="border-t border-border/40">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{day(row.entryDay)}</td><td className="whitespace-nowrap px-3 py-2">{row.user}</td><td className="whitespace-nowrap px-3 py-2">{kindLabel(row.kind)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold">{row.number}</td><td className="whitespace-nowrap px-3 py-2 tabular-nums">{day(row.orderDay)}</td><td className="whitespace-nowrap px-3 py-2">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
