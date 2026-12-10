import { useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Combobox } from '../ui/Combobox';
import { CurrencySelector } from '../ui/CurrencySelector';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '@/app/services/toast';
import { contabilidadService } from '../../services/contabilidad.service';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';
import { todayIso } from '../../utils/dateFormat';
import type { Currency } from '../../contexts/CurrencyContext';
import { convertBetweenSupportedCurrencies, formatCurrencyNumber } from '../../utils/currency';

interface AccountOption {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  allowManualEntry: boolean;
  acceptsPostings: boolean;
  subtype: string;
  hasChildren: boolean;
}

interface JournalLine {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  costCenterId?: string;
}

interface Props {
  account: AccountOption;
  accounts: AccountOption[];
  baseCurrency: string;
  exchangeRate: number;
  branchId?: string | null;
  onClose: () => void;
  onDone: () => void;
}

const numberValue = (value: string) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const money = (amount: number, currency: string) => `${formatCurrencyNumber(amount)} ${currency}`;

function newRequestId() {
  return crypto.randomUUID();
}

export function ManualJournalDialog({ account, accounts, baseCurrency, exchangeRate, branchId, onClose, onDone }: Props) {
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [manualReference, setManualReference] = useState('');
  const [currency, setCurrency] = useState<Currency>(baseCurrency === 'USD' ? 'USD' : 'NIO');
  const [requestId, setRequestId] = useState(newRequestId);
  const [rows, setRows] = useState<JournalLine[]>([
    { key: 'initial', accountId: account.id, debit: '', credit: '' },
    { key: 'counter-1', accountId: '', debit: '', credit: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [nextKey, setNextKey] = useState(2);

  const totals = useMemo(() => rows.reduce((result, row) => ({
    debit: result.debit + numberValue(row.debit),
    credit: result.credit + numberValue(row.credit),
  }), { debit: 0, credit: 0 }), [rows]);
  const baseTotals = useMemo(() => ({
    debit: convertBetweenSupportedCurrencies(totals.debit, currency, baseCurrency, exchangeRate),
    credit: convertBetweenSupportedCurrencies(totals.credit, currency, baseCurrency, exchangeRate),
  }), [totals, currency, baseCurrency, exchangeRate]);
  const balanced = totals.debit > 0 && Math.abs(totals.debit - totals.credit) < 0.005;
  const linesValid = rows.length >= 2 && rows.every((row) => row.accountId
    && (numberValue(row.debit) > 0) !== (numberValue(row.credit) > 0));
  const accountIssue = !account.isActive
    ? 'La cuenta está inactiva. Habilítala en Plan de cuentas antes de usarla.'
    : !account.allowManualEntry
      ? 'La cuenta no permite captura manual. Habilita esa opción en Plan de cuentas.'
      : !account.acceptsPostings
        ? 'La cuenta no acepta movimientos. Habilita esa opción en Plan de cuentas.'
        : account.hasChildren || account.subtype === 'MAIN_GROUP' || account.subtype === 'GROUP'
          ? 'La cuenta es agrupadora y no recibe movimientos. Selecciona una cuenta de detalle.'
          : '';
  const usableAccountIds = useMemo(() => new Set(accounts
    .filter((item) => item.isActive && item.allowManualEntry && item.acceptsPostings
      && !item.hasChildren && item.subtype !== 'MAIN_GROUP' && item.subtype !== 'GROUP')
    .map((item) => item.id)), [accounts]);
  const unusableCounterRows = rows.slice(1).filter((row) => row.accountId && !usableAccountIds.has(row.accountId));
  const canSave = !accountIssue && date && description.trim() && linesValid && balanced && !saving
    && rows.every((row) => usableAccountIds.has(row.accountId));

  const updateRow = (key: string, patch: Partial<JournalLine>) => {
    setRequestId(newRequestId());
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  };

  const updateDebit = (row: JournalLine, value: string) => updateRow(row.key, {
    debit: value,
    ...(numberValue(value) > 0 ? { credit: '' } : {}),
  });

  const updateCredit = (row: JournalLine, value: string) => updateRow(row.key, {
    credit: value,
    ...(numberValue(value) > 0 ? { debit: '' } : {}),
  });

  const addRow = () => {
    setRequestId(newRequestId());
    setRows((current) => [...current, { key: `counter-${nextKey}`, accountId: '', debit: '', credit: '' }]);
    setNextKey((value) => value + 1);
  };

  const removeRow = (key: string) => {
    if (rows.length <= 2) return;
    setRequestId(newRequestId());
    setRows((current) => current.filter((row) => row.key !== key));
  };

  const save = async () => {
    if (!canSave) return;
    const actionToken = beginNotificationAction();
    setAttempted(true);
    setSaving(true);
    try {
      const result = await contabilidadService.createManualJournal({
        date,
        description: description.trim(),
        requestId,
        currency,
        manualReference: manualReference.trim() || undefined,
        branchId: branchId || undefined,
        lines: rows.map((row) => ({
          accountId: row.accountId,
          debit: numberValue(row.debit),
          credit: numberValue(row.credit),
          costCenterId: row.costCenterId,
        })),
      });
      toast.success(`Borrador creado${result?.number ? ` · ${result.number}` : ''}. Puedes revisarlo en el Diario.`);
      completeNotificationAction(actionToken);
      onDone();
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo crear el borrador manual.');
      failNotificationAction(actionToken);
    } finally {
      setSaving(false);
    }
  };

  const accountOptions = accounts.filter((item) => usableAccountIds.has(item.id)).map((item) => ({
    label: `${item.code} · ${item.name}`,
    value: item.id,
  }));

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nuevo ajuste manual · {account.code}</DialogTitle>
          <DialogDescription>
            Se guardará como borrador. Cada línea lleva Debe o Haber y el asiento debe quedar cuadrado antes de guardarlo.
          </DialogDescription>
        </DialogHeader>

        {accountIssue && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {accountIssue}
          </p>
        )}

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="manual-journal-date">Fecha contable</Label>
            <Input id="manual-journal-date" type="date" value={date} disabled={saving || attempted} onChange={(event) => { setDate(event.target.value); setRequestId(newRequestId()); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="manual-journal-reference">Referencia del comprobante (opcional)</Label>
            <Input id="manual-journal-reference" maxLength={150} value={manualReference} disabled={saving || attempted} onChange={(event) => { setManualReference(event.target.value); setRequestId(newRequestId()); }} placeholder="Factura, comprobante o referencia interna" />
          </div>
          <CurrencySelector
            value={currency}
            onChange={(nextCurrency) => { setCurrency(nextCurrency); setRequestId(newRequestId()); }}
            baseCurrency={baseCurrency}
            exchangeRate={exchangeRate}
            label="Moneda del ajuste"
            disabled={saving || attempted}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="manual-journal-description">Motivo</Label>
          <Input id="manual-journal-description" maxLength={300} value={description} disabled={saving || attempted} onChange={(event) => { setDescription(event.target.value); setRequestId(newRequestId()); }} placeholder="Explica por qué se registra el ajuste" />
        </div>

        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1fr)_130px_130px_40px] gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:grid">
            <span>Cuenta</span><span className="text-right">Debe ({currency})</span><span className="text-right">Haber ({currency})</span><span />
          </div>
          {rows.map((row, index) => (
            <div key={row.key} className="grid grid-cols-1 items-end gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_130px_130px_40px] sm:border-0 sm:p-0" data-testid={`manual-journal-row-${index}`}>
              {index === 0 ? (
                <div className="min-w-0 space-y-1.5">
                  <Label>Cuenta inicial</Label>
                  <div className="flex h-10 min-w-0 items-center rounded-md border border-border bg-muted/30 px-3 text-sm font-medium" title={`${account.code} · ${account.name}`}>
                    <span className="truncate">{account.code} · {account.name}</span>
                  </div>
                </div>
              ) : (
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={`manual-journal-account-${row.key}`}>Contrapartida {index}</Label>
                  <Combobox
                    options={accountOptions}
                    value={row.accountId}
                    onChange={(value) => updateRow(row.key, { accountId: value })}
                    disabled={saving || attempted}
                    className="h-10"
                    placeholder="Selecciona una cuenta"
                    searchPlaceholder="Buscar cuenta..."
                    emptyMessage="No hay cuentas habilitadas para movimientos manuales"
                    ariaLabel={`Cuenta de la línea ${index + 1}`}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor={`manual-journal-debit-${row.key}`} className="sm:sr-only">Debe</Label>
                <Input id={`manual-journal-debit-${row.key}`} type="number" min="0" step="0.01" inputMode="decimal" className="text-right tabular-nums" value={row.debit} disabled={saving || attempted} onChange={(event) => updateDebit(row, event.target.value)} placeholder={`Debe (${currency})`} aria-label={`Debe de línea ${index + 1} en ${currency}`}  currencyPrecision/>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`manual-journal-credit-${row.key}`} className="sm:sr-only">Haber</Label>
                <Input id={`manual-journal-credit-${row.key}`} type="number" min="0" step="0.01" inputMode="decimal" className="text-right tabular-nums" value={row.credit} disabled={saving || attempted} onChange={(event) => updateCredit(row, event.target.value)} placeholder={`Haber (${currency})`} aria-label={`Haber de línea ${index + 1} en ${currency}`}  currencyPrecision/>
              </div>
              <Button type="button" variant="ghost" size="icon" className="size-10" onClick={() => removeRow(row.key)} disabled={saving || attempted || rows.length <= 2 || index === 0} aria-label={`Quitar línea ${index + 1}`}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={saving || attempted}>
            <Plus className="mr-1 size-4" /> Agregar contrapartida
          </Button>
        </div>

        {unusableCounterRows.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Habilita la captura manual y los movimientos de cada cuenta seleccionada antes de guardar el asiento.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
          <span>Moneda del ajuste · {currency}</span>
          <span>Debe {money(totals.debit, currency)} · Haber {money(totals.credit, currency)}</span>
          {currency !== baseCurrency && <span className="text-xs text-muted-foreground">En base {baseCurrency}: Debe {money(baseTotals.debit, baseCurrency)} · Haber {money(baseTotals.credit, baseCurrency)}</span>}
          <strong className={balanced ? 'text-emerald-600' : 'text-destructive'}>
            {balanced ? 'Cuadrado' : `Diferencia ${money(Math.abs(totals.debit - totals.credit), currency)}`}
          </strong>
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={() => { void save(); }} disabled={!canSave}>
            {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
            Guardar borrador
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
