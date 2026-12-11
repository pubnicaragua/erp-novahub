import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { invoicesService } from '@/app/services/ventas.service';

/** Pide el número de la factura impresa al convertir una orden en factura. */
export function InvoiceNumberDialog({ open, orderNumber, onConfirm, onCancel }: { open: boolean; orderNumber?: string; onConfirm: (number: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState('FAC-');
  // Se sugiere el siguiente número de la serie configurada; quien factura puede cambiarlo por el impreso.
  useEffect(() => {
    if (!open) return;
    setValue('FAC-');
    let alive = true;
    void invoicesService.getNextNumber().then((next) => { if (alive && next) setValue(String(next).toUpperCase()); }).catch(() => undefined);
    return () => { alive = false; };
  }, [open]);
  const clean = value.trim().toUpperCase();
  const valid = /^[A-Z0-9][A-Z0-9/-]{0,29}$/.test(clean) && !/^[A-Z]*-?$/.test(clean);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Número de la factura</DialogTitle>
          <DialogDescription>{orderNumber ? `Orden ${orderNumber}. ` : ''}Se sugiere el siguiente número de la serie. Si la factura impresa lleva otro, escríbalo: ese quedará y la serie seguirá desde él.</DialogDescription>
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
