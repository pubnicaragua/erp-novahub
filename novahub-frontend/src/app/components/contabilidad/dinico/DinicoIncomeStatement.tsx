import { Table } from "@/app/components/ui/table";
import { Download } from 'lucide-react';
import { Button } from '../../ui/button';
import { api } from '../../../services/api';
import { toast } from '@/app/services/toast';
import { useAccountingQuery } from '../../../hooks/useAccountingQuery';
import { STATEMENT_ROWS, fillStatementSheet, periodTitle, statementTotals, valuesFromAccounts, type StatementAccount, type StatementValues } from './incomeStatement';
import { formatCurrencyAmount } from '../../../utils/currency';

const amount = (value: number) => (value ? formatCurrencyAmount(value, 'NIO') : '-');

/** Estado de resultado en el formato de DINICO: cifras cargadas del período si las hay; si no, lo registrado en el ERP. */
export function DinicoIncomeStatement({ dateFrom, dateTo, income, expenses, canExport }: {
  dateFrom: string; dateTo: string; income: StatementAccount[]; expenses: StatementAccount[]; canExport: boolean;
}) {
  const query = useAccountingQuery<{ snapshot: { source: string; values: StatementValues } | null }>(
    ['income-statement-snapshot', dateFrom, dateTo],
    (signal) => api.get('/accounting/reports/income-statement-snapshot', { params: { dateFrom, dateTo }, signal }),
    { enabled: Boolean(dateFrom && dateTo) },
  );
  const snapshot = query.data?.snapshot;
  const values = snapshot ? snapshot.values : valuesFromAccounts(income, expenses);
  const totals = statementTotals(values);

  const download = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      fillStatementSheet(workbook.addWorksheet('Estado de Resultado'), values, dateFrom, dateTo);
      const url = URL.createObjectURL(new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `estado_de_resultado_dinico_${dateFrom}_${dateTo}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo generar el Excel.');
    }
  };

  return <section className="rounded-xl border bg-card p-4 text-sm text-foreground" aria-label="Estado de resultado en formato DINICO">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="font-bold">Estado de resultado · formato DINICO</h3>
        <p className="text-xs text-muted-foreground">{periodTitle(dateFrom, dateTo)} · {query.isLoading ? 'Consultando…' : snapshot ? `Cifras cargadas: ${snapshot.source}` : 'Calculado con lo registrado en el ERP'}</p>
      </div>
      {canExport && <Button type="button" size="sm" disabled={query.isLoading || query.isError} onClick={() => void download()}><Download className="mr-2 size-4" />Descargar Excel DINICO</Button>}
    </div>
    {query.isError ? <p className="mt-2 text-destructive">No se pudieron consultar las cifras del período.</p> : <details className="mt-2">
      <summary className="cursor-pointer font-medium">Ver en pantalla · Utilidad antes de impuestos: {amount(totals[70])}</summary>
      <Table bare responsiveCards={false} copyableCells={false} className="mt-2 w-full">
        <tbody>{STATEMENT_ROWS.map((row) => <tr key={row.row} className={row.kind === 'detail' ? '' : 'font-bold'}>
          <td className={row.kind === 'detail' ? 'py-0.5 pl-4' : 'py-0.5'}>{row.label}</td>
          <td className="text-right tabular-nums">{row.kind === 'detail' ? amount(Number(values[row.row]) || 0) : ''}</td>
          <td className="text-right tabular-nums">{row.kind !== 'detail' && totals[row.row] !== undefined ? amount(totals[row.row]) : ''}</td>
        </tr>)}</tbody>
      </Table>
    </details>}
  </section>;
}
