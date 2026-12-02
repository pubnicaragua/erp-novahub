import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle, BellOff, CheckCircle2, ChevronLeft, ChevronRight, Clock3, FileText, Layers, ListChecks, LogIn, MapPin, MessageCircle,
  MessageSquare, MessageSquareText, PauseCircle, Play, PlayCircle, Receipt, Send, Soup, Sparkles, Undo2, type LucideIcon,
} from 'lucide-react';
import { Button } from '../ui/button';
import { DateField } from '../ui/DateField';
import { Skeleton } from '../ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { SalesKpiCard } from '../ventas/SalesKpiCard';
import { ActivityDetailSheet } from './ActivityDetailSheet';
import { EmptyState, ErrorState } from '../organizacion/OrgBits';
import { cn } from '../ui/utils';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { performanceService, type BlockEventKind, type DayBlocks, type DayHourBlock } from '../../services/performance.service';
import { organizacionService } from '../../services/organizacion.service';
import { tasksService } from '../../services/actividades.service';
import { toast } from '@/app/services/toast';
import { civilToday, longCivilDate, shiftCivilDate } from '../seguimiento/seguimiento.utils';
import { collapseEvents, clock12, EVENT_VERB, formatBlockRange, isQuietBlock, minutesLabel, shareOfHour, type DisplayEvent } from './hourBlocksView';

interface PersonOption { id: string; name: string }

const EVENT_STYLE: Record<BlockEventKind, { icon: LucideIcon; tone: string }> = {
  STARTED: { icon: Play, tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  SUBMITTED: { icon: Send, tone: 'bg-primary/10 text-primary' },
  COMPLETED: { icon: CheckCircle2, tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  RETURNED: { icon: Undo2, tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  PAUSED: { icon: PauseCircle, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  RESUMED: { icon: PlayCircle, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  REPORT: { icon: FileText, tone: 'bg-primary/10 text-primary' },
  COMMENT: { icon: MessageSquare, tone: 'bg-muted text-muted-foreground' },
  SUBTASK: { icon: ListChecks, tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  CHECKIN: { icon: MessageSquareText, tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  CHECKIN_MISSED: { icon: BellOff, tone: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  OPPORTUNITY: { icon: Sparkles, tone: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  VISIT: { icon: MapPin, tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  MESSAGE: { icon: MessageCircle, tone: 'bg-muted text-muted-foreground' },
  INVOICE: { icon: Receipt, tone: 'bg-muted text-muted-foreground' },
};

function EventRow({ event, zone, onOpenTask }: { event: DisplayEvent; zone: string; onOpenTask: (id: string) => void }) {
  const style = EVENT_STYLE[event.kind];
  const Icon = style.icon;
  const isTask = Boolean(event.activityId);
  // Lo que no es de una tarea (pregunta, venta, mensaje) ya dice qué fue en el título.
  const label = isTask || event.kind === 'OPPORTUNITY' || event.kind === 'VISIT' || event.kind === 'INVOICE' ? EVENT_VERB[event.kind] : '';
  const title = event.kind === 'MESSAGE' ? `${event.count} ${event.count === 1 ? 'mensaje' : 'mensajes'} a clientes` : event.title;
  return (
    <li className="flex min-w-0 items-start gap-3" data-testid={`activities-hour-event-${event.kind.toLowerCase()}`}>
      <span className="w-[4.25rem] shrink-0 pt-0.5 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">{clock12(event.at, zone)}</span>
      <span className={cn('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full', style.tone)} aria-hidden="true"><Icon className="size-3.5" /></span>
      <div className="min-w-0 flex-1">
        <p className="min-w-0 break-words text-[13px] leading-5 text-foreground [overflow-wrap:anywhere]">
          {label && <span className="font-semibold">{label} </span>}
          {isTask ? (
            <button type="button" onClick={() => onOpenTask(event.activityId as string)} className="text-left font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:text-accent" title="Abrir la tarea">
              {event.title}
            </button>
          ) : <span>{title}</span>}
        </p>
        {event.detail && <p className="mt-0.5 min-w-0 break-words text-[12px] leading-4 text-muted-foreground [overflow-wrap:anywhere]">{event.kind === 'INVOICE' ? `Total ${event.detail}` : event.detail}</p>}
      </div>
    </li>
  );
}

function BlockCard({ block, zone, onOpenTask }: { block: DayHourBlock; zone: string; onOpenTask: (id: string) => void }) {
  const events = collapseEvents(block.events);
  const range = block.kind === 'BEFORE' ? `Antes de ${clock12(block.to, zone)}` : formatBlockRange(block.from, block.to, zone);
  return (
    <li
      className={cn('min-w-0 rounded-2xl border bg-card p-4 shadow-sm', block.current ? 'border-primary/50 ring-2 ring-primary/15' : 'border-border/60')}
      data-testid="activities-hour-block"
      aria-label={`Bloque ${range}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h4 className="text-sm font-black tabular-nums text-foreground">{range}</h4>
        {block.current && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">Ahora</span>}
        {block.kind === 'BEFORE' && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Antes de marcar la entrada</span>}
        {block.breakMinutes > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300"><Soup className="size-3" aria-hidden="true" />Almuerzo {minutesLabel(block.breakMinutes)}</span>}
        <span className="ml-auto text-[11px] text-muted-foreground">{block.events.length} {block.events.length === 1 ? 'hecho' : 'hechos'}{block.wallMinutes > 0 ? ` · ${minutesLabel(block.wallMinutes)} con cronómetro` : ''}</span>
      </div>

      {block.tasks.length > 0 && (
        <div className="mt-3 space-y-2" data-testid="activities-hour-tasks">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Tiempo en tareas</p>
          <ul className="space-y-1.5">
            {block.tasks.map((task) => (
              <li key={task.activityId} className="flex min-w-0 items-center gap-3">
                <button type="button" onClick={() => onOpenTask(task.activityId)} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-primary underline-offset-2 hover:underline dark:text-accent" title={task.title}>{task.title}</button>
                <div className="hidden h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-muted sm:block" aria-hidden="true"><div className="h-full rounded-full bg-sky-500" style={{ width: `${shareOfHour(task.minutes)}%` }} /></div>
                <span className="w-16 shrink-0 text-right text-[12px] font-semibold tabular-nums text-foreground">{minutesLabel(task.minutes)}</span>
              </li>
            ))}
          </ul>
          {block.parallelMinutes > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg bg-sky-500/10 px-2.5 py-1.5 text-[11px] leading-4 text-sky-800 dark:text-sky-200" data-testid="activities-hour-parallel">
              <Layers className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Trabajó {block.tasks.length > 1 ? 'varias tareas a la vez' : 'con más de un cronómetro a la vez'}: {minutesLabel(block.parallelMinutes)} en paralelo. En esta hora fueron {minutesLabel(block.wallMinutes)} reales y {minutesLabel(block.taskMinutes)} sumando tareas.
            </p>
          )}
        </div>
      )}

      {events.length > 0 && (
        <ol className="mt-3 space-y-2.5 border-t border-border/40 pt-3" aria-label="Lo que hizo en este bloque">
          {events.map((event) => <EventRow key={event.id} event={event} zone={zone} onOpenTask={onOpenTask} />)}
        </ol>
      )}
    </li>
  );
}

type Row = { type: 'block'; block: DayHourBlock } | { type: 'quiet'; from: string; to: string; blocks: number } | { type: 'break'; block: DayHourBlock };

/** Los bloques seguidos sin nada se juntan en una sola línea; así el día no se llena de tarjetas vacías. */
function toRows(blocks: DayHourBlock[]): Row[] {
  const rows: Row[] = [];
  for (const block of blocks) {
    if (!isQuietBlock(block)) {
      rows.push(block.events.length === 0 && block.tasks.length === 0 ? { type: 'break', block } : { type: 'block', block });
      continue;
    }
    const last = rows[rows.length - 1];
    if (last?.type === 'quiet') { last.to = block.to; last.blocks += 1; } else rows.push({ type: 'quiet', from: block.from, to: block.to, blocks: 1 });
  }
  return rows;
}

function Controls({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-wrap items-end gap-3">{children}</div>;
}

/** El día de una persona en bloques de una hora desde su marca de entrada, con todo lo que hizo en cada uno. */
export function ReportesPorHora({ users }: { users: PersonOption[] }) {
  const { user, canPerform } = useAuth();
  const isAdmin = Boolean(user?.isTenantAdmin || user?.isPlatformAdmin);
  const canSeeEveryone = isAdmin || canPerform('HR_PERFORMANCE', 'view');
  const canSeeTeam = !canSeeEveryone && canPerform('ORGANIZATION_TEAM', 'view');
  const myId = user?.id ? String(user.id) : '';
  const [pickedId, setPersonId] = useState('');
  // Mientras nadie elija a otra persona, se muestra el día de quien tiene la sesión.
  const personId = pickedId || myId;
  const [date, setDate] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [openTask, setOpenTask] = useState<{ id: string; task: unknown } | null>(null);

  const team = useTenantQuery(['organizacion', 'team'], (signal) => organizacionService.getTeam(signal), { enabled: canSeeTeam, staleTime: 30_000 });
  const people = useMemo<PersonOption[]>(() => {
    const source: PersonOption[] = canSeeEveryone ? users : canSeeTeam ? (team.data ?? []).map((member) => ({ id: member.id, name: member.name })) : [];
    const others = source.filter((person) => person.id !== myId).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return myId ? [{ id: myId, name: `Yo (${user?.name || 'mi día'})` }, ...others] : others;
  }, [canSeeEveryone, canSeeTeam, team.data, users, myId, user?.name]);

  const query = useTenantQuery<DayBlocks>(
    ['performance', 'day-blocks', personId || 'me', date ?? 'today'],
    (signal) => performanceService.getDayBlocks({ userId: personId && personId !== myId ? personId : undefined, date: date ?? undefined }, signal),
    { staleTime: 30_000, refetchInterval: date === null ? 60_000 : false },
  );
  const data = query.data;
  const current = data?.date;
  const today = data ? civilToday(data.timeZone) : '';
  const isToday = Boolean(current && current === today);

  // Abrir el detalle de una tarea desde un hecho del bloque.
  useEffect(() => {
    if (!openTaskId) return undefined;
    let alive = true;
    tasksService.getById(openTaskId)
      .then((task) => { if (alive) setOpenTask({ id: openTaskId, task }); })
      .catch(() => { if (alive) { toast.error('No se pudo abrir la tarea.'); setOpenTaskId(null); } });
    return () => { alive = false; };
  }, [openTaskId]);

  const rows = useMemo(() => toRows(data?.blocks ?? []), [data?.blocks]);
  const zone = data?.timeZone || 'America/Managua';

  return (
    <div className="space-y-5" data-testid="activities-hour-view">
      <Controls>
        <div className="space-y-1.5">
          <span className="block text-[12px] font-semibold text-foreground">Día</span>
          <div className="flex items-center gap-1">
            <Button type="button" size="icon" variant="outline" aria-label="Día anterior" disabled={!current} onClick={() => current && setDate(shiftCivilDate(current, -1))}><ChevronLeft className="size-4" /></Button>
            <DateField ariaLabel="Elegir un día" value={current ?? ''} maxDate={today || undefined} onChange={(value) => value && setDate(value === today ? null : value)} className="h-10 w-40 rounded-xl text-xs" />
            <Button type="button" size="icon" variant="outline" aria-label="Día siguiente" disabled={!current || isToday} onClick={() => current && setDate(shiftCivilDate(current, 1) >= today ? null : shiftCivilDate(current, 1))}><ChevronRight className="size-4" /></Button>
            <Button type="button" variant={isToday ? 'default' : 'outline'} size="sm" className="h-10 rounded-xl px-3 text-xs font-bold" onClick={() => setDate(null)} data-testid="activities-hour-today">Hoy</Button>
          </div>
        </div>
        {people.length > 1 && (
          <div className="min-w-0 space-y-1.5">
            <span className="block text-[12px] font-semibold text-foreground">Persona</span>
            <Select value={personId} onValueChange={setPersonId}>
              <SelectTrigger className="h-10 w-64 max-w-full rounded-xl text-xs" aria-label="Persona" data-testid="activities-hour-person"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">{people.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        {current && <p className="pb-2.5 text-[13px] font-semibold capitalize text-primary dark:text-foreground" data-testid="activities-hour-date">{longCivilDate(current)}</p>}
      </Controls>

      {query.isLoading ? <Skeleton className="h-64 w-full" aria-busy="true" />
        : query.isError ? <ErrorState message={(query.error as Error)?.message || 'No se pudo cargar el día'} onRetry={() => void query.refetch()} />
        : data ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <SalesKpiCard title="Entrada" value={clock12(data.marks.checkIn, zone)} icon={LogIn} kind="indicator" sub={data.marks.checkOut ? `Salida ${clock12(data.marks.checkOut, zone)}` : data.marks.registered ? 'Jornada abierta' : 'Sin marca de entrada'} />
              <SalesKpiCard title="Con cronómetro" value={minutesLabel(data.totals.wallMinutes)} icon={Clock3} kind="indicator" sub={data.totals.parallelMinutes > 0 ? `${minutesLabel(data.totals.taskMinutes)} sumando tareas` : 'Tiempo real'} />
              <SalesKpiCard title="Tareas trabajadas" value={data.totals.tasks} icon={ListChecks} kind="indicator" sub="Con cronómetro" />
              <SalesKpiCard title="Hechos registrados" value={data.totals.events} icon={FileText} kind="indicator" sub={`${data.totals.activeBlocks} ${data.totals.activeBlocks === 1 ? 'bloque con actividad' : 'bloques con actividad'}`} />
            </div>

            {data.anchorSource === 'FIRST_ACTIVITY' && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-200" role="status" data-testid="activities-hour-no-checkin">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {data.user.name} no marcó entrada este día: los bloques empiezan en la hora en punto de su primera actividad ({clock12(data.anchor, zone)}).
              </p>
            )}

            {data.blocks.length === 0 ? (
              <EmptyState title="Sin actividad este día" description={`${data.user.id === myId ? 'No tienes' : `${data.user.name} no tiene`} marca de entrada ni nada registrado en este día. Prueba con otro día${people.length > 1 ? ' u otra persona' : ''}.`} />
            ) : (
              <ol className="space-y-3" aria-label={`Bloques de una hora del ${data.date}`}>
                {rows.map((row) => {
                  if (row.type === 'block') return <BlockCard key={`${row.block.kind}-${row.block.index}`} block={row.block} zone={zone} onOpenTask={setOpenTaskId} />;
                  if (row.type === 'break') {
                    return (
                      <li key={`break-${row.block.index}`} className={cn('flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-4 py-2 text-[12px]', row.block.current && 'ring-2 ring-primary/15')}>
                        <Soup className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                        <span className="font-semibold tabular-nums">{formatBlockRange(row.block.from, row.block.to, zone)}</span>
                        <span className="text-muted-foreground">Almuerzo · {minutesLabel(row.block.breakMinutes)}</span>
                      </li>
                    );
                  }
                  return (
                    <li key={`quiet-${row.from}`} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-dashed border-border/70 px-4 py-2 text-[12px] text-muted-foreground" data-testid="activities-hour-quiet">
                      <span className="font-semibold tabular-nums">{formatBlockRange(row.from, row.to, zone)}</span>
                      <span>Sin actividad registrada{row.blocks > 1 ? ` (${row.blocks} horas)` : ''}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="text-[11px] text-muted-foreground">Las horas son las de la zona de {data.user.id === myId ? 'tu cuenta' : data.user.name} ({zone}). Los bloques empiezan en la marca de entrada y cada uno dura una hora.</p>
          </>
        ) : null}

      <ActivityDetailSheet kind="task" item={openTaskId && openTask?.id === openTaskId ? openTask.task : null} onUpdate={() => void query.refetch()} onOpenChange={(open) => { if (!open) setOpenTaskId(null); }} />
    </div>
  );
}
