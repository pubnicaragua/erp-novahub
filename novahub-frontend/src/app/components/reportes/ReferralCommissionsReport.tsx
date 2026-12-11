import { Table } from "@/app/components/ui/table";
import { useMemo, useState } from 'react';
import { Download, Printer, Settings2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/app/services/toast';
import { useBrowserPrint } from '../../hooks/useBrowserPrint';
import { generateTableHtml } from '../../utils/printUtils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { DateField } from '../ui/DateField';
import { Combobox } from '../ui/Combobox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { ErrorState, Field } from '../organizacion/OrgBits';
import { errorMessage } from '../organizacion/organizacion.utils';
import { useAuth } from '../../contexts/AuthContext';
import { invalidateTenantQueries, useTenantQuery } from '../../hooks/useTenantQuery';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { customersService } from '../../services/ventas.service';
import { referralCommissionsService, type ReferralRow, type ReferralRule } from '../../services/referral-commissions.service';
import { createReportWorkbook } from '../../utils/reportWorkbook';
import { buildDatedDownloadFileName } from '../../utils/exportFileNames';
import { formatCurrencyAmount, formatQuantityNumber } from '../../utils/currency';
import { useCurrency } from '../../contexts/CurrencyContext';
import { unitAllowsFractions, useProductCatalogOptions } from '../inventory/ProductCatalogOptions';

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const day = (value: string) => String(value).slice(0, 10).split('-').reverse().join('/');
const pct = (value: number) => `${Math.round(value * 10000) / 100} %`;

/** Comisiones de quienes refirieron clientes (cantidad × tarifa, menos retención). Solo para empresas con las funciones de DINICO. */
export function ReferralCommissionsReport() {
  const { canPerform } = useAuth();
  const enabled = useEnabledTenantFeatures().has('SALES_DINICO_CASH_FORMS');
  return enabled && canPerform('SALES_INVOICES', 'view') ? <ReferralCommissionsPanel /> : null;
}

function ReferralCommissionsPanel() {
  const { canPerform } = useAuth();
  const { baseCurrency } = useCurrency();
  const { units } = useProductCatalogOptions();
  const quantity = (value: number, unit?: string) => formatQuantityNumber(value, unitAllowsFractions(unit, units));
  const commissionMoney = (value: number) => formatCurrencyAmount(value, baseCurrency);
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(today));
  const [referrer, setReferrer] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const { printContent } = useBrowserPrint();
  const report = useTenantQuery(['referral-commissions', from, to], (signal) => referralCommissionsService.report({ from, to }, signal));
  const rows = useMemo(() => (report.data?.rows || []).filter((row) => !referrer || row.referrer === referrer), [report.data, referrer]);
  const summary = (report.data?.summary || []).filter((item) => !referrer || item.referrer === referrer);
  const totals = summary.reduce((sum, item) => ({ commission: sum.commission + item.commission, retention: sum.retention + item.retention, net: sum.net + item.net }), { commission: 0, retention: 0, net: 0 });
  const referrers = (report.data?.summary || []).map((item) => item.referrer);

  const exportExcel = () => createReportWorkbook({
    fileName: buildDatedDownloadFileName(['comisiones_por_referido'], 'xlsx'),
    sheets: [
      { name: 'Resumen', rows: summary.map((item) => ({ 'Quien recibe': item.referrer, Cantidad: item.quantity, Comisión: item.commission, Retención: item.retention, 'Neto a pagar': item.net })) },
      { name: 'Detalle', rows: rows.map((row) => ({ 'Quien recibe': row.referrer, Cliente: row.customerName, Producto: row.product, Fecha: day(row.date), Factura: row.invoiceNumber, Cantidad: row.quantity, Tarifa: row.rate, Comisión: row.commission, '% Ret': row.retentionRate, Retención: row.retention, Neto: row.net })) },
    ],
    filters: { Desde: from, Hasta: to, ...(referrer ? { 'Quien recibe': referrer } : {}) },
  });

  const printReport = () => printContent(generateTableHtml({
    title: 'Comisiones por referido',
    columns: [{ key: 'a', label: 'Quien recibe' }, { key: 'b', label: 'Cliente' }, { key: 'c', label: 'Producto' }, { key: 'd', label: 'Fecha' }, { key: 'e', label: 'Factura' }, { key: 'f', label: 'Cantidad' }, { key: 'g', label: 'Comisión' }, { key: 'h', label: 'Retención' }, { key: 'i', label: 'Neto' }],
    rows: rows.map((row) => ({ a: row.referrer, b: row.customerName, c: row.product, d: day(row.date), e: row.invoiceNumber, f: row.product === 'FLETE' ? commissionMoney(row.quantity) : quantity(row.quantity, row.unit), g: commissionMoney(row.commission), h: commissionMoney(row.retention), i: commissionMoney(row.net) })),
    filters: { Desde: from, Hasta: to, ...(referrer ? { 'Quien recibe': referrer } : {}) },
  }), { title: 'Comisiones por referido' });

  return (
    <section className="mb-6 min-w-0 max-w-full space-y-3 rounded-2xl border border-border/60 bg-card p-4" data-testid="referral-commissions-report">
      <div>
        <h2 className="text-base font-black">Comisiones por referido</h2>
        <p className="text-xs text-muted-foreground">Cantidad facturada × tarifa por cliente y producto (el flete se calcula sobre su monto), menos la retención. Toma las facturas pendientes, a crédito, parciales y pagadas; no las anuladas ni los borradores.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde" htmlFor="ref-from"><DateField value={from} onChange={setFrom} maxDate={to || undefined} className="h-10 w-[170px]" placeholder="Desde" title="Desde" /></Field>
        <Field label="Hasta" htmlFor="ref-to"><DateField value={to} onChange={setTo} minDate={from || undefined} className="h-10 w-[170px]" placeholder="Hasta" title="Hasta" /></Field>
        <Field label="Quien recibe" htmlFor="ref-who">
          <select id="ref-who" value={referrer} onChange={(event) => setReferrer(event.target.value)} className="h-10 w-64 rounded-md border border-input bg-background px-3 text-sm">
            <option value="">Todos</option>
            {referrers.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </Field>
        <div className="ml-auto flex gap-2">
          {canPerform('SALES_INVOICES', 'edit') && <Button type="button" variant="outline" onClick={() => setRulesOpen(true)}><Settings2 className="size-4" aria-hidden="true" /> Tarifas</Button>}
          <Button type="button" variant="outline" onClick={printReport} disabled={!rows.length}><Printer className="size-4" aria-hidden="true" /> Imprimir</Button>
          <Button type="button" variant="outline" onClick={exportExcel} disabled={!rows.length}><Download className="size-4" aria-hidden="true" /> Excel</Button>
        </div>
      </div>
      {report.isLoading && <Skeleton className="h-32 w-full" />}
      {report.error && <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />}
      {report.data && !report.data.rulesCount && <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Aún no hay tarifas. Use «Tarifas» para indicar quién cobra comisión por cada cliente y producto.</p>}
      {report.data && report.data.rulesCount > 0 && (
        <>
          <dl className="grid gap-2 sm:grid-cols-3">
            {([['Comisión', totals.commission], ['Retención', totals.retention], ['Neto a pagar', totals.net]] as Array<[string, number]>).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border/60 p-3"><dt className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</dt><dd className="text-lg font-black tabular-nums">{commissionMoney(value)}</dd></div>
            ))}
          </dl>
          <div className="max-w-full overflow-x-auto rounded-xl border border-border/60">
            <Table bare responsiveCards={false} copyableCells={false} className="w-max min-w-full text-xs">
              <thead className="bg-muted/50"><tr>{['Quien recibe', 'Cantidad', 'Comisión', 'Retención', 'Neto a pagar'].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
              <tbody>
                {summary.map((item) => <tr key={item.referrer} className="border-t border-border/40"><td className="px-3 py-2 font-semibold">{item.referrer}</td><td className="px-3 py-2 tabular-nums">{quantity(item.quantity)}</td><td className="px-3 py-2 tabular-nums">{commissionMoney(item.commission)}</td><td className="px-3 py-2 tabular-nums">{commissionMoney(item.retention)}</td><td className="px-3 py-2 font-bold tabular-nums">{commissionMoney(item.net)}</td></tr>)}
                {!summary.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">Sin comisiones en esas fechas.</td></tr>}
              </tbody>
            </Table>
          </div>
          <details className="rounded-xl border border-border/60" open={Boolean(referrer)}>
            <summary className="cursor-pointer px-3 py-2 text-xs font-bold">Detalle por factura ({rows.length})</summary>
            <div className="max-w-full overflow-x-auto">
              <Table bare responsiveCards={false} copyableCells={false} className="w-max min-w-full text-xs">
                <thead className="bg-muted/50"><tr>{['Quien recibe', 'Cliente', 'Producto', 'Fecha', 'Factura', 'Cantidad', 'Tarifa', 'Comisión', '% Ret', 'Retención', 'Neto'].map((label) => <th key={label} className="whitespace-nowrap px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
                <tbody>
                  {rows.map((row: ReferralRow, index) => (
                    <tr key={`${row.invoiceNumber}-${row.product}-${index}`} className="border-t border-border/40">
                      <td className="whitespace-nowrap px-3 py-2">{row.referrer}</td><td className="whitespace-nowrap px-3 py-2">{row.customerName}</td><td className="whitespace-nowrap px-3 py-2">{row.product}</td><td className="whitespace-nowrap px-3 py-2">{day(row.date)}</td><td className="whitespace-nowrap px-3 py-2">{row.invoiceNumber}</td>
                      <td className="px-3 py-2 tabular-nums">{row.product === 'FLETE' ? commissionMoney(row.quantity) : quantity(row.quantity, row.unit)}</td><td className="px-3 py-2 tabular-nums">{commissionMoney(row.rate)}</td><td className="px-3 py-2 tabular-nums">{commissionMoney(row.commission)}</td><td className="px-3 py-2 tabular-nums">{pct(row.retentionRate)}</td><td className="px-3 py-2 tabular-nums">{commissionMoney(row.retention)}</td><td className="px-3 py-2 font-bold tabular-nums">{commissionMoney(row.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </details>
        </>
      )}
      {rulesOpen && <RulesDialog onClose={() => setRulesOpen(false)} />}
    </section>
  );
}

function RulesDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const rules = useTenantQuery(['referral-commission-rules'], (signal) => referralCommissionsService.rules(signal));
  const customers = useTenantQuery(['referral-commission-customers'], (signal) => customersService.getAllLookup({}, signal));
  const [draft, setDraft] = useState({ referrerName: '', customerId: '', productKey: '', ratePerUnit: '', retentionRate: '2' });
  const [saving, setSaving] = useState(false);
  const options = (customers.data || []).map((customer: any) => ({ label: customer.name, value: customer.id }));
  const refresh = async () => { await invalidateTenantQueries(client); await rules.refetch(); };

  const add = async () => {
    setSaving(true);
    try {
      await referralCommissionsService.createRule({ referrerName: draft.referrerName, customerId: draft.customerId, productKey: draft.productKey, ratePerUnit: Number(draft.ratePerUnit), retentionRate: (Number(draft.retentionRate) || 0) / 100 });
      toast.success('Tarifa guardada');
      setDraft({ ...draft, customerId: '', productKey: '', ratePerUnit: '' });
      await refresh();
    } catch (error) { toast.error(errorMessage(error)); } finally { setSaving(false); }
  };
  const toggle = async (rule: ReferralRule) => {
    try { await referralCommissionsService.updateRule(rule.id, { isActive: !rule.isActive }); await refresh(); } catch (error) { toast.error(errorMessage(error)); }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tarifas de comisión por referido</DialogTitle>
          <DialogDescription>Una tarifa por cliente y producto. El producto es una parte del nombre (por ejemplo «Diesel» o «Gasolina Super»); escriba FLETE para comisionar sobre el flete. La tarifa es por galón o unidad. Las tarifas no se borran: se desactivan.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 md:grid-cols-5">
          <Input placeholder="Quien recibe" value={draft.referrerName} onChange={(event) => setDraft({ ...draft, referrerName: event.target.value })} />
          <Combobox options={options} value={draft.customerId} onChange={(value) => setDraft({ ...draft, customerId: value })} placeholder="Cliente referido" searchPlaceholder="Buscar cliente…" emptyMessage="Sin clientes" />
          <Input placeholder="Producto o FLETE" value={draft.productKey} onChange={(event) => setDraft({ ...draft, productKey: event.target.value })} />
          <Input type="number" min="0" step="0.0001" placeholder="Tarifa" value={draft.ratePerUnit} onChange={(event) => setDraft({ ...draft, ratePerUnit: event.target.value })}  currencyPrecision/>
          <Input type="number" min="0" max="100" step="0.01" placeholder="% retención" value={draft.retentionRate} onChange={(event) => setDraft({ ...draft, retentionRate: event.target.value })} />
        </div>
        <div><Button type="button" onClick={() => void add()} disabled={saving || !draft.referrerName.trim() || !draft.customerId || !draft.productKey.trim() || draft.ratePerUnit === ''}>Agregar tarifa</Button></div>
        {rules.isLoading ? <Skeleton className="h-24 w-full" /> : (
          <div className="max-w-full overflow-x-auto rounded-xl border border-border/60">
            <Table bare responsiveCards={false} copyableCells={false} className="w-full text-xs">
              <thead className="bg-muted/50"><tr>{['Quien recibe', 'Cliente', 'Producto', 'Tarifa', '% Ret', 'Estado'].map((label) => <th key={label} className="px-3 py-2 text-left font-bold">{label}</th>)}</tr></thead>
              <tbody>
                {(rules.data || []).map((rule) => (
                  <tr key={rule.id} className={`border-t border-border/40 ${rule.isActive ? '' : 'opacity-50'}`}>
                    <td className="px-3 py-2">{rule.referrerName}</td><td className="px-3 py-2">{rule.customerName}</td><td className="px-3 py-2">{rule.productKey}</td><td className="px-3 py-2 tabular-nums">{rule.ratePerUnit}</td><td className="px-3 py-2 tabular-nums">{pct(rule.retentionRate)}</td>
                    <td className="px-3 py-2"><Button type="button" size="sm" variant="outline" onClick={() => void toggle(rule)}>{rule.isActive ? 'Desactivar' : 'Activar'}</Button></td>
                  </tr>
                ))}
                {!(rules.data || []).length && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Todavía no hay tarifas.</td></tr>}
              </tbody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
