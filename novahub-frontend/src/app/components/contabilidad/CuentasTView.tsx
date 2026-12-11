import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Combobox } from '../ui/Combobox';
import { DateField } from '../ui/DateField';
import { contabilidadService } from '../../services/contabilidad.service';
import { accountingList, useAccountingQuery } from '../../hooks/useAccountingQuery';
import { formatDateOnly } from '../../utils/dateFormat';
import { useCurrency } from '../../contexts/CurrencyContext';
import { formatCurrencyAmount } from '../../utils/currency';

interface Line { id: string; date: string; description: string; reference?: string; journalNumber?: string | null; debit: number; credit: number; partyName?: string }
interface Account { id: string; code: string; name: string; children?: Account[] }

/** Cuenta en forma de T: el Debe a la izquierda, el Haber a la derecha y el saldo al pie. Sale del mismo Libro Mayor. */
export function CuentasTView() {
  const { baseCurrency } = useCurrency();
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const accountsQuery = useAccountingQuery<Account[]>(['accounts'], async (signal) => accountingList(await contabilidadService.getChartOfAccounts(false, signal)) as Account[]);
  const options = useMemo(() => {
    const result: Array<{ label: string; value: string }> = [];
    const walk = (items: Account[]) => items.forEach((item) => { result.push({ label: `${item.code} - ${item.name}`, value: item.id }); if (Array.isArray(item.children)) walk(item.children); });
    walk(accountsQuery.data || []);
    return result;
  }, [accountsQuery.data]);
  const params = useMemo(() => ({ accountId, ...(from ? { dateFrom: from } : {}), ...(to ? { dateTo: to } : {}), page: 1, pageSize: 5000, report: true, export: true }), [accountId, from, to]);
  const ledger = useAccountingQuery<Line[]>(['cuenta-t', params], async (signal) => (accountId ? accountingList(await contabilidadService.getLedger(params, signal)) as Line[] : []), { enabled: Boolean(accountId) });
  const lines = ledger.data || [];
  const debits = lines.filter((line) => Number(line.debit) > 0);
  const credits = lines.filter((line) => Number(line.credit) > 0);
  const totalDebit = debits.reduce((sum, line) => sum + Number(line.debit), 0);
  const totalCredit = credits.reduce((sum, line) => sum + Number(line.credit), 0);
  const balance = totalDebit - totalCredit;

  const column = (title: string, rows: Line[], pick: 'debit' | 'credit') => (
    <div className="min-w-0 flex-1">
      <p className="border-b-2 border-foreground/70 pb-1 text-center text-xs font-black uppercase tracking-widest">{title}</p>
      <ul className="divide-y divide-border/40 text-xs">
        {rows.map((line) => (
          <li key={`${line.id}-${pick}`} className="flex items-start justify-between gap-2 py-1.5">
            <span className="min-w-0"><span className="block truncate font-semibold" title={line.description}>{line.description || line.reference}</span><span className="block text-[10px] text-muted-foreground">{formatDateOnly(line.date)}{line.journalNumber ? ` · ${line.journalNumber}` : ''}{line.partyName ? ` · ${line.partyName}` : ''}</span></span>
            <span className="shrink-0 tabular-nums font-bold">{formatCurrencyAmount(Number(line[pick]), baseCurrency)}</span>
          </li>
        ))}
        {!rows.length && <li className="py-6 text-center text-muted-foreground">Sin movimientos</li>}
      </ul>
    </div>
  );

  return (
    <Card className="min-w-0 overflow-hidden rounded-3xl border-border/60">
      <CardHeader><CardTitle className="text-xl font-black uppercase italic tracking-tight">Cuentas T</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2"><label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Cuenta contable</label><Combobox options={options} value={accountId} onChange={setAccountId} placeholder="Elija la cuenta" emptyMessage="Sin resultados" className="h-9" /></div>
          <div><label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Desde</label><DateField value={from} onChange={setFrom} className="h-9" /></div>
          <div><label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Hasta</label><DateField value={to} onChange={setTo} className="h-9" /></div>
        </div>
        {!accountId && <p className="py-8 text-center text-sm text-muted-foreground">Elija una cuenta para ver su Debe y su Haber en forma de T.</p>}
        {accountId && ledger.isLoading && <p className="py-8 text-center text-sm text-muted-foreground">Cargando movimientos…</p>}
        {accountId && !ledger.isLoading && (
          <>
            <div className="flex gap-0 rounded-2xl border border-border/60 p-3">
              {column('Debe', debits, 'debit')}
              <div className="mx-3 w-px bg-foreground/70" aria-hidden="true" />
              {column('Haber', credits, 'credit')}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs font-black">
              <div className="rounded-xl bg-muted/40 p-2">Total Debe<br /><span className="tabular-nums text-base">{formatCurrencyAmount(totalDebit, baseCurrency)}</span></div>
              <div className="rounded-xl bg-muted/40 p-2">Total Haber<br /><span className="tabular-nums text-base">{formatCurrencyAmount(totalCredit, baseCurrency)}</span></div>
              <div className="rounded-xl bg-primary/10 p-2 text-primary">Saldo {balance >= 0 ? 'deudor' : 'acreedor'}<br /><span className="tabular-nums text-base">{formatCurrencyAmount(Math.abs(balance), baseCurrency)}</span></div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
