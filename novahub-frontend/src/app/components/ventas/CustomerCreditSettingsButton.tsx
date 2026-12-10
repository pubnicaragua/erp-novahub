import { useState } from 'react';
import { CalendarDays, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { DateField } from '../ui/DateField';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { customerCreditCalendarService, type CustomerCreditHoliday } from '../../services/ventas.service';
import { toast } from '@/app/services/toast';

const unwrap = (value: any) => value?.data?.data ?? value?.data ?? value;
const dateOnly = (value: string) => String(value || '').slice(0, 10);

/** Calendario de feriados por sucursal, compartido por Créditos y Préstamos. */
export function CustomerCreditSettingsButton({ canEdit }: { canEdit: boolean }) {
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [holidays, setHolidays] = useState<CustomerCreditHoliday[]>([]);
  const [holidayName, setHolidayName] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);
  const [holidaySaving, setHolidaySaving] = useState(false);

  const refreshHolidays = async () => {
    try {
      const result = unwrap(await customerCreditCalendarService.listHolidays());
      setHolidays(Array.isArray(result) ? result : result?.items || []);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudieron cargar los feriados.');
    }
  };

  const saveHoliday = async () => {
    const name = holidayName.trim();
    if (!name || !holidayDate) return void toast.error('Indica el nombre y la fecha del feriado.');
    setHolidaySaving(true);
    try {
      if (editingHolidayId) await customerCreditCalendarService.updateHoliday(editingHolidayId, { name, date: holidayDate });
      else await customerCreditCalendarService.createHoliday({ name, date: holidayDate });
      await refreshHolidays();
      setHolidayName(''); setHolidayDate(''); setEditingHolidayId(null);
      toast.success(editingHolidayId ? 'Feriado actualizado.' : 'Feriado agregado al calendario de la sucursal.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo guardar el feriado.');
    } finally { setHolidaySaving(false); }
  };

  const deleteHoliday = async (id: string) => {
    try {
      await customerCreditCalendarService.deleteHoliday(id);
      await refreshHolidays();
      toast.success('Feriado eliminado; los planes existentes conservan su calendario.');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo eliminar el feriado.');
    }
  };

  if (!canEdit) return null;

  return <>
    <Button type="button" variant="outline" onClick={() => { setHolidaysOpen(true); void refreshHolidays(); }} className="h-10 rounded-xl px-4 text-[10px] font-black uppercase tracking-widest"><CalendarDays className="mr-2 size-4" /> Feriados</Button>
    <Dialog open={holidaysOpen} onOpenChange={(next) => { setHolidaysOpen(next); if (!next) { setEditingHolidayId(null); setHolidayName(''); setHolidayDate(''); } }}>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader><DialogTitle>Feriados</DialogTitle><DialogDescription>Registra las fechas de la sucursal que se excluyen de los nuevos planes de créditos y préstamos. Los contratos emitidos conservan su calendario.</DialogDescription></DialogHeader>
        {canEdit && <div className="grid gap-3 rounded-xl border border-border/50 bg-muted/10 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(150px,190px)_auto] sm:items-end">
          <div className="space-y-1.5"><Label htmlFor="shared-credit-holiday-name">Nombre del feriado</Label><Input id="shared-credit-holiday-name" maxLength={120} value={holidayName} onChange={(event) => setHolidayName(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="shared-credit-holiday-date">Fecha exacta</Label><DateField id="shared-credit-holiday-date" ariaLabel="Fecha exacta del feriado" value={holidayDate} onChange={setHolidayDate} /></div>
          <div className="flex gap-2"><Button type="button" onClick={() => void saveHoliday()} disabled={holidaySaving}>{editingHolidayId ? 'Actualizar' : 'Agregar'}</Button>{editingHolidayId && <Button type="button" variant="outline" onClick={() => { setEditingHolidayId(null); setHolidayName(''); setHolidayDate(''); }}>Cancelar</Button>}</div>
        </div>}
        <div className="max-h-72 space-y-2 overflow-y-auto">{holidays.length ? holidays.map((holiday) => <div key={holiday.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 p-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{holiday.name}</p><p className="text-xs text-muted-foreground">{dateOnly(holiday.date)}</p></div>{canEdit && <div className="flex shrink-0 gap-2"><Button type="button" variant="outline" size="sm" onClick={() => { setEditingHolidayId(holiday.id); setHolidayName(holiday.name); setHolidayDate(dateOnly(holiday.date)); }}>Editar</Button><Button type="button" variant="ghost" size="icon" aria-label={`Eliminar feriado ${holiday.name}`} onClick={() => void deleteHoliday(holiday.id)}><Trash2 className="size-4" /></Button></div>}</div>) : <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No hay feriados para esta sucursal.</p>}</div>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setHolidaysOpen(false)}>Cerrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
