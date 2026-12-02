import { useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { getApiErrorMessage } from '../../services/api';
import { parseSpreadsheetInWorker } from '../../utils/import-spreadsheet';
import { customersService, type CustomerBalanceImportBatch, type CustomerBalanceImportResult } from '../../services/ventas.service';
import { toast } from '@/app/services/toast';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

type ImportRow = { code: string; amount: string | number | null; status: string; row: number };

interface CustomerBalanceImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerIds: string[];
  canPrepare: boolean;
  canImport: boolean;
  onCompleted: (result: CustomerBalanceImportResult) => void;
}

const normalizeHeader = (value: unknown) => String(value || '').trim().toLocaleLowerCase('es-NI')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

const normalizeBalanceStatus = (value: unknown) => {
  const normalized = String(value || '').trim().toLocaleLowerCase('es-NI')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  return ['pendiente activo', 'pendiente atrasado', 'pendiente vencido'].includes(normalized) ? normalized : '';
};

const exclusionReasonLabel = (reason: string) => {
  const labels: Record<string, string> = {
    HAS_BALANCE_DUE: 'tiene deuda pendiente',
    HAS_BALANCE_FAVOR: 'tiene saldo a favor',
    OPEN_CUSTOMER_LOAN: 'tiene un préstamo activo',
  };
  return String(reason || '').split(',').map((code) => labels[code] || code.replaceAll('_', ' ').toLocaleLowerCase('es-NI')).join('; ');
};

const parseAmount = (value: unknown): string | number | null => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (typeof value === 'number') return value;
  const source = String(value).trim();
  let normalized = source
    .replace(/^(?:C\$|US\$|USD|NIO)\s*/i, '')
    .replace(/\s*(?:NIO|USD)$/i, '')
    .replace(/[\s\u00a0$₡]/g, '');
  if (/[a-z]/i.test(normalized)) return source;
  const comma = normalized.lastIndexOf(',');
  const dot = normalized.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    normalized = comma > dot
      ? normalized.replace(/\./g, '').replace(',', '.')
      : normalized.replace(/,/g, '');
  } else if (comma >= 0) {
    const decimals = normalized.length - comma - 1;
    normalized = decimals > 0 && decimals <= 2 ? normalized.replace(',', '.') : normalized.replace(/,/g, '');
  }
  return normalized || String(value).trim();
};

export function CustomerBalanceImportDialog({ open, onOpenChange, customerIds, canPrepare, canImport, onCompleted }: CustomerBalanceImportDialogProps) {
  const [batch, setBatch] = useState<CustomerBalanceImportBatch | null>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileBatchId, setFileBatchId] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [readLoading, setReadLoading] = useState(false);
  const [readProgress, setReadProgress] = useState(0);
  const [importLoading, setImportLoading] = useState(false);
  const [result, setResult] = useState<CustomerBalanceImportResult | null>(null);
  const validAmountCount = rows.filter(({ amount }) => amount !== null && String(amount).trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) > 0).length;
  const emptyAmountCount = rows.filter(({ amount }) => amount === null || String(amount).trim() === '').length;
  const invalidAmountCount = rows.length - validAmountCount - emptyAmountCount;
  const invalidStatusCount = rows.filter(({ amount, status }) => amount !== null && String(amount).trim() !== ''
    && Number.isFinite(Number(amount)) && Number(amount) > 0 && !normalizeBalanceStatus(status)).length;
  const outOfBatchRows = batch
    ? rows.filter(({ code }) => !batch.customers.some((customer) => customer.code.toLocaleUpperCase('es-NI') === code.toLocaleUpperCase('es-NI')))
    : [];

  const reviewSelection = async () => {
    if (!canPrepare) return;
    if (!customerIds.length) return void toast.error('Selecciona al menos un cliente de la tabla.');
    setReviewLoading(true);
    try {
      const prepared = await customersService.prepareBalanceImportBatch([...new Set(customerIds)]);
      setBatch(prepared);
      setRows([]);
      setFileName('');
      setFileBatchId('');
      setResult(null);
      toast.success(`Revisión lista: ${prepared.customers.length} elegibles · ${prepared.excluded.length} excluidos.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'No se pudo revisar la selección de clientes.'));
    } finally {
      setReviewLoading(false);
    }
  };

  const downloadTemplate = () => {
    if (!batch?.customers.length) return;
    const headers = ['Código cliente', 'Nombre del cliente', 'Identificación', `Pendiente (${batch.currency})`, 'Estado del pendiente'];
    const sheet = XLSX.utils.aoa_to_sheet([
      headers,
      ...batch.customers.map((customer) => [customer.code, customer.name, customer.taxId || '', '', '']),
    ]);
    sheet['!cols'] = [{ wch: 20 }, { wch: 38 }, { wch: 22 }, { wch: 22 }, { wch: 25 }];
    sheet['!autofilter'] = { ref: `A1:E${batch.customers.length + 1}` };
    const guide = XLSX.utils.aoa_to_sheet([
      ['GUÍA DE CARGA DE SALDOS DE CLIENTES'],
      ['La plantilla incluye clientes cuya deuda y saldo a favor estaban en cero al prepararla.'],
      ['Escribe un importe positivo en “Pendiente” y el estado completo en “Estado del pendiente”. Deja ambas celdas vacías para omitir ese cliente.'],
      ['Estados permitidos: “Pendiente activo”, “Pendiente atrasado” y “Pendiente vencido”. Escribe las palabras completas; no uses iniciales.'],
      ['Para saldos importados defines el estado en esta plantilla. En créditos y préstamos el estado se calcula con las cuotas y la fecha de culminación.'],
      ['El importe se registra como un cargo auditable en la moneda base de la empresa.'],
      ['No cambies el Código cliente; se usa para validar que el importe corresponda a la persona correcta.'],
      ['Si cambió el saldo del cliente antes de importar, el sistema rechazará esa fila y no duplicará el cargo.'],
    ]);
    guide['!cols'] = [{ wch: 112 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Saldos');
    XLSX.utils.book_append_sheet(workbook, guide, 'Guía de llenado');
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Lote interno'], [batch.batchId]]), '_Sistema');
    XLSX.utils.book_set_sheet_visibility(workbook, '_Sistema', 2);
    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `plantilla_saldos_clientes_${date}.xlsx`, { compression: true });
    toast.success(`Excel generado con ${batch.customers.length} clientes elegibles.`);
  };

  const readFile = async (file: File) => {
    setReadLoading(true);
    setReadProgress(3);
    setRows([]);
    setFileName('');
    setFileBatchId('');
    setResult(null);
    try {
      const parsedWorkbook = await parseSpreadsheetInWorker(file, 'Saldos', true, setReadProgress);
      if (normalizeHeader(parsedWorkbook.sheetName) !== 'saldos') throw new Error('El archivo debe contener la hoja “Saldos” de la plantilla generada por el sistema.');
      const sheets = parsedWorkbook.sheets || {};
      const matrix = sheets[parsedWorkbook.sheetName || 'Saldos'] || parsedWorkbook.rows;
      const headers = (matrix[0] || []).map(normalizeHeader);
      const codeIndex = headers.indexOf('codigo cliente');
      const amountIndex = headers.findIndex((header) => header.startsWith('pendiente (') || header === 'pendiente' || header.startsWith('saldo pendiente'));
      const statusIndex = headers.indexOf('estado del pendiente');
      const batchIndex = headers.indexOf('lote de importacion');
      if (codeIndex < 0 || amountIndex < 0) {
        throw new Error('No se reconocieron las columnas Código cliente y Pendiente. Usa la plantilla de saldos descargada desde Clientes.');
      }
      const entries = matrix.slice(1).map((cells, index) => ({
        code: String(cells?.[codeIndex] ?? '').trim(),
        amount: parseAmount(cells?.[amountIndex]),
        status: statusIndex >= 0 ? String(cells?.[statusIndex] ?? '').trim() : '',
        batchId: batchIndex >= 0 ? String(cells?.[batchIndex] ?? '').trim() : '',
        row: index + 2,
      })).filter((entry) => entry.code || entry.amount !== null || entry.batchId);
      if (!entries.length) throw new Error('La hoja Saldos no contiene filas de clientes.');
      if (entries.some((entry) => !entry.code)) throw new Error('Hay filas con saldo sin código de cliente. Revisa la plantilla.');
      const uniqueBatchIds = [...new Set(entries.map((entry) => entry.batchId).filter(Boolean))];
      if (batchIndex >= 0 && (entries.some((entry) => !entry.batchId) || uniqueBatchIds.length !== 1)) {
        throw new Error('El identificador interno de la plantilla no coincide en las filas. Descarga una nueva plantilla.');
      }
      const repeatedCode = entries.find((entry, index) => entries.findIndex((candidate) => candidate.code.toLocaleUpperCase('es-NI') === entry.code.toLocaleUpperCase('es-NI')) !== index);
      if (repeatedCode) throw new Error(`El código ${repeatedCode.code} aparece más de una vez; usa el archivo original con sus filas únicas.`);
      const systemSheetName = Object.keys(sheets).find((name) => normalizeHeader(name) === 'sistema');
      const embeddedBatchId = String(sheets[systemSheetName || '']?.[1]?.[0] ?? '').trim();
      const detectedBatchId = embeddedBatchId || uniqueBatchIds[0] || batch?.batchId || '';
      if (!detectedBatchId) throw new Error('No se encontró el identificador interno de la plantilla. Descarga una nueva plantilla desde Clientes.');
      if (batch && detectedBatchId !== batch.batchId) {
        throw new Error('El archivo pertenece a otra plantilla. Prepara una nueva o carga el archivo correspondiente.');
      }
      setFileName(file.name);
      setFileBatchId(detectedBatchId);
      setRows(entries.map(({ code, amount, status, row }) => ({ code, amount, status, row })));
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'No se pudo leer la plantilla de saldos.'));
    } finally {
      setReadLoading(false);
    }
  };

  const importFile = async () => {
    if (!canImport || !fileBatchId || !validAmountCount || invalidAmountCount || invalidStatusCount || outOfBatchRows.length) return;
    setImportLoading(true);
    try {
      const imported = await customersService.importBalanceAdjustments(fileBatchId, {
        sourceFileName: fileName,
        rows: rows.map(({ code, amount, status }) => ({ code, amount, status })),
      });
      setResult(imported);
      onCompleted(imported);
      if (imported.imported) toast.success(`Se cargaron ${imported.imported} saldos en ${imported.currency}.`);
      else toast.error('No se cargó ningún saldo. Revisa las filas omitidas y rechazadas.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'No se pudo importar la plantilla de saldos.'));
    } finally {
      setImportLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!reviewLoading && !readLoading && !importLoading) onOpenChange(next); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="size-5 text-primary" /> Importar saldos de clientes</DialogTitle>
          <DialogDescription>Primero revisa qué clientes son elegibles y cuáles se excluirán. Después podrás generar la plantilla para los elegibles.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <section className="rounded-xl border border-primary/20 bg-primary/[0.035] p-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-foreground">Elegibilidad y control</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Solo se incluyen clientes sin deuda, sin saldo a favor y sin préstamos activos. El servidor revisa nuevamente el saldo al importar.</p>
              </div>
              {batch && <Badge variant="outline" className="shrink-0">{batch.currency}</Badge>}
            </div>
            {canPrepare && !batch && <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="button" onClick={() => void reviewSelection()} disabled={reviewLoading || !customerIds.length} className="gap-2">
                {reviewLoading ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                {reviewLoading ? 'Revisando…' : `Revisar selección${customerIds.length ? ` (${customerIds.length})` : ''}`}
              </Button>
              {!customerIds.length && <span className="text-xs text-muted-foreground">Selecciona clientes en la tabla para revisar su elegibilidad.</span>}
            </div>}
            {batch && <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
              <div className="flex items-center gap-2 rounded-lg bg-background/70 p-2.5"><CheckCircle2 className="size-4 shrink-0 text-emerald-500" /><span>{batch.customers.length} clientes elegibles</span></div>
              <div className="flex items-center gap-2 rounded-lg bg-background/70 p-2.5"><AlertCircle className="size-4 shrink-0 text-amber-500" /><span>{batch.excluded.length} excluidos por saldo o préstamo</span></div>
            </div>}
          </section>

          {batch?.excluded.length ? <details open className="rounded-xl border border-border/60 p-3 text-xs">
            <summary className="cursor-pointer font-bold">Ver clientes excluidos</summary>
            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-muted-foreground">
              {batch.excluded.map((customer) => <li key={customer.id} className="break-words"><b className="text-foreground">{customer.code} · {customer.name}</b> — {exclusionReasonLabel(customer.reason)}</li>)}
            </ul>
          </details> : null}

          {batch?.customers.length ? <details className="rounded-xl border border-border/60 p-3 text-xs">
            <summary className="cursor-pointer font-bold">Ver clientes que se incluirán</summary>
            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-muted-foreground">
              {batch.customers.map((customer) => <li key={customer.id} className="break-words"><b className="text-foreground">{customer.code}</b> · {customer.name}</li>)}
            </ul>
          </details> : null}

          {batch && <section className="rounded-xl border border-primary/20 bg-primary/[0.035] p-4">
            {batch.customers.length > 0 ? <>
              <p className="text-sm font-bold text-foreground">Revisa los resultados antes de generar el archivo</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">El Excel incluirá únicamente los {batch.customers.length} clientes elegibles. Los {batch.excluded.length} excluidos no aparecerán en la plantilla.</p>
              {canPrepare && <Button type="button" onClick={downloadTemplate} className="mt-3 gap-2">
                <Download className="size-4" /> Descargar Excel revisado
              </Button>}
            </> : <p className="text-sm font-semibold text-amber-700 dark:text-amber-300" role="status">Ningún cliente seleccionado es elegible; no se generó el Excel.</p>}
          </section>}

          {canImport && <section className="space-y-2 rounded-xl border border-border/60 p-4">
            <label className="block text-sm font-bold text-foreground" htmlFor="customer-balance-import-file">Archivo Excel completado</label>
            <Input id="customer-balance-import-file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={readLoading || importLoading || Boolean(result)} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void readFile(file); event.currentTarget.value = ''; }} />
            {readLoading && <div className="space-y-1.5"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Leyendo hoja Saldos… {readProgress}%</p><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${readProgress}%` }} /></div></div>}
            {fileName && !readLoading && <p className="text-xs text-muted-foreground">{fileName} · {rows.length} filas · plantilla verificada</p>}
            {rows.length > 0 && <>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <Badge variant="outline">{validAmountCount} con saldo</Badge>
                <Badge variant="outline">{emptyAmountCount} vacías</Badge>
                {invalidAmountCount > 0 && <Badge variant="destructive">{invalidAmountCount} inválidas</Badge>}
                {invalidStatusCount > 0 && <Badge variant="destructive">{invalidStatusCount} con estado inválido</Badge>}
                {outOfBatchRows.length > 0 && <Badge variant="destructive">{outOfBatchRows.length} fuera de la selección</Badge>}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">Cada importe positivo requiere uno de los estados completos: Pendiente activo, Pendiente atrasado o Pendiente vencido. Las filas sin importe se omiten; cada cliente se vuelve a validar al guardar.</p>
              <div className="max-h-64 overflow-auto rounded-xl border border-border/60">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/80 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="p-2.5">Fila</th><th className="p-2.5">Código</th><th className="p-2.5">Pendiente ({batch?.currency || 'moneda base'})</th><th className="p-2.5">Estado completo</th><th className="p-2.5">Revisión</th></tr></thead>
                  <tbody className="divide-y divide-border/50">
                    {rows.map((row, index) => {
                      const blank = row.amount === null || String(row.amount).trim() === '';
                      const invalid = !blank && (!Number.isFinite(Number(row.amount)) || Number(row.amount) <= 0);
                      const invalidStatus = !blank && !invalid && !normalizeBalanceStatus(row.status);
                      const outside = outOfBatchRows.some((entry) => entry.row === row.row);
                      return <tr key={`${row.row}-${row.code}`} className={outside || invalid || invalidStatus ? 'bg-destructive/[0.035]' : ''}>
                        <td className="p-2.5 tabular-nums text-muted-foreground">{row.row}</td>
                        <td className="p-2.5 font-mono font-semibold">{row.code}</td>
                        <td className="p-1.5"><Input type="number" min="0.01" step="0.01" inputMode="decimal" aria-label={`Pendiente para ${row.code}`} value={row.amount ?? ''} onChange={(event) => setRows((current) => current.map((entry, rowIndex) => rowIndex === index ? { ...entry, amount: event.target.value } : entry))} className="h-8 min-w-28 text-right tabular-nums" disabled={importLoading || Boolean(result)} /></td>
                        <td className="p-1.5"><Input type="text" aria-label={`Estado del pendiente para ${row.code}`} placeholder="Pendiente activo" value={row.status} onChange={(event) => setRows((current) => current.map((entry, rowIndex) => rowIndex === index ? { ...entry, status: event.target.value } : entry))} className={`h-8 min-w-40 ${invalidStatus ? 'border-destructive focus-visible:ring-destructive' : ''}`} disabled={importLoading || Boolean(result)} /></td>
                        <td className={`p-2.5 ${outside || invalid || invalidStatus ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>{outside ? 'Cliente fuera del lote' : invalid ? 'Ingresa un importe positivo o deja vacío' : blank ? 'Se omitirá' : invalidStatus ? 'Escribe Pendiente activo, Pendiente atrasado o Pendiente vencido' : 'Listo para importar'}</td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
            </>}
          </section>}

          {result && <section role="status" className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-4 text-xs">
            <p className="font-bold text-foreground">Resultado: {result.imported} importados · {result.omitted} vacíos · {result.rejected} rechazados</p>
            {result.errors.slice(0, 8).map((error, index) => <p key={`${error.row}-${error.code}-${index}`} className="text-destructive">Fila {error.row} · {error.code}: {error.message}</p>)}
            {result.errors.length > 8 && <p className="text-muted-foreground">Hay {result.errors.length - 8} rechazos adicionales.</p>}
            {result.rejected > 0 && <p className="leading-relaxed text-muted-foreground">Esta plantilla ya se procesó. Los rechazos no generaron cargos; prepara otra plantilla cuando los clientes vuelvan a ser elegibles. Los cargos aceptados no se duplican.</p>}
          </section>}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={reviewLoading || readLoading || importLoading}>Cerrar</Button>
          {canImport && <Button type="button" onClick={() => void importFile()} disabled={importLoading || readLoading || Boolean(result) || !rows.length || !validAmountCount || invalidAmountCount > 0 || invalidStatusCount > 0 || outOfBatchRows.length > 0 || !fileBatchId} className="gap-2">
            {importLoading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            {importLoading ? 'Importando…' : 'Importar saldos'}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
