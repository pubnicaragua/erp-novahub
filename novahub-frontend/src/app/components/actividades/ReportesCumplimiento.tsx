import { Table } from "@/app/components/ui/table";
import { Fragment, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Download, Info, ListTodo, Target, Users, XCircle } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { DateField } from '../ui/DateField';
import { DateTimePickerField } from '../ui/DateTimePickerField';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Skeleton } from '../ui/skeleton';
import { SalesKpiCard } from '../ventas/SalesKpiCard';
import { EmptyState, ErrorState } from '../organizacion/OrgBits';
import { ActivityDetailSheet } from './ActivityDetailSheet';
import { cn } from '../ui/utils';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { performanceService, type CompliancePerson, type ComplianceReport, type ComplianceTask } from '../../services/performance.service';
import { organizacionService } from '../../services/organizacion.service';
import { tasksService } from '../../services/actividades.service';
import { toast } from '@/app/services/toast';
import { createReportWorkbook } from '../../utils/reportWorkbook';
import { buildDatedDownloadFileName } from '../../utils/exportFileNames';
import {
  OUTCOME_INFO, complianceRows, coverageNotice, dateTimeLabel, groupByOutcome, pctLabel, pctTone, presetRange, type CompliancePreset,
} from './complianceView';

interface PersonOption { id: string; name: string }

const TONE_TEXT = { good: 'text-emerald-700 dark:text-emerald-300', warn: 'text-amber-700 dark:text-amber-300', bad: 'text-rose-700 dark:text-rose-300', none: 'text-muted-foreground' };
const OUTCOME_TONE: Record<string, string> = {
  MISSING: 'bg-rose-500/10 text-rose-700 dark:text-rose-300', LATE: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  ON_TIME_RETURNED: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', CARRIED: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  ON_TIME: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', NO_DEADLINE: 'bg-muted text-muted-foreground', PAUSED: 'bg-muted text-muted-foreground', NOT_DUE: 'bg-muted text-muted-foreground',
};

function TaskRow({ task, zone, onOpen, onSetDeadline }: { task: ComplianceTask; zone: string; onOpen: (id: string) => void; onSetDeadline?: (task: ComplianceTask) => void }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/40 px-3 py-2 first:border-t-0" data-testid={`activities-compliance-task-${task.outcome}`}>
      <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 flex-1 basis-64 break-words text-left text-[13px] font-medium text-primary underline-offset-2 hover:underline [overflow-wrap:anywhere] dark:text-accent">{task.title}</button>
      <span className="basis-52 text-[12px] text-muted-foreground">Límite: <span className="font-semibold text-foreground">{task.dueDate ? dateTimeLabel(task.dueDate, zone) : 'sin fecha'}</span></span>
      <span className="basis-52 text-[12px] text-muted-foreground">{task.deliveredAt ? <>Entregada: <span className="font-semibold text-foreground">{dateTimeLabel(task.deliveredAt, zone)}</span></> : 'Sin entregar'}</span>
      <span className="basis-36 text-[12px] text-muted-foreground">
        {task.daysLate > 0 && <span className="font-semibold text-rose-700 dark:text-rose-300">{task.daysLate} {task.daysLate === 1 ? 'día' : 'días'} de atraso </span>}
        {task.errorReturns > 0 && <span className="font-semibold text-amber-700 dark:text-amber-300">{task.errorReturns} {task.errorReturns === 1 ? 'devolución' : 'devoluciones'}</span>}
      </span>
      <span className="w-16 text-right text-[13px] font-black tabular-nums text-foreground">{task.credit === null ? '—' : `${task.credit} %`}</span>
      {task.outcome === 'NO_DEADLINE' && onSetDeadline && (
        <Button type="button" size="sm" variant="outline" className="h-8 rounded-lg text-xs font-bold" onClick={() => onSetDeadline(task)} data-testid="activities-compliance-set-deadline">
          <CalendarClock className="mr-1.5 size-3.5" />Poner fecha límite
        </Button>
      )}
    </li>
  );
}

function PersonDetail({ person, report, onOpen, canSetDeadline, onSetDeadline }: {
  person: CompliancePerson; report: ComplianceReport; onOpen: (id: string) => void; canSetDeadline: (task: ComplianceTask) => boolean; onSetDeadline: (task: ComplianceTask) => void;
}) {
  const groups = groupByOutcome(person.tasks);
  const notice = coverageNotice(person, report);
  return (
    <div className="space-y-3" data-testid="activities-compliance-detail">
      {notice && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-800 dark:text-amber-200" role="status" data-testid="activities-compliance-coverage">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{notice}
        </p>
      )}
      {groups.length === 0 && <EmptyState title="Sin tareas en este período" description="No tiene tareas que venzan en estas fechas ni atrasadas de antes." />}
      {groups.map((group) => (
        <section key={group.outcome} className="min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/30 px-3 py-2">
            <span className={cn('rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider', OUTCOME_TONE[group.outcome])}>{OUTCOME_INFO[group.outcome].label} · {group.tasks.length}</span>
            <span className="text-[11px] text-muted-foreground">{OUTCOME_INFO[group.outcome].hint}</span>
          </header>
          <ul>{group.tasks.map((task) => <TaskRow key={task.id} task={task} zone={report.timeZone} onOpen={onOpen} onSetDeadline={canSetDeadline(task) ? onSetDeadline : undefined} />)}</ul>
        </section>
      ))}
    </div>
  );
}

/** Cumplimiento de tareas «en tiempo y forma» entre dos fechas: el propio para cada persona y el del equipo para quien supervisa. */
export function ReportesCumplimiento({ users, startWithMine = false }: { users: PersonOption[]; /** Llegó desde «Mi cumplimiento»: abre este mes y solo lo propio. */ startWithMine?: boolean }) {
  const { user, canPerform } = useAuth();
  const isAdmin = Boolean(user?.isTenantAdmin || user?.isPlatformAdmin);
  const canSeeEveryone = isAdmin || canPerform('HR_PERFORMANCE', 'view');
  const canSeeTeam = !canSeeEveryone && canPerform('ORGANIZATION_TEAM', 'view');
  const canSeeOthers = canSeeEveryone || canSeeTeam;
  const myId = user?.id ? String(user.id) : '';

  const [preset, setPreset] = useState<CompliancePreset>(startWithMine ? 'THIS_MONTH' : 'LAST_MONTH');
  const [custom, setCustom] = useState(() => presetRange('LAST_MONTH'));
  const range = preset === 'CUSTOM' ? custom : presetRange(preset);
  /** Vacío = todas las personas que puede ver (o solo uno mismo si no supervisa). */
  const [picked, setPicked] = useState<string[]>([]);
  const [onlyMine, setOnlyMine] = useState(startWithMine || !canSeeOthers);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [openTask, setOpenTask] = useState<{ id: string; task: unknown } | null>(null);
  const [deadlineTask, setDeadlineTask] = useState<ComplianceTask | null>(null);
  const [deadline, setDeadline] = useState('');
  const [saving, setSaving] = useState(false);

  const team = useTenantQuery(['organizacion', 'team'], (signal) => organizacionService.getTeam(signal), { enabled: canSeeTeam, staleTime: 30_000 });
  // Lista corta: se arma en cada pintado, sin memorizar.
  const source: PersonOption[] = canSeeEveryone ? users : (team.data ?? []).map((member) => ({ id: member.id, name: member.name }));
  const people: PersonOption[] = (canSeeOthers ? [...source.filter((person) => person.id !== myId), { id: myId, name: user?.name ? `${user.name} (yo)` : 'Yo' }] : [])
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const mine = onlyMine || !canSeeOthers;
  const userIds = mine ? myId : picked.length ? picked.join(',') : undefined;
  const validRange = Boolean(range.from && range.to && range.from <= range.to);
  const query = useTenantQuery<ComplianceReport>(
    ['performance', 'compliance', range.from, range.to, userIds ?? 'all'],
    (signal) => performanceService.getCompliance({ from: range.from, to: range.to, userIds }, signal),
    { enabled: validRange && Boolean(myId), staleTime: 30_000 },
  );
  const report = query.data;
  const single = report && report.people.length === 1 ? report.people[0] : null;

  useEffect(() => {
    if (!openTaskId) return undefined;
    let alive = true;
    tasksService.getById(openTaskId)
      .then((task) => { if (alive) setOpenTask({ id: openTaskId, task }); })
      .catch(() => { if (alive) { toast.error('No se pudo abrir la tarea.'); setOpenTaskId(null); } });
    return () => { alive = false; };
  }, [openTaskId]);

  // La fecha límite solo la cambia quien creó la tarea o un administrador (el backend lo exige igual).
  const canSetDeadline = (task: ComplianceTask) => canPerform('ACTIVITIES_TASKS', 'edit') && (isAdmin || task.createdById === myId);
  const saveDeadline = async () => {
    if (!deadlineTask || !deadline) return;
    try {
      setSaving(true);
      await tasksService.update(deadlineTask.id, { dueDate: new Date(deadline).toISOString() });
      toast.success('Fecha límite guardada');
      setDeadlineTask(null);
      setDeadline('');
      await query.refetch();
    } catch (error) {
      const e = error as { response?: { data?: { message?: string } }; message?: string };
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo guardar la fecha límite');
    } finally {
      setSaving(false);
    }
  };

  const exportExcel = () => {
    if (!report || report.people.length === 0) { toast.info('No hay datos para exportar.'); return; }
    const { summary, detail } = complianceRows(report);
    createReportWorkbook({
      fileName: buildDatedDownloadFileName(['cumplimiento', report.from, report.to], 'xlsx'),
      singleSheet: false,
      sheets: [{ name: 'Resumen', rows: summary }, { name: 'Tareas', rows: detail }],
      filters: { Desde: report.from, Hasta: report.to },
    });
    toast.success('Excel exportado');
  };

  const peopleLabel = picked.length === 0 ? (canSeeEveryone ? 'Todas las personas' : 'Todo mi equipo') : picked.length === 1 ? (people.find((p) => p.id === picked[0])?.name ?? '1 persona') : `${picked.length} personas`;

  return (
    <div className="space-y-5" data-testid="activities-compliance-view">
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        <div className="inline-flex rounded-xl border border-border/50 bg-background/50 p-0.5" role="group" aria-label="Período">
          {([['LAST_MONTH', 'Mes pasado'], ['THIS_MONTH', 'Este mes'], ['CUSTOM', 'Elegir fechas']] as Array<[CompliancePreset, string]>).map(([id, label]) => (
            <Button key={id} type="button" size="sm" variant={preset === id ? 'default' : 'ghost'} aria-pressed={preset === id} className="h-9 rounded-lg px-3 text-xs font-bold" onClick={() => { if (id === 'CUSTOM') setCustom(range); setPreset(id); }} data-testid={`activities-compliance-preset-${id}`}>{label}</Button>
          ))}
        </div>
        <div className="space-y-1">
          <span className="block text-[11px] font-semibold text-muted-foreground">Desde</span>
          <DateField ariaLabel="Desde" value={range.from} maxDate={range.to || undefined} onChange={(value) => { setCustom({ from: value, to: range.to }); setPreset('CUSTOM'); }} className="h-10 w-40 rounded-xl text-xs" />
        </div>
        <div className="space-y-1">
          <span className="block text-[11px] font-semibold text-muted-foreground">Hasta</span>
          <DateField ariaLabel="Hasta" value={range.to} minDate={range.from || undefined} onChange={(value) => { setCustom({ from: range.from, to: value }); setPreset('CUSTOM'); }} className="h-10 w-40 rounded-xl text-xs" />
        </div>
        {canSeeOthers && (
          <>
            <div className="inline-flex rounded-xl border border-border/50 bg-background/50 p-0.5" role="group" aria-label="De quién">
              <Button type="button" size="sm" variant={!onlyMine ? 'default' : 'ghost'} aria-pressed={!onlyMine} className="h-9 rounded-lg px-3 text-xs font-bold" onClick={() => setOnlyMine(false)}><Users className="mr-1.5 size-3.5" />Equipo</Button>
              <Button type="button" size="sm" variant={onlyMine ? 'default' : 'ghost'} aria-pressed={onlyMine} className="h-9 rounded-lg px-3 text-xs font-bold" onClick={() => setOnlyMine(true)} data-testid="activities-compliance-mine">Solo el mío</Button>
            </div>
            {!onlyMine && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="h-10 max-w-64 justify-between gap-2 rounded-xl px-3 text-xs font-bold" data-testid="activities-compliance-people">
                    <span className="truncate">{peopleLabel}</span><ChevronDown className="size-3.5 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-2">
                  <button type="button" className="mb-1 w-full rounded-lg px-2 py-1.5 text-left text-xs font-bold text-primary hover:bg-muted/60" onClick={() => setPicked([])}>{canSeeEveryone ? 'Todas las personas' : 'Todo mi equipo'}</button>
                  <ul className="max-h-64 space-y-0.5 overflow-y-auto">
                    {people.map((person) => (
                      <li key={person.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-muted/60">
                          <Checkbox checked={picked.includes(person.id)} onCheckedChange={(checked) => setPicked((current) => (checked ? [...current, person.id] : current.filter((id) => id !== person.id)))} />
                          <span className="min-w-0 break-words">{person.name}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </PopoverContent>
              </Popover>
            )}
          </>
        )}
        <Button type="button" variant="outline" className="ml-auto h-10 gap-2 rounded-xl px-3 text-xs font-bold" onClick={exportExcel} disabled={!report || report.people.length === 0} data-testid="activities-compliance-export">
          <Download className="size-3.5" />Exportar Excel
        </Button>
      </div>

      {!validRange ? <ErrorState message="La fecha inicial debe ser anterior o igual a la final." />
        : query.isLoading ? <Skeleton className="h-64 w-full" aria-busy="true" />
        : query.isError ? <ErrorState message={(query.error as Error)?.message || 'No se pudo calcular el cumplimiento'} onRetry={() => void query.refetch()} />
        : !report ? null
        : report.people.length === 0 ? <EmptyState title="Sin tareas en este período" description="Nadie tiene tareas que venzan en estas fechas. Prueba con otro período." />
        : single ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <SalesKpiCard title="Cumplimiento" value={pctLabel(single.compliancePct)} icon={Target} kind="indicator" tone={pctTone(single.compliancePct) === 'bad' ? 'bad' : pctTone(single.compliancePct) === 'warn' ? 'warn' : 'default'} sub={`${single.measured} ${single.measured === 1 ? 'tarea cuenta' : 'tareas cuentan'}`} />
              <SalesKpiCard title="En tiempo y forma" value={pctLabel(single.inTimeAndFormPct)} icon={CheckCircle2} kind="indicator" sub={`${single.onTime} sin devoluciones`} />
              <SalesKpiCard title="Tarde o sin entregar" value={single.late + single.missing} icon={XCircle} kind="indicator" tone={single.late + single.missing > 0 ? 'bad' : 'default'} sub={`${single.late} tarde · ${single.missing} sin entregar`} />
              <SalesKpiCard title="Arrastradas" value={single.carried} icon={CalendarClock} kind="indicator" sub="De antes del período" />
              <SalesKpiCard title="Sin fecha límite" value={single.noDeadline} icon={ListTodo} kind="indicator" sub="No se miden" />
            </div>
            <h3 className="text-sm font-black text-foreground">{single.userId === myId ? 'Mis tareas del período' : `Tareas de ${single.name}`}</h3>
            <PersonDetail person={single} report={report} onOpen={setOpenTaskId} canSetDeadline={canSetDeadline} onSetDeadline={(task) => { setDeadline(''); setDeadlineTask(task); }} />
          </>
        ) : (
          <Card className="min-w-0 overflow-hidden rounded-2xl border-border/60">
            {/* Sin esta marca, una regla global le fija un alto y corta el detalle que se despliega. */}
            <div className="overflow-x-auto" data-table-content-sized="true">
              <Table bare responsiveCards={false} copyableCells={false} className="w-full min-w-[920px] text-left text-[13px]" data-testid="activities-compliance-table">
                <thead className="bg-muted/30 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  <tr>{['Persona', 'Cumplimiento', 'En tiempo y forma', 'Cuentan', 'Con devoluciones', 'Tarde', 'Sin entregar', 'Arrastradas', 'Sin fecha'].map((header) => <th key={header} scope="col" className="px-3 py-2.5">{header}</th>)}</tr>
                </thead>
                <tbody>
                  {report.people.map((person) => (
                    <Fragment key={person.userId}>
                      <tr className="cursor-pointer border-t border-border/50 hover:bg-primary/[0.04]" onClick={() => setExpanded((current) => (current === person.userId ? null : person.userId))} data-testid="activities-compliance-person">
                        <th scope="row" className="px-3 py-2.5 font-semibold">
                          <button type="button" aria-expanded={expanded === person.userId} className="flex items-center gap-1.5 text-left">
                            {expanded === person.userId ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                            <span className="break-words">{person.name}</span>
                            {coverageNotice(person, report) && <AlertTriangle className="size-3.5 shrink-0 text-amber-600" aria-label="El período no tiene datos completos" />}
                          </button>
                        </th>
                        <td className={cn('px-3 py-2.5 text-base font-black tabular-nums', TONE_TEXT[pctTone(person.compliancePct)])}>{pctLabel(person.compliancePct)}</td>
                        <td className="px-3 py-2.5 font-semibold tabular-nums">{pctLabel(person.inTimeAndFormPct)}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.measured}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.onTimeReturned}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.late}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.missing}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.carried}</td>
                        <td className="px-3 py-2.5 tabular-nums">{person.noDeadline}</td>
                      </tr>
                      {expanded === person.userId && (
                        <tr><td colSpan={9} className="bg-muted/10 p-3"><PersonDetail person={person} report={report} onOpen={setOpenTaskId} canSetDeadline={canSetDeadline} onSetDeadline={(task) => { setDeadline(''); setDeadlineTask(task); }} /></td></tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
        )}

      {report && (
        <p className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Cuentan las tareas cuya fecha límite cae en el período. A tiempo y sin devoluciones por error vale {report.rules.firstPass} %; con una devolución {report.rules.oneReturn} %; con dos o más {report.rules.manyReturns} %; entregada tarde {report.rules.late} %; sin entregar {report.rules.missing} %. A tiempo es enviarla a revisión antes de la fecha límite. No cuentan las canceladas, las en pausa aprobada, las sin fecha ni las que todavía no vencen. Horas de {report.timeZone}.
        </p>
      )}

      <Dialog open={Boolean(deadlineTask)} onOpenChange={(open) => { if (!open && !saving) setDeadlineTask(null); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-3xl" data-testid="activities-compliance-deadline-dialog">
          <DialogHeader><DialogTitle>Poner fecha límite</DialogTitle></DialogHeader>
          <p className="break-words text-sm text-muted-foreground">{deadlineTask?.title}</p>
          <DateTimePickerField value={deadline} onChange={setDeadline} />
          <p className="text-[11px] text-muted-foreground">Con fecha, la tarea empieza a contar en el cumplimiento del período en que caiga.</p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setDeadlineTask(null)}>Cancelar</Button>
            <Button type="button" disabled={!deadline || saving} onClick={() => void saveDeadline()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ActivityDetailSheet kind="task" item={openTaskId && openTask?.id === openTaskId ? openTask.task : null} onUpdate={() => void query.refetch()} onOpenChange={(open) => { if (!open) setOpenTaskId(null); }} />
    </div>
  );
}
