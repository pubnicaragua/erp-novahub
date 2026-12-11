import { useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Combobox } from '../ui/Combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '@/app/services/toast';
import { contabilidadService } from '../../services/contabilidad.service';
import { summarizeCorrection, toNumber } from './journalCorrection';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';
import { useCurrency } from '../../contexts/CurrencyContext';
import { formatCurrencyAmount } from '../../utils/currency';

export interface CorrectableJournal {
  id: string;
  number?: string;
  description?: string;
  currency?: string;
  lines?: Array<{ id?: string; accountId: string; debit: number | string; credit: number | string; description?: string | null; costCenterId?: string | null }>;
}

interface Row { key: string; accountId: string; debit: string; credit: string; description?: string; costCenterId?: string }

interface Props {
  journal: CorrectableJournal;
  accountOptions: { label: string; value: string; description?: string }[];
  onClose: () => void;
  onDone: () => void;
}

export function JournalCorrectionDialog({ journal, accountOptions, onClose, onDone }: Props) {
  const { baseCurrency } = useCurrency();
  const journalCurrency = journal.currency || baseCurrency;
  const [rows, setRows] = useState<Row[]>(() => (journal.lines || []).map((line, index) => ({
    key: `l-${index}`,
    accountId: line.accountId,
    debit: Number(line.debit) > 0 ? String(Number(line.debit)) : '',
    credit: Number(line.credit) > 0 ? String(Number(line.credit)) : '',
    description: line.description || undefined,
    costCenterId: line.costCenterId || undefined,
  })));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [nextKey, setNextKey] = useState(1000);
  const summary = useMemo(() => summarizeCorrection(rows), [rows]);
  const canSave = summary.balanced && summary.everyLineValid && reason.trim().length > 0 && !saving;

  const update = (key: string, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  // Un asiento solo puede tener débito o crédito en cada línea: al escribir uno se limpia el otro.
  const setDebit = (key: string, value: string) => update(key, { debit: value, ...(toNumber(value) > 0 ? { credit: '' } : {}) });
  const setCredit = (key: string, value: string) => update(key, { credit: value, ...(toNumber(value) > 0 ? { debit: '' } : {}) });
  const addRow = () => { setRows((current) => [...current, { key: `l-${nextKey}`, accountId: '', debit: '', credit: '' }]); setNextKey((value) => value + 1); };
  const removeRow = (key: string) => setRows((current) => current.filter((row) => row.key !== key));
  /** Pone en una línea lo que falta para cuadrar (útil cuando se agrega una cuenta nueva). */
  const fillDifference = (key: string) => {
    if (summary.difference === 0) return;
    const amount = String(Math.abs(summary.difference));
    update(key, summary.difference > 0 ? { credit: amount, debit: '' } : { debit: amount, credit: '' });
  };

  const save = async () => {
    if (!canSave) return;
    const token = beginNotificationAction();
    setSaving(true);
    try {
      const result: any = await contabilidadService.correctJournal(journal.id, {
        reason: reason.trim(),
        lines: rows.map((row) => ({
          accountId: row.accountId, debit: toNumber(row.debit), credit: toNumber(row.credit),
          description: row.description, costCenterId: row.costCenterId,
        })),
      });
      toast.success(`Asiento corregido${result?.corrected?.number ? ` (${result.corrected.number})` : ''}`);
      completeNotificationAction(token);
      onDone();
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo corregir el asiento');
      failNotificationAction(token);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" data-testid="accounting-journal-correction-dialog">
        <DialogHeader>
          <DialogTitle>Corregir asiento {journal.number ? `#${journal.number}` : ''}</DialogTitle>
          <DialogDescription>
            Cambia las cuentas, agrega las que falten o quita las que sobren. El asiento original queda anulado, se registra su reversión y se publica el corregido, todos con la fecha original.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1fr)_120px_120px_36px] gap-2 px-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:grid">
            <span>Cuenta</span><span className="text-right">Debe</span><span className="text-right">Haber</span><span />
          </div>
          {rows.map((row, index) => (
            <div key={row.key} className="grid grid-cols-1 items-center gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_120px_120px_36px] sm:border-0 sm:p-0" data-testid={`correction-row-${index}`}>
              <Combobox
                options={accountOptions} value={row.accountId} onChange={(value) => update(row.key, { accountId: value })} className="h-9"
                placeholder="Elige la cuenta" searchPlaceholder="Buscar por nombre o código..." emptyMessage="Sin cuentas coincidentes" ariaLabel={`Cuenta de la línea ${index + 1}`}
              />
              <Input aria-label={`Debe de la línea ${index + 1}`} type="number" inputMode="decimal" min="0" step="0.01" className="h-9 text-right" value={row.debit} onChange={(event) => setDebit(row.key, event.target.value)} placeholder="0.00"  currencyPrecision/>
              <Input aria-label={`Haber de la línea ${index + 1}`} type="number" inputMode="decimal" min="0" step="0.01" className="h-9 text-right" value={row.credit} onChange={(event) => setCredit(row.key, event.target.value)} placeholder="0.00"  currencyPrecision/>
              <Button type="button" variant="ghost" size="icon" className="size-9" onClick={() => removeRow(row.key)} disabled={rows.length <= 2} title="Quitar línea" aria-label={`Quitar la línea ${index + 1}`}>
                <Trash2 className="size-4" />
              </Button>
              {summary.difference !== 0 && !row.debit && !row.credit && row.accountId && (
                <Button type="button" variant="link" size="sm" className="justify-self-start px-1 sm:col-span-4" onClick={() => fillDifference(row.key)}>
                  Poner aquí lo que falta ({formatCurrencyAmount(Math.abs(summary.difference), journalCurrency)})
                </Button>
              )}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={addRow}><Plus className="mr-1 size-4" /> Agregar línea</Button>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_36px] items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-sm" data-testid="correction-totals">
          <span className="font-semibold">Totales</span>
          <span className="text-right font-mono font-bold text-emerald-600">{formatCurrencyAmount(summary.debit, journalCurrency)}</span>
          <span className="text-right font-mono font-bold text-rose-500">{formatCurrencyAmount(summary.credit, journalCurrency)}</span>
          <span />
        </div>
        <p className={summary.balanced ? 'text-xs font-semibold text-emerald-600' : 'text-xs font-semibold text-amber-600'} role="status">
          {summary.balanced ? 'El asiento está balanceado.' : `Falta cuadrar: diferencia de ${formatCurrencyAmount(Math.abs(summary.difference), journalCurrency)} ${summary.difference > 0 ? 'a favor del Debe' : summary.difference < 0 ? 'a favor del Haber' : ''}.`}
        </p>
        {!summary.everyLineValid && <p className="text-xs text-muted-foreground">Cada línea necesita una cuenta y un monto en Debe o en Haber (no en los dos). Un asiento lleva al menos dos líneas.</p>}

        <div className="space-y-2">
          <Label htmlFor="correction-reason">Motivo de la corrección</Label>
          <Input id="correction-reason" data-testid="correction-reason" maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ej.: la luz se pagó desde una cuenta por pagar" />
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" data-testid="correction-save" onClick={() => void save()} disabled={!canSave}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Corregir asiento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
