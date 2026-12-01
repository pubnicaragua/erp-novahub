import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { useEnabledTenantFeatures } from '../../../hooks/useEnabledTenantFeatures';
import { DINICO_FORMS_FEATURE, DinicoFormButton } from './DinicoFormButton';
import { noteFormData } from './formData';

interface Props {
  invoice: { number?: string; date?: string; currency?: string };
  customer: { name?: string; address?: string; phone?: string };
}

/** Formato impreso de la nota de débito sobre una factura. Solo arma el documento para imprimir: no registra asientos ni cambia saldos. */
export function DebitNoteButton({ invoice, customer }: Props) {
  const enabled = useEnabledTenantFeatures().has(DINICO_FORMS_FEATURE);
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  if (!enabled) return null;
  const total = Number(amount) || 0;
  const data = noteFormData('debit', {
    number: number.trim(), date: new Date().toISOString().slice(0, 10), currency: invoice.currency || 'NIO', invoice: { number: invoice.number },
    items: [{ description: description.trim(), quantity: 1, unitPrice: total, total }],
  }, customer, invoice.date);
  return (
    <>
      <Button type="button" variant="outline" className="gap-2 rounded-xl text-xs" onClick={() => setOpen(true)} data-no-action-lock><FilePlus2 className="size-3.5" aria-hidden="true" />Nota de débito</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto" data-no-action-lock>
          <DialogHeader>
            <DialogTitle>Nota de débito de la factura {invoice.number}</DialogTitle>
            <DialogDescription>Escribe los datos del cargo y abre el formato para ver la vista previa e imprimir. Este formato no genera asientos contables.</DialogDescription>
          </DialogHeader>
          <label className="block text-xs font-semibold">Número de la nota
            <Input value={number} onChange={(event) => setNumber(event.target.value)} className="mt-1 h-9" placeholder="Número del talonario" />
          </label>
          <label className="block text-xs font-semibold">Concepto del cargo
            <Input value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 h-9" placeholder="Ej. Comisión por pago con tarjeta" />
          </label>
          <label className="block text-xs font-semibold">Monto
            <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 h-9" />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cerrar</Button>
            {total > 0 && description.trim() && number.trim() ? <DinicoFormButton kind="note" data={data} /> : <span className="text-xs text-muted-foreground">Completa número, concepto y monto.</span>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
