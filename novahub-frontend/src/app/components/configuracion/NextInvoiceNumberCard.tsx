import { useEffect, useState } from 'react';
import { toast } from '@/app/services/toast';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Input } from '../ui/input';
import { api, getApiErrorMessage } from '../../services/api';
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
    <>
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
    <OtherSeriesCard />
    </>
  );
}

type Series = { prefix: string; label: string; nextNumber: string };

function OtherSeriesCard() {
  const [series, setSeries] = useState<Series[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState('');

  useEffect(() => {
    api.get('/sales/document-numbers').then((rows: any) => setSeries(Array.isArray(rows) ? rows : [])).catch(() => setSeries([]));
  }, []);

  const save = async (item: Series) => {
    setSaving(item.prefix);
    try {
      const result: any = await api.put(`/sales/document-numbers/${item.prefix}`, { next: Number(values[item.prefix]) });
      setSeries((rows) => rows.map((row) => (row.prefix === item.prefix ? { ...row, nextNumber: result.nextNumber } : row)));
      setValues((current) => ({ ...current, [item.prefix]: '' }));
      toast.success(`${item.label}: el próximo será ${result.nextNumber}.`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo fijar el número.'));
    } finally {
      setSaving('');
    }
  };

  if (!series.length) return null;
  return (
    <Card className="border-border/60">
      <CardHeader className="pb-3"><CardTitle className="text-base font-black">Otros consecutivos</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {series.map((item) => (
          <div key={item.prefix} className="flex flex-wrap items-center gap-2">
            <p className="w-56 text-sm">{item.label} <span className="block font-mono text-xs text-muted-foreground">Sigue: {item.nextNumber}</span></p>
            <Input type="number" min={1} step={1} value={values[item.prefix] || ''} onChange={(event) => setValues((current) => ({ ...current, [item.prefix]: event.target.value }))} placeholder="Nuevo número" aria-label={`Próximo número: ${item.label}`} className="w-40" />
            <Button variant="outline" onClick={() => void save(item)} disabled={saving !== '' || !Number.isInteger(Number(values[item.prefix])) || Number(values[item.prefix]) < 1}>{saving === item.prefix ? 'Guardando…' : 'Guardar'}</Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
