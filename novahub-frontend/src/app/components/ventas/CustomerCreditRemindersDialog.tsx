import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Info, Mail, MessageCircle, RefreshCw } from 'lucide-react';
import { customerCreditRemindersService } from '../../services/ventas.service';
import { toast } from '@/app/services/toast';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { formatCurrencyAmount } from '../../utils/currency';
import { formatDateOnly } from '../../utils/dateFormat';

type ReminderView = 'CREDIT' | 'LOAN';
type ReminderFilter = 'PENDING' | 'SENT' | 'RESOLVED_BY_PAYMENT' | 'ALL';

const defaultConfig = {
  enabled: false,
  beforeDays: [1],
  dueDayEnabled: false,
  firstOverdueDays: 2,
  repeatOverdueEveryDays: null as number | null,
  upcomingMessage: 'Hola {{cliente}}, tienes un pago que vence mañana.',
  dueTodayMessage: 'Hola {{cliente}}, tienes dos cuotas diarias consecutivas vencidas.',
  overdueMessage: 'Hola {{cliente}}, tienes un pago que continúa pendiente después de su vencimiento.',
};

const filterOptions: Array<{ value: ReminderFilter; label: string }> = [
  { value: 'PENDING', label: 'Pendientes' },
  { value: 'SENT', label: 'Enviados' },
  { value: 'RESOLVED_BY_PAYMENT', label: 'Resueltos' },
  { value: 'ALL', label: 'Todos' },
];

const getRuleLabel = (ruleKey: string) => {
  if (ruleKey === 'DAILY_ESCALATION') return 'Escalado · 3 cuotas diarias';
  if (ruleKey === 'DAILY_FIRST') return '2 cuotas diarias vencidas';
  if (ruleKey === 'PERIODIC_BEFORE') return 'Vence mañana';
  if (ruleKey === 'PERIODIC_FOLLOWUP') return '3 días de atraso';
  return 'Aviso de pago';
};

export function CustomerCreditRemindersDialog({
  open,
  onOpenChange,
  view,
  canConfigure = false,
  canSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: ReminderView;
  canConfigure?: boolean;
  canSend: boolean;
}) {
  const [config, setConfig] = useState<any>(defaultConfig);
  const [filter, setFilter] = useState<ReminderFilter>('PENDING');
  const [reminders, setReminders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);
  const [openedDraftVersions, setOpenedDraftVersions] = useState<Record<string, number>>({});

  const refresh = async () => {
    setLoading(true);
    try {
      const [nextConfig, nextReminders] = await Promise.all([
        canConfigure && view === 'CREDIT' ? customerCreditRemindersService.getConfig() : Promise.resolve(null),
        customerCreditRemindersService.list(view, filter),
      ]);
      if (nextConfig) setConfig({ ...defaultConfig, ...nextConfig });
      setReminders(Array.isArray(nextReminders) ? nextReminders : []);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudieron cargar los avisos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void refresh();
  }, [open, view, filter]);

  const saveConfig = async () => {
    setSaving(true);
    try {
      const result = await customerCreditRemindersService.saveConfig({ ...config, enabled: Boolean(config.enabled) });
      setConfig({ ...defaultConfig, ...(result || {}) });
      toast.success(config.enabled
        ? 'Avisos activados para la cartera vigente y los contratos nuevos.'
        : 'Avisos automáticos desactivados.');
      await refresh();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const openDraft = async (reminder: any, channel: 'WHATSAPP' | 'EMAIL') => {
    const draftWindow = window.open('about:blank', '_blank');
    if (draftWindow) draftWindow.opener = null;
    setBusyReminderId(reminder.id);
    try {
      const draft = await customerCreditRemindersService.openDraft(reminder.id, channel);
      if (Number.isInteger(Number(draft.draftVersion))) {
        setOpenedDraftVersions((current) => ({ ...current, [reminder.id]: Number(draft.draftVersion) }));
      }
      const url = channel === 'WHATSAPP'
        ? `https://wa.me/${String(draft.recipient || '').replace(/\D/g, '')}?text=${encodeURIComponent(draft.message || '')}`
        : `mailto:${encodeURIComponent(draft.recipient || '')}?subject=${encodeURIComponent(`Recordatorio de pago ${draft.documentNumber || ''}`)}&body=${encodeURIComponent(draft.message || '')}`;
      if (draftWindow) draftWindow.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
      await refresh();
      toast.success('Borrador actualizado con el saldo vigente. Confirma el envío después de enviarlo.');
    } catch (error: any) {
      draftWindow?.close();
      await refresh();
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo preparar el borrador.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const confirmSent = async (reminderId: string) => {
    const draftVersion = openedDraftVersions[reminderId];
    if (!Number.isInteger(draftVersion)) {
      toast.error('Vuelve a preparar el borrador antes de confirmar el envío.');
      return;
    }
    setBusyReminderId(reminderId);
    try {
      await customerCreditRemindersService.confirmSent(reminderId, draftVersion);
      setOpenedDraftVersions((current) => {
        const next = { ...current };
        delete next[reminderId];
        return next;
      });
      toast.success('Envío confirmado por el operador. NovaHub no verifica la entrega del canal.');
      await refresh();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo registrar la confirmación.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const title = view === 'LOAN' ? 'Avisos de préstamos' : 'Avisos de créditos';
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!flex !max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] !max-w-3xl !flex-col !overflow-hidden rounded-3xl p-4 sm:w-[calc(100%-2rem)] sm:p-6">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 nh-module-title"><Bell className="size-5 text-primary" /> {title}</DialogTitle>
        <DialogDescription>Revisa un aviso por cliente. NovaHub prepara el borrador; el envío y su confirmación son manuales.</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
        {canConfigure && view === 'CREDIT' && <section className="space-y-3 rounded-2xl border border-border/50 p-4">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="min-w-0"><h3 className="text-xs font-black uppercase tracking-widest">Reglas compartidas de la sucursal</h3><p className="mt-1 text-xs text-muted-foreground">Diaria: primer aviso tras 2 cuotas consecutivas; escala a 3. Semanal, quincenal y mensual: un día antes y un seguimiento a los 3 días de atraso.</p></div>
            <label className="flex shrink-0 items-center gap-2 text-xs font-bold"><input type="checkbox" className="size-4 accent-primary" checked={Boolean(config.enabled)} onChange={(event) => setConfig({ ...config, enabled: event.target.checked })} /> Activa</label>
          </div>
          <p className="text-[11px] text-muted-foreground">Al activar se revisa la cartera vigente. Los contratos nuevos también se incluirán mientras la opción permanezca activa.</p>
          <Button type="button" size="sm" onClick={() => void saveConfig()} disabled={saving || loading}>{saving ? 'Guardando…' : 'Guardar configuración'}</Button>
        </section>}

        <section className="space-y-3">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-xs font-black uppercase tracking-widest">Lista de avisos</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}><RefreshCw className="mr-2 size-3.5" />{loading ? 'Actualizando…' : 'Actualizar'}</Button>
          </div>
          <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border/50 p-1" role="group" aria-label="Filtrar avisos por estado">
            {filterOptions.map((option) => <Button key={option.value} type="button" size="sm" variant={filter === option.value ? 'default' : 'ghost'} aria-pressed={filter === option.value} className="shrink-0 rounded-lg" onClick={() => setFilter(option.value)}>{option.label}</Button>)}
          </div>
          {loading && !reminders.length && <p role="status" className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">Cargando avisos…</p>}
          {!loading && !reminders.length && <p className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">No hay avisos en este estado.</p>}
          {reminders.map((reminder) => {
            const customer = reminder.customer || {};
            const opened = reminder.status === 'OPENED';
            const sent = reminder.status === 'SENT';
            const resolved = reminder.status === 'RESOLVED_BY_PAYMENT';
            const openedDraftIsCurrent = openedDraftVersions[reminder.id] === Number(reminder.draftVersion);
            const hasPhone = Boolean(customer.contactPhone || customer.phone);
            const hasEmail = Boolean(customer.contactEmail || customer.email);
            const totals = Object.entries(reminder.totalsByCurrency || {}) as Array<[string, unknown]>;
            const stateLabel = resolved ? 'Resuelto por pago' : sent ? 'Enviado · confirmado' : opened ? 'Borrador abierto' : 'Pendiente';
            return <article key={reminder.id} className="min-w-0 space-y-3 rounded-xl border border-border/50 bg-muted/10 p-3 sm:p-4">
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0"><p className="break-words text-sm font-black">{customer.name || 'Cliente'}</p><p className="mt-1 text-[10px] font-bold text-primary">{getRuleLabel(String(reminder.ruleKey || ''))}</p></div>
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[9px] font-black uppercase text-primary">{stateLabel}</span>
              </div>
              <div className="space-y-1 rounded-lg border border-border/40 bg-background/70 p-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Desglose</p>
                {(reminder.breakdown || []).map((line: any, index: number) => <div key={`${line.installmentId || line.contractNumber}-${index}`} className="flex min-w-0 flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0 break-words text-muted-foreground">{line.contractNumber} · cuota #{line.installmentNumber} · {formatDateOnly(line.dueDate)}</span><span className="shrink-0 font-semibold tabular-nums">{formatCurrencyAmount(Number(line.amount || 0), line.currency || 'NIO')}</span></div>)}
                {!reminder.breakdown?.length && <p className="text-xs text-muted-foreground">No quedan cuotas pendientes.</p>}
                {totals.length > 0 && <div className="mt-2 flex flex-wrap justify-end gap-x-4 gap-y-1 border-t border-border/40 pt-2 text-xs font-black">{totals.map(([currency, amount]) => <span key={currency}>Total {formatCurrencyAmount(Number(amount || 0), currency)}</span>)}</div>}
              </div>
              <details className="rounded-lg bg-background/60 p-3"><summary className="cursor-pointer text-[10px] font-bold text-muted-foreground">Ver mensaje preparado</summary><p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{reminder.messageSnapshot}</p></details>
              {canSend && !sent && !resolved && <div className="flex flex-wrap gap-2">{hasPhone && <Button type="button" variant="outline" size="sm" disabled={busyReminderId === reminder.id} onClick={() => void openDraft(reminder, 'WHATSAPP')}><MessageCircle className="mr-2 size-3.5" /> WhatsApp</Button>}{hasEmail && <Button type="button" variant="outline" size="sm" disabled={busyReminderId === reminder.id} onClick={() => void openDraft(reminder, 'EMAIL')}><Mail className="mr-2 size-3.5" /> Correo</Button>}{opened && openedDraftIsCurrent && <Button type="button" size="sm" disabled={busyReminderId === reminder.id} onClick={() => void confirmSent(reminder.id)}><CheckCircle2 className="mr-2 size-3.5" /> Confirmar que lo envié</Button>}{opened && !openedDraftIsCurrent && <p role="status" className="w-full text-[10px] text-amber-700 dark:text-amber-300">El aviso se actualizó. Vuelve a abrir el borrador antes de confirmar.</p>}{!hasPhone && !hasEmail && <p className="text-[10px] text-muted-foreground">Agrega teléfono o correo al cliente para preparar el aviso.</p>}</div>}
            </article>;
          })}
          <p className="flex items-start gap-2 text-[10px] text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />Los enlaces abren el canal disponible; respeta las políticas del canal. «Enviado» registra tu confirmación, no verifica entrega.</p>
        </section>
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
