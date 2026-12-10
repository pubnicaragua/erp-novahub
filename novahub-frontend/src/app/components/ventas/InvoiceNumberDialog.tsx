import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

/** Pide el número de la factura impresa al convertir una orden en factura. */
export function InvoiceNumberDialog({ open, orderNumber, onConfirm, onCancel }: { open: boolean; orderNumber?: string; onConfirm: (number: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState('FAC-');
  useEffect(() => { if (open) setValue('FAC-'); }, [open]);
  const clean = value.trim().toUpperCase();
  const valid = /^[A-Z0-9][A-Z0-9/-]{0,29}$/.test(clean) && !/^[A-Z]*-?$/.test(clean);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Número de la factura</DialogTitle>
          <DialogDescription>{orderNumber ? `Orden ${orderNumber}. ` : ''}Escriba el número que lleva la factura impresa. Ese será el número que quede en el sistema.</DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value.toUpperCase().replace(/[^A-Z0-9/-]/g, ''))}
          onKeyDown={(event) => { if (event.key === 'Enter' && valid) onConfirm(clean); }}
          maxLength={30}
          aria-label="Número de la factura impresa"
          className="font-mono text-base font-bold"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancelar</Button>
          <Button disabled={!valid} onClick={() => onConfirm(clean)}>Crear factura</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
