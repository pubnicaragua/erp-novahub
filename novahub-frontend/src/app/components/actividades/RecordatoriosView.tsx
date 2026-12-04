import React from 'react';
import { useEffect, useState } from 'react';
import { EditableDataTable } from '../ui/EditableDataTable';
import { Reminder } from '../../types';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Plus, Search, Bell, BellRing, BellOff, Clock, Eye, Pencil, Pause, Play, CheckCircle2 } from 'lucide-react';
import { remindersService } from '../../services/actividades.service';
import { usersService } from '../../services/users.service';
import { hrService } from '../../services/hr.service';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from '@/app/services/toast';
import { cn } from '../ui/utils';
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../ui/dialog';
import { ActivityViewHeader } from './ActivityViewHeader';
import { SalesKpiCard } from '../ventas/SalesKpiCard';
import { Label } from '../ui/label';
import { asList, useTenantQuery } from '../../hooks/useTenantQuery';
import { ActivityDetailSheet } from './ActivityDetailSheet';
import { KpiSummaryNotice } from '../ui/KpiSummaryNotice';

type ReminderRepeatUnit = NonNullable<Reminder['repeatUnit']>;
type ReminderFrequency = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';

interface ReminderFormData {
  title: string;
  description: string;
  eventDate: string;
  advanceMinutes: string;
  repeatFrequency: ReminderFrequency;
  repeatInterval: string;
  repeatUnit: ReminderRepeatUnit;
  scope: string;
  selectedUsers: string[];
  selectedDept: string;
  status: string;
}

const emptyReminderForm = (): ReminderFormData => ({
  title: '',
  description: '',
  eventDate: '',
  advanceMinutes: '0',
  repeatFrequency: 'NONE',
  repeatInterval: '1',
  repeatUnit: 'DAYS',
  scope: 'PERSONAL',
  selectedUsers: [],
  selectedDept: '',
  status: 'PENDING',
});

function toDateTimeLocal(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function getReminderFrequency(reminder: Reminder): ReminderFrequency {
  const interval = Number(reminder.repeatInterval);
  if (!interval || !reminder.repeatUnit) return 'NONE';
  if (interval === 1 && reminder.repeatUnit === 'DAYS') return 'DAILY';
  if (interval === 1 && reminder.repeatUnit === 'WEEKS') return 'WEEKLY';
  if (interval === 1 && reminder.repeatUnit === 'MONTHS') return 'MONTHLY';
  return 'CUSTOM';
}

function getPersonalRecipientIds(targetId?: string) {
  if (!targetId) return [];
  try {
    const parsed: unknown = JSON.parse(targetId);
    if (Array.isArray(parsed)) return parsed.map((id) => String(id));
    if (typeof parsed === 'string' && parsed.trim()) return [parsed];
  } catch {
    // Algunos recordatorios antiguos almacenan un solo ID sin JSON.
  }
  return [targetId];
}

const reminderRepeatUnits = {
  MINUTES: ['minuto', 'minutos'],
  HOURS: ['hora', 'horas'],
  DAYS: ['día', 'días'],
  WEEKS: ['semana', 'semanas'],
  MONTHS: ['mes', 'meses'],
} as const;

function reminderRepeatLabel(reminder: Reminder) {
  const interval = reminder.repeatInterval;
  const unit = reminder.repeatUnit;
  if (!interval || !unit || !reminderRepeatUnits[unit]) return null;
  const unitLabel = reminderRepeatUnits[unit][interval === 1 ? 0 : 1];
  return `Cada ${interval === 1 ? '' : `${interval} `}${unitLabel}`;
}

interface RecordatoriosViewProps {
  data: Reminder[];
  loading: boolean;
  summaryError?: boolean;
  onRefresh: () => void;
  notificationTargetId?: string;
  onClearNotificationTarget?: (id: string) => void;
}

export const RecordatoriosView: React.FC<RecordatoriosViewProps> = ({ data, loading, summaryError = false, onRefresh, notificationTargetId, onClearNotificationTarget }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [updatingReminderId, setUpdatingReminderId] = useState<string | null>(null);

  useEffect(() => {
    if (!notificationTargetId) return;
    const reminder = data.find((item) => String(item.id) === notificationTargetId);
    if (reminder) {
      setSelectedReminder(reminder);
      onClearNotificationTarget?.(notificationTargetId);
    } else if (!loading) {
      onClearNotificationTarget?.(notificationTargetId);
    }
  }, [notificationTargetId, data, loading, onClearNotificationTarget]);

  const { canPerform } = useAuth();
  const canViewHr = canPerform('HR', 'view');
  const canEditReminder = canPerform('ACTIVITIES_REMINDERS', 'edit');
  const canChangeReminderStatus = canPerform('ACTIVITIES_REMINDERS', 'changeStatus');
  const canCreateReminder = canPerform('ACTIVITIES_REMINDERS', 'create');
  const usersQuery = useTenantQuery<any[]>(['activities', 'reminder-users'], signal => usersService.getLookup(undefined, signal), {
    enabled: Boolean(isEditorOpen || selectedReminder),
  });
  const departmentsQuery = useTenantQuery<any[]>(['activities', 'department-lookup'], signal => hrService.getDepartmentLookup(signal) as any, {
    enabled: isEditorOpen && canViewHr,
  });
  const availableUsers = asList(usersQuery.data);
  const availableDepts = asList(departmentsQuery.data);

  const [formData, setFormData] = useState<ReminderFormData>(emptyReminderForm);

  const statusOpts = [
    { value: 'PENDING', label: 'Pendiente', color: 'bg-amber-500/10 text-amber-500' },
    { value: 'SENT', label: 'Enviado', color: 'bg-emerald-500/10 text-emerald-500' },
    { value: 'SNOOZED', label: 'Pospuesto', color: 'bg-blue-500/10 text-blue-500' },
    { value: 'PAUSED', label: 'En pausa', color: 'bg-violet-500/10 text-violet-500' },
    { value: 'COMPLETED', label: 'Completado', color: 'bg-emerald-500/10 text-emerald-500' },
    { value: 'CANCELLED', label: 'Cancelado', color: 'bg-rose-500/10 text-rose-500' },
  ];

  const columns = [
    { key: 'title', header: 'Recordatorio', width: '30%', render: (value: unknown, row: Reminder) => (
      <div className="min-w-0 space-y-1">
        <p className="break-words">{String(value || '—')}</p>
        {reminderRepeatLabel(row) && <span className="inline-flex max-w-full rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{reminderRepeatLabel(row)}</span>}
      </div>
    ) },
    { key: 'description', header: 'Mensaje', width: '35%', render: (value: unknown) => <div className="min-w-0 break-words text-xs leading-5 [overflow-wrap:anywhere]">{String(value || '—')}</div> },
    { key: 'reminderDate', header: 'Fecha Aviso', width: '150px', render: (val: any) => val ? format(new Date(val), 'dd/MM/yyyy HH:mm') : '-' },
    {
      key: 'status', header: 'Estado', width: '120px',
      render: (val: any) => { const o = statusOpts.find(x => x.value === (val || '').toUpperCase()); return <Badge variant="outline" className={cn('text-[9px] font-black uppercase px-2 py-0.5 border-none', o?.color || 'bg-muted/20 text-muted-foreground')}>{o?.label || val}</Badge>; }
    },
    {
      key: 'scope', header: 'Alcance', width: '120px',
      render: (val: any) => <span className="text-xs font-medium capitalize">{String(val || 'PERSONAL').toLowerCase()}</span>
    },
  ];

  const openCreate = () => {
    setEditingReminder(null);
    setFormData(emptyReminderForm());
    setIsEditorOpen(true);
  };

  const openEdit = (reminder: Reminder) => {
    setEditingReminder(reminder);
    setFormData({
      ...emptyReminderForm(),
      title: reminder.title || '',
      description: reminder.description || '',
      eventDate: toDateTimeLocal(reminder.eventDate || reminder.reminderDate),
      advanceMinutes: String(reminder.advanceMinutes ?? 0),
      repeatFrequency: getReminderFrequency(reminder),
      repeatInterval: String(reminder.repeatInterval || 1),
      repeatUnit: reminder.repeatUnit || 'DAYS',
      scope: reminder.scope || 'PERSONAL',
      selectedUsers: reminder.scope === 'PERSONAL' ? getPersonalRecipientIds(reminder.targetId) : [],
      selectedDept: reminder.scope === 'DEPARTMENT' ? reminder.targetId || '' : '',
      status: reminder.status || 'PENDING',
    });
    setIsEditorOpen(true);
  };

  const closeEditor = (open: boolean) => {
    setIsEditorOpen(open);
    if (!open) {
      setEditingReminder(null);
      setFormData(emptyReminderForm());
    }
  };

  const changeReminderStatus = async (reminder: Reminder, status: 'PENDING' | 'PAUSED' | 'COMPLETED') => {
    if (!canChangeReminderStatus || updatingReminderId) return;
    setUpdatingReminderId(reminder.id);
    try {
      const updated = await remindersService.update(reminder.id, { status });
      const statusLabel = status === 'PAUSED' ? 'pausado' : status === 'COMPLETED' ? 'finalizado' : 'reanudado';
      toast.success(`Recordatorio ${statusLabel}`);
      setSelectedReminder(current => current?.id === reminder.id ? { ...current, ...updated } : current);
      onRefresh();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar el recordatorio');
    } finally {
      setUpdatingReminderId(null);
    }
  };

  const handleSave = async () => {
    const isEditing = Boolean(editingReminder);
    const mayEditFields = !isEditing || canEditReminder;
    const mayChangeStatus = isEditing && canChangeReminderStatus;
    if ((!isEditing && !canCreateReminder) || (isEditing && !mayEditFields && !mayChangeStatus)) return;
    setIsSaving(true);
    try {
      const payload: Partial<Reminder> = {};
      if (mayEditFields) {
        if (!formData.title.trim()) { toast.error('El título es requerido'); return; }
        if (!formData.eventDate) { toast.error('La fecha y hora son requeridas'); return; }
        const eventDate = new Date(formData.eventDate);
        if (!Number.isFinite(eventDate.getTime())) { toast.error('La fecha y hora no son válidas'); return; }

        let targetId = '';
        if (formData.scope === 'PERSONAL') {
          if (formData.selectedUsers.length === 0) { toast.error('Selecciona al menos un usuario'); return; }
          targetId = JSON.stringify(formData.selectedUsers);
        } else if (formData.scope === 'DEPARTMENT') {
          if (!formData.selectedDept) { toast.error('Selecciona un departamento'); return; }
          targetId = formData.selectedDept;
        } else {
          targetId = 'ALL';
        }

        const advanceMinutes = Number(formData.advanceMinutes);
        if (![0, 15, 30, 60].includes(advanceMinutes)) { toast.error('Selecciona una anticipación válida'); return; }
        const presetUnit: ReminderRepeatUnit | null = formData.repeatFrequency === 'DAILY' ? 'DAYS'
          : formData.repeatFrequency === 'WEEKLY' ? 'WEEKS'
            : formData.repeatFrequency === 'MONTHLY' ? 'MONTHS' : null;
        const customInterval = Number(formData.repeatInterval);
        if (formData.repeatFrequency === 'CUSTOM' && (!Number.isInteger(customInterval) || customInterval < 1 || customInterval > 365)) {
          toast.error('El intervalo debe estar entre 1 y 365');
          return;
        }
        const repeatInterval = formData.repeatFrequency === 'NONE' ? null
          : formData.repeatFrequency === 'CUSTOM' ? customInterval : 1;
        const repeatUnit: ReminderRepeatUnit | null = formData.repeatFrequency === 'CUSTOM' ? formData.repeatUnit : presetUnit;

        Object.assign(payload, {
          title: formData.title.trim(),
          description: formData.description,
          eventDate: eventDate.toISOString(),
          advanceMinutes,
          repeatInterval,
          repeatUnit,
          repeatTimeZone: repeatUnit ? editingReminder?.repeatTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : null,
          scope: formData.scope,
          targetId,
        });
      }
      if (mayChangeStatus) payload.status = formData.status;

      if (editingReminder) {
        await remindersService.update(editingReminder.id, payload);
        toast.success('Recordatorio actualizado');
      } else {
        await remindersService.create({ ...payload, status: 'PENDING' } as Partial<Reminder>);
        toast.success('Recordatorio programado');
      }
      closeEditor(false);
      onRefresh();
    } catch (e: any) { toast.error(e?.response?.data?.message || e?.message || 'Error al guardar recordatorio'); }
    finally { setIsSaving(false); }
  };

  const filtered = data.filter(r => r.title?.toLowerCase().includes(searchTerm.toLowerCase()) || r.description?.toLowerCase().includes(searchTerm.toLowerCase()));
  const kpiRows = loading || summaryError ? [] : filtered;
  const kpis = [
    { title: 'Total Avisos', value: kpiRows.length, icon: Bell, color: 'text-blue-500', bg: 'bg-blue-500/10' },
    { title: 'Pendientes', value: kpiRows.filter(r => (r.status || '').toUpperCase() === 'PENDING').length, icon: Clock, color: 'text-amber-500', bg: 'bg-amber-500/10' },
    { title: 'En pausa', value: kpiRows.filter(r => (r.status || '').toUpperCase() === 'PAUSED').length, icon: Pause, color: 'text-violet-500', bg: 'bg-violet-500/10' },
    { title: 'Completados', value: kpiRows.filter(r => (r.status || '').toUpperCase() === 'COMPLETED').length, icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    { title: 'Enviados', value: kpiRows.filter(r => (r.status || '').toUpperCase() === 'SENT').length, icon: BellRing, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    { title: 'Cancelados', value: kpiRows.filter(r => (r.status || '').toUpperCase() === 'CANCELLED').length, icon: BellOff, color: 'text-rose-500', bg: 'bg-rose-500/10' },
  ];

  return (
    <div className="w-full min-w-0 max-w-full space-y-6 animate-in fade-in duration-500">
      <ActivityViewHeader
        title="Recordatorios"
        tourPrefix="recordatorios-tutorial"
        helpLabel="Qué son los Recordatorios"
        helpTitle="Recordatorios"
        helpDescription="Los recordatorios envían alertas automáticas en la fecha y hora que indiques. Pueden ser globales (para todo el equipo), departamentales o personales."
        dataTitle="Crear recordatorio"
        dataDescription='Haz clic en "Nuevo Aviso". Define el título, mensaje, fecha de envío y alcance (global/departamento/personal).'
        purpose="Avisos automáticos para una persona, un departamento o toda la empresa, en la fecha y hora que indiques."
        actionsTitle="Gestionar"
        actionsDescription="Pausa avisos pendientes, reanúdalos cuando quieras o márcalos como completados para detenerlos definitivamente."
      />

      <div className="space-y-2" data-tour="recordatorios-tutorial-data" aria-busy={loading}>
        <KpiSummaryNotice loading={loading} error={summaryError} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {kpis.map((kpi, i) => (
            <SalesKpiCard key={i} title={kpi.title} value={loading || summaryError ? '—' : kpi.value} icon={kpi.icon} kind="indicator" />
          ))}
        </div>
      </div>

      <div className="erp-list-toolbar flex min-w-0 flex-wrap items-center gap-3" data-tour="recordatorios-tutorial-actions">
        <div className="relative min-w-0 w-full max-w-full sm:w-80"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/40" /><Input placeholder="Buscar..." className="h-10 w-full min-w-0 rounded-xl border-border/50 bg-background/50 pl-9 text-xs" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} /></div>
        {canPerform('ACTIVITIES_REMINDERS', 'create') && (
          <Button data-toolbar-role="primary" variant="default" onClick={openCreate} className="font-black uppercase text-[10px] tracking-widest px-4 h-10 rounded-xl gap-2"><Plus className="size-4" /> Nuevo Aviso</Button>
        )}
      </div>

      <Card className="min-w-0 overflow-hidden rounded-3xl border-border/50 bg-card/80 shadow-sm">
        <EditableDataTable preferenceKey="activities.reminders" showViewLayoutControl showRowEditAction={false} layoutMode="table"
          data={filtered}
          columns={columns}
          onRowClick={(row) => setSelectedReminder(row)}
          isLoading={loading}
          actions={(row: Reminder) => (
            <div className="flex min-w-max items-center justify-end gap-1" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
              {canChangeReminderStatus && (row.status || '').toUpperCase() === 'PENDING' && <>
                <Button type="button" variant="ghost" size="icon" title="Pausar recordatorio" aria-label="Pausar recordatorio" disabled={updatingReminderId === row.id} className="size-8 rounded-lg text-violet-500 hover:bg-violet-500/10" onClick={() => void changeReminderStatus(row, 'PAUSED')}><Pause className="size-4" /></Button>
                <Button type="button" variant="ghost" size="icon" title="Finalizar recordatorio" aria-label="Finalizar recordatorio" disabled={updatingReminderId === row.id} className="size-8 rounded-lg text-emerald-600 hover:bg-emerald-500/10" onClick={() => void changeReminderStatus(row, 'COMPLETED')}><CheckCircle2 className="size-4" /></Button>
              </>}
              {canChangeReminderStatus && (row.status || '').toUpperCase() === 'PAUSED' && <>
                <Button type="button" variant="ghost" size="icon" title="Reanudar recordatorio" aria-label="Reanudar recordatorio" disabled={updatingReminderId === row.id} className="size-8 rounded-lg text-primary hover:bg-primary/10" onClick={() => void changeReminderStatus(row, 'PENDING')}><Play className="size-4" /></Button>
                <Button type="button" variant="ghost" size="icon" title="Finalizar recordatorio" aria-label="Finalizar recordatorio" disabled={updatingReminderId === row.id} className="size-8 rounded-lg text-emerald-600 hover:bg-emerald-500/10" onClick={() => void changeReminderStatus(row, 'COMPLETED')}><CheckCircle2 className="size-4" /></Button>
              </>}
              {(canEditReminder || canChangeReminderStatus) && <Button type="button" variant="ghost" size="icon" title="Editar recordatorio" aria-label="Editar recordatorio" className="size-8 rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary" onClick={() => openEdit(row)}><Pencil className="size-4" /></Button>}
              <Button type="button" variant="ghost" size="icon" title="Ver detalle del recordatorio" aria-label="Ver detalle del recordatorio" className="size-8 rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary" onClick={() => setSelectedReminder(row)}><Eye className="size-4" /></Button>
            </div>
          )}
          showHorizontalControls
        />
      </Card>

      <ActivityDetailSheet
        kind="reminder"
        item={selectedReminder}
        users={availableUsers}
        onOpenChange={(open) => { if (!open) setSelectedReminder(null); }}
      />

      <Dialog open={isEditorOpen} onOpenChange={closeEditor}>
        <DialogContent className="flex w-[calc(100%-2rem)] max-h-[min(90vh,56rem)] min-w-0 flex-col overflow-hidden rounded-3xl border-border/60 bg-background/95 p-0 shadow-2xl sm:max-w-2xl">
          <DialogHeader className="shrink-0 border-b border-border/50 bg-gradient-to-br from-amber-500/10 via-background to-background px-6 py-5 sm:px-8">
            <div className="flex min-w-0 items-start gap-3 pr-6"><div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600"><BellRing className="size-5" /></div><div className="min-w-0"><DialogTitle className="break-words font-black tracking-tight sm:text-lg">{editingReminder ? 'Editar recordatorio' : 'Programar recordatorio'}</DialogTitle><p className="mt-1 break-words text-xs text-muted-foreground">Define cuándo avisar, con qué frecuencia y quién debe recibir la notificación.</p></div></div>
          </DialogHeader>
          <div className="grid min-h-0 min-w-0 flex-1 gap-5 overflow-x-hidden overflow-y-auto px-6 py-6 sm:px-8">
            <div className="space-y-2">
              <Label htmlFor="activity-reminder-title" required className="text-xs font-bold">Título o asunto</Label>
              <Input id="activity-reminder-title" required disabled={Boolean(editingReminder) && !canEditReminder} placeholder="Ej. Reunión de equipo" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} className="h-11 w-full min-w-0 max-w-full rounded-xl bg-background" />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="activity-reminder-date" required className="text-xs font-bold">Fecha y hora del evento</Label>
                <Input id="activity-reminder-date" required disabled={Boolean(editingReminder) && !canEditReminder} type="datetime-local" value={formData.eventDate} onChange={e => setFormData({...formData, eventDate: e.target.value})} className="h-11 w-full min-w-0 max-w-full rounded-xl bg-background" />
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="activity-reminder-advance" className="text-xs font-bold">Anticipación de alerta</Label>
                <select id="activity-reminder-advance" disabled={Boolean(editingReminder) && !canEditReminder} className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.advanceMinutes} onChange={e => setFormData({...formData, advanceMinutes: e.target.value})}>
                  <option value="0">En el momento exacto</option>
                  <option value="15">15 minutos antes</option>
                  <option value="30">30 minutos antes</option>
                  <option value="60">1 hora antes</option>
                </select>
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="activity-reminder-scope" className="text-xs font-bold">Alcance</Label>
                <select id="activity-reminder-scope" disabled={Boolean(editingReminder) && !canEditReminder} className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.scope} onChange={e => setFormData({...formData, scope: e.target.value, selectedUsers: [], selectedDept: ''})}>
                  <option value="PERSONAL">Personal</option>
                  <option value="DEPARTMENT" disabled={!canViewHr && formData.scope !== 'DEPARTMENT'}>Departamento</option>
                  <option value="GLOBAL">Global (Todos)</option>
                </select>
              </div>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="activity-reminder-frequency" className="text-xs font-bold">Frecuencia</Label>
                <select id="activity-reminder-frequency" disabled={Boolean(editingReminder) && !canEditReminder} className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.repeatFrequency} onChange={e => setFormData({...formData, repeatFrequency: e.target.value as ReminderFrequency})}>
                  <option value="NONE">No se repite</option>
                  <option value="DAILY">Cada día</option>
                  <option value="WEEKLY">Cada semana</option>
                  <option value="MONTHLY">Cada mes</option>
                  <option value="CUSTOM">Personalizada</option>
                </select>
              </div>
              {formData.repeatFrequency === 'CUSTOM' && (
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-end gap-2">
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="activity-reminder-repeat-interval" className="text-xs font-bold">Cada</Label>
                    <Input id="activity-reminder-repeat-interval" disabled={Boolean(editingReminder) && !canEditReminder} type="number" min="1" max="365" step="1" value={formData.repeatInterval} onChange={e => setFormData({...formData, repeatInterval: e.target.value})} className="h-11 w-full min-w-0 rounded-xl bg-background" />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="activity-reminder-repeat-unit" className="sr-only">Unidad de repetición</Label>
                    <select id="activity-reminder-repeat-unit" disabled={Boolean(editingReminder) && !canEditReminder} className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.repeatUnit} onChange={e => setFormData({...formData, repeatUnit: e.target.value as ReminderRepeatUnit})}>
                      <option value="MINUTES">Minutos</option>
                      <option value="HOURS">Horas</option>
                      <option value="DAYS">Días</option>
                      <option value="WEEKS">Semanas</option>
                      <option value="MONTHS">Meses</option>
                    </select>
                  </div>
                </div>
              )}
              <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">{formData.repeatFrequency === 'NONE' ? 'El aviso se enviará una sola vez.' : 'El recordatorio seguirá activo y se enviará en cada ocurrencia hasta que lo canceles.'}</p>
            </div>

            {formData.scope === 'PERSONAL' && (
              <div className="min-w-0 space-y-2">
                <Label className="text-xs font-bold">Usuarios destinatarios</Label>
                <div className="max-h-44 min-w-0 space-y-1 overflow-x-hidden overflow-y-auto rounded-xl border border-input bg-muted/[0.12] p-2">
                  {usersQuery.isLoading ? <p className="text-xs text-muted-foreground">Cargando usuarios disponibles...</p> : usersQuery.isError ? <p className="text-xs text-destructive">No se pudieron cargar los usuarios disponibles.</p> : availableUsers.length === 0 && <p className="text-xs text-muted-foreground">No hay usuarios disponibles</p>}
                  {availableUsers.map(u => (
                    <div key={u.id} className="flex min-w-0 items-start gap-2">
                      <input type="checkbox" id={`usr-${u.id}`} disabled={Boolean(editingReminder) && !canEditReminder} checked={formData.selectedUsers.includes(u.id)} onChange={() => {
                        const newU = formData.selectedUsers.includes(u.id) ? formData.selectedUsers.filter(x => x !== u.id) : [...formData.selectedUsers, u.id];
                        setFormData({...formData, selectedUsers: newU});
                      }} className="mt-0.5 shrink-0 rounded border-input" />
                      <label htmlFor={`usr-${u.id}`} className="min-w-0 cursor-pointer break-words text-sm font-medium leading-5 [overflow-wrap:anywhere]">
                        {u.name} ({u.email})
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {formData.scope === 'DEPARTMENT' && (
              <div className="min-w-0 space-y-2">
                <Label className="text-xs font-bold">Seleccionar departamento</Label>
                <select disabled={Boolean(editingReminder) && (!canEditReminder || !canViewHr)} className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.selectedDept} onChange={e => setFormData({...formData, selectedDept: e.target.value})}>
                  <option value="" disabled>Seleccione departamento...</option>
                  {formData.selectedDept && !availableDepts.some(d => d.id === formData.selectedDept) && <option value={formData.selectedDept}>Departamento asignado</option>}
                  {availableDepts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}

            {editingReminder && canChangeReminderStatus && (
              <div className="min-w-0 space-y-2">
                <Label htmlFor="activity-reminder-status" className="text-xs font-bold">Estado</Label>
                <select id="activity-reminder-status" className="flex h-11 w-full min-w-0 max-w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={formData.status} onChange={e => setFormData({ ...formData, status: e.target.value })}>
                  {statusOpts.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
            )}

            <div className="min-w-0 space-y-2">
              <Label className="text-xs font-bold">Detalles adicionales</Label>
              <Input disabled={Boolean(editingReminder) && !canEditReminder} placeholder="Descripción breve..." value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="h-11 w-full min-w-0 max-w-full rounded-xl bg-background" />
            </div>
          </div>
          <DialogFooter className="shrink-0 flex-col-reverse border-t border-border/50 bg-muted/[0.12] px-6 py-4 sm:flex-row sm:px-8">
            <Button variant="outline" disabled={isSaving} className="w-full rounded-xl sm:w-auto" onClick={() => closeEditor(false)}>Cancelar</Button>
            <Button variant="default" disabled={isSaving} className="w-full rounded-xl px-5 sm:w-auto" onClick={handleSave}>{isSaving ? 'Guardando…' : editingReminder ? (canEditReminder ? 'Guardar cambios' : 'Actualizar estado') : 'Guardar recordatorio'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
