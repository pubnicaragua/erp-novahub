import { useEffect, useState } from 'react';
import { toast } from '@/app/services/toast';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { getApiErrorMessage } from '../../services/api';
import { invoicesService } from '../../services/ventas.service';

/** Ajuste temporal de arranque: lo enciende el SuperAdmin por empresa y solo lo ve el administrador. */
export function NextInvoiceNumberCard() {
  const [current, setCurrent] = useState('');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    invoicesService.getNextNumber().then((next) => setCurrent(String(next))).catch(() => setCurrent(''));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const result = await invoicesService.setNextNumber(Number(value));
      setCurrent(result.nextNumber);
      setValue('');
      toast.success(`La próxima factura será ${result.nextNumber}.`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo fijar el número.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-border/60">
      <CardHeader className="pb-3"><CardTitle className="text-base font-black">Número de la próxima factura</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Ahora sigue: <span className="font-mono font-bold text-foreground">{current || '—'}</span></p>
        <div className="flex flex-wrap gap-2">
          <Input type="number" min={1} step={1} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Ej: 25937" aria-label="Número de la próxima factura" className="w-48" />
          <Button onClick={() => void save()} disabled={saving || !Number.isInteger(Number(value)) || Number(value) < 1}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
