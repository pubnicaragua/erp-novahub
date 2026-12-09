import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { NativeSelect } from '../../organizacion/OrgBits';
import { BankAccountSelect } from '../../ui/BankAccountSelect';
import { DateField } from '../../ui/DateField';
import { useEnabledTenantFeatures } from '../../../hooks/useEnabledTenantFeatures';
import { useAuth } from '../../../contexts/AuthContext';
import { useTenantQuery, invalidateTenantQueries } from '../../../hooks/useTenantQuery';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../organizacion/organizacion.utils';
import { customerDebitNotesService, type CustomerDebitNote } from '../../../services/customer-debit-notes.service';
import { DINICO_FORMS_FEATURE, DinicoFormButton } from './DinicoFormButton';
import { noteFormData } from './formData';

interface Props {
  invoice: { id?: string; number?: string; date?: string; currency?: string; customerId?: string };
  customer: { name?: string; address?: string; phone?: string };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Nota de débito de DINICO (p. ej. la comisión del POS que el cliente reembolsa). Se registra ya cobrada: genera el asiento
 * (débito al banco o a caja, crédito a comisiones bancarias), queda anulable y luego se imprime en el formato oficial.
 */
export function DebitNoteButton({ invoice, customer }: Props) {
  const enabled = useEnabledTenantFeatures().has(DINICO_FORMS_FEATURE);
  const { canPerform } = useAuth();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ number: '', concept: '', amount: '', date: today(), settlement: 'BANK' as 'BANK' | 'CASH', bankAccountId: '' });
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const notes = useTenantQuery(['customer-debit-notes', invoice.id || ''], (signal) => customerDebitNotesService.list({ invoiceId: invoice.id }, signal), { enabled: enabled && open && Boolean(invoice.id) });
  if (!enabled) return null;
  const total = Number(form.amount) || 0;
  const ready = total > 0 && form.concept.trim() && form.number.trim() && (form.settlement === 'CASH' || form.bankAccountId);
  const printable = (note: Pick<CustomerDebitNote, 'number' | 'date' | 'concept' | 'amount' | 'currency'>) => noteFormData('debit', {
    number: note.number, date: String(note.date).slice(0, 10), currency: note.currency || invoice.currency || 'NIO', invoice: { number: invoice.number },
    items: [{ description: note.concept, quantity: 1, unitPrice: note.amount, total: note.amount }],
  }, customer, invoice.date);

  const save = async () => {
    if (!invoice.customerId) { toast.error('La factura no tiene cliente.'); return; }
    setSaving(true);
    try {
      await customerDebitNotesService.create({ number: form.number.trim(), customerId: invoice.customerId, invoiceId: invoice.id, date: form.date, concept: form.concept.trim(), amount: total, settlement: form.settlement, bankAccountId: form.settlement === 'BANK' ? form.bankAccountId : undefined });
      toast.success('Nota de débito registrada con su asiento');
      setForm({ ...form, number: '', concept: '', amount: '' });
      await invalidateTenantQueries(client);
      await notes.refetch();
    } catch (error) { toast.error(errorMessage(error)); } finally { setSaving(false); }
  };
  const cancel = async (note: CustomerDebitNote) => {
    if (reason.trim().length < 3) { toast.error('Escriba el motivo de la anulación.'); return; }
    try { await customerDebitNotesService.cancel(note.id, reason.trim()); toast.success('Nota anulada y asiento revertido'); setReason(''); await invalidateTenantQueries(client); await notes.refetch(); } catch (error) { toast.error(errorMessage(error)); }
  };

  return (
    <>
      <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs" onClick={() => setOpen(true)} data-no-action-lock><FilePlus2 className="size-3.5" aria-hidden="true" />Nota de débito</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto" data-no-action-lock>
          <DialogHeader>
            <DialogTitle>Notas de débito de la factura {invoice.number}</DialogTitle>
            <DialogDescription>Registre el cargo que el cliente ya pagó (por ejemplo la comisión del POS). Se genera el asiento: débito al banco o a caja y crédito a la cuenta de comisiones bancarias. Luego imprima el formato oficial.</DialogDescription>
          </DialogHeader>
          {canPerform('SALES_CREDIT_NOTES', 'create') && (
            <div className="space-y-2 rounded-xl border border-border/60 p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">Número de la nota<Input value={form.number} onChange={(event) => setForm({ ...form, number: event.target.value })} className="mt-1 h-9" placeholder="Del talonario" /></label>
                <label className="block text-xs font-semibold">Fecha<DateField value={form.date} onChange={(date) => setForm({ ...form, date })} className="mt-1 h-9" placeholder="Fecha" title="Fecha" /></label>
                <label className="col-span-2 block text-xs font-semibold">Concepto del cargo<Input value={form.concept} onChange={(event) => setForm({ ...form, concept: event.target.value })} className="mt-1 h-9" placeholder="Ej. Comisión por pago con tarjeta" /></label>
                <label className="block text-xs font-semibold">Monto<Input type="number" min="0" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} className="mt-1 h-9" /></label>
                <label className="block text-xs font-semibold">El cliente pagó por
                  <NativeSelect value={form.settlement} onChange={(event) => setForm({ ...form, settlement: event.target.value as 'BANK' | 'CASH', bankAccountId: '' })} className="mt-1 h-9"><option value="BANK">Transferencia / banco</option><option value="CASH">Efectivo (caja)</option></NativeSelect>
                </label>
              </div>
              {form.settlement === 'BANK' && <BankAccountSelect currency="NIO" endpoint="/bank-accounts/payment-options" value={form.bankAccountId} onChange={(bankAccountId) => setForm({ ...form, bankAccountId })} label="Banco donde entró la transferencia" required />}
              <Button type="button" onClick={() => void save()} disabled={saving || !ready}>{saving ? 'Registrando…' : 'Registrar nota de débito'}</Button>
            </div>
          )}
          <div className="space-y-2">
            <p className="text-xs font-bold">Notas registradas en esta factura</p>
            {(notes.data || []).map((note) => (
              <div key={note.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs ${note.status === 'CANCELLED' ? 'opacity-50' : ''}`}>
                <div><p className="font-bold">{note.number} · {note.amount.toLocaleString('es-NI', { minimumFractionDigits: 2 })}</p><p className="text-muted-foreground">{note.concept}{note.status === 'CANCELLED' ? ` · ANULADA (${note.cancelReason})` : ''}</p></div>
                {note.status === 'ACTIVE' && (
                  <div className="flex items-center gap-2">
                    <DinicoFormButton kind="note" data={printable(note)} />
                    {canPerform('SALES_CREDIT_NOTES', 'cancel') && <><Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motivo" className="h-8 w-32" /><Button type="button" size="sm" variant="outline" onClick={() => void cancel(note)}>Anular</Button></>}
                  </div>
                )}
              </div>
            ))}
            {!(notes.data || []).length && <p className="text-xs text-muted-foreground">Todavía no hay notas de débito en esta factura.</p>}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cerrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
