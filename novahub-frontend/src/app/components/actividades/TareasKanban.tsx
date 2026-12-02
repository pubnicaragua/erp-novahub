import React, { useState, useCallback, useMemo } from 'react';
import { motion } from 'motion/react';
import { GripVertical, Eye, Clock, AlertTriangle, Pencil, Users, PauseCircle, PlayCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../ui/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import type { Task } from '../../types';
import { format } from 'date-fns';
import { TaskTraceLine } from './TaskTraceLine';
import { ComplianceChips } from './ComplianceChips';
import { isDeadlineStopped, isPausedTask } from './taskCompliance';
import { assigneeNames, truncateText } from './taskTrace';

export interface TaskKanbanColumn {
  id: string;
  label: string;
  status: string;
  color: string;
  bgBadge: string;
}

const KANBAN_COLUMNS: TaskKanbanColumn[] = [
  { id: 'col_pending', label: 'Pendiente', status: 'PENDING', color: '#3b82f6', bgBadge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  { id: 'col_in_progress', label: 'En Progreso', status: 'IN_PROGRESS', color: '#3b82f6', bgBadge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  // No es un estado guardado: aquí van las tareas pendientes o en progreso que están detenidas con un motivo.
  { id: 'col_paused', label: 'En pausa', status: 'PAUSED', color: '#8b5cf6', bgBadge: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  { id: 'col_waiting_approval', label: 'Por Aprobar', status: 'WAITING_APPROVAL', color: 'var(--primary)', bgBadge: 'bg-primary/10 text-primary' },
  { id: 'col_completed', label: 'Completada', status: 'COMPLETED', color: '#10b981', bgBadge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
];

/** Solo aparece si hay tareas canceladas: antes caían en «Pendiente» y parecían abiertas. */
const CANCELLED_COLUMN: TaskKanbanColumn = { id: 'col_cancelled', label: 'Cancelada', status: 'CANCELLED', color: '#94a3b8', bgBadge: 'bg-muted text-muted-foreground' };
const DEFAULT_TASKS_PER_STATUS_PAGE = 50;
const TASKS_PER_STATUS_OPTIONS = [25, 50, 100, 150] as const;

interface TareasKanbanProps {
  data: Task[];
  onViewDetail: (task: Task) => void;
  onStatusChange: (taskId: string, newStatus: string) => Promise<void>;
  onSubmitApproval?: (task: Task) => void;
  onApprove?: (task: Task) => void;
  onComplete?: (task: Task) => void;
  canMoveToStatus: (task: Task, status: string) => boolean;
  /** Columnas más bajas cuando se muestra un tablero dentro de cada categoría. */
  compact?: boolean;
  /** Orden de las tarjetas por fecha de creación en cada estado. */
  createdAtOrder?: 'newest' | 'oldest';
  /** Abre la edición de la tarea (el botón solo aparece si se pasa). */
  onEdit?: (task: Task) => void;
  /** Por tarea: solo quien la creó o un administrador puede editarla. */
  canEditTask?: (task: Task) => boolean;
  /** Quién puede pausar o reanudar cada tarea. */
  canPauseTask?: (task: Task) => boolean;
  onPause?: (task: Task) => void;
  onResume?: (task: Task) => void;
}

export const TareasKanban: React.FC<TareasKanbanProps> = ({
  data,
  onViewDetail,
  onStatusChange,
  onSubmitApproval,
  onApprove,
  onComplete,
  canMoveToStatus,
  compact = false,
  createdAtOrder = 'newest',
  onEdit,
  canEditTask,
  canPauseTask,
  onPause,
  onResume,
}) => {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [pageByStatus, setPageByStatus] = useState<Record<string, number>>({});
  const [pageSizeByStatus, setPageSizeByStatus] = useState<Record<string, number | 'all'>>({});

  const handleDragStart = useCallback((e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedTaskId(taskId);
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggedTaskId(null);
    setDragOverColId(null);
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent, colId: string) => {
    e.preventDefault();
    setDragOverColId(colId);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent, colId: string) => {
    e.preventDefault();
    setDragOverColId((prev) => (prev === colId ? null : prev));
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent, targetColumn: TaskKanbanColumn) => {
      e.preventDefault();
      const taskId = e.dataTransfer.getData('text/plain');
      setDraggedTaskId(null);
      setDragOverColId(null);

      if (!taskId) return;
      const task = data.find((t) => String(t.id) === String(taskId));
      if (!task) return;

      const currentStatus = String(task.status || 'PENDING').toUpperCase();
      const targetStatus = targetColumn.status;

      const paused = isPausedTask(task);
      // Soltar en «En pausa» pide el motivo antes de mover nada.
      if (targetStatus === 'PAUSED') {
        if (!paused && onPause && canPauseTask?.(task)) onPause(task);
        return;
      }
      // Sacarla de la pausa hacia su mismo estado es reanudarla. Hacia otro estado, el servidor cierra la pausa solo.
      if (currentStatus === targetStatus) {
        if (paused && onResume && canPauseTask?.(task)) onResume(task);
        return;
      }

      // Special transitions:
      // 1. Dropping into WAITING_APPROVAL triggers approval submission modal
      if (targetStatus === 'WAITING_APPROVAL' && onSubmitApproval && canMoveToStatus(task, targetStatus)) {
        onSubmitApproval(task);
        return;
      }

      // Completed tasks use a dedicated action, with approval reserved for the
      // review column and direct completion available to the assignee flow.
      if (targetStatus === 'COMPLETED') {
        if (currentStatus === 'WAITING_APPROVAL' && onApprove && canMoveToStatus(task, targetStatus)) {
          onApprove(task);
          return;
        }
        if (currentStatus !== 'WAITING_APPROVAL' && onComplete && canMoveToStatus(task, targetStatus)) {
          onComplete(task);
          return;
        }
      }

      if (canMoveToStatus(task, targetStatus)) {
        await onStatusChange(taskId, targetStatus);
      }
    },
    [data, canMoveToStatus, onStatusChange, onSubmitApproval, onApprove, onComplete, canPauseTask, onPause, onResume]
  );

  const columnTasks = useMemo(() => {
    const grouped: Record<string, Task[]> = {
      PENDING: [],
      IN_PROGRESS: [],
      PAUSED: [],
      WAITING_APPROVAL: [],
      COMPLETED: [],
      CANCELLED: [],
    };

    data.forEach((task) => {
      const status = isPausedTask(task) ? 'PAUSED' : String(task.status || 'PENDING').toUpperCase();
      if (grouped[status]) {
        grouped[status].push(task);
      } else {
        grouped.PENDING.push(task);
      }
    });

    Object.values(grouped).forEach((tasks) => {
      tasks.sort((left, right) => {
        const leftCreatedAt = Date.parse(left.createdAt);
        const rightCreatedAt = Date.parse(right.createdAt);
        const leftIsValid = Number.isFinite(leftCreatedAt);
        const rightIsValid = Number.isFinite(rightCreatedAt);

        if (!leftIsValid && !rightIsValid) return 0;
        if (!leftIsValid) return 1;
        if (!rightIsValid) return -1;

        return createdAtOrder === 'newest'
          ? rightCreatedAt - leftCreatedAt
          : leftCreatedAt - rightCreatedAt;
      });
    });

    return grouped;
  }, [data, createdAtOrder]);
  const columns = columnTasks.CANCELLED.length > 0 ? [...KANBAN_COLUMNS, CANCELLED_COLUMN] : KANBAN_COLUMNS;

  return (
    <div className={cn(
      'grid min-w-0 grid-flow-col auto-cols-[minmax(16rem,85vw)] grid-rows-1 gap-4 overflow-x-auto p-4 snap-x snap-proximity',
      'md:grid-flow-row md:auto-cols-auto md:grid-cols-2 md:grid-rows-none md:overflow-x-visible md:snap-none',
      columns.length > 5 ? 'lg:grid-cols-3 2xl:grid-cols-6' : 'lg:grid-cols-3 xl:grid-cols-5',
    )}>
      {columns.map((col) => {
        const tasks = columnTasks[col.status] || [];
        const pageSize = pageSizeByStatus[col.status] ?? DEFAULT_TASKS_PER_STATUS_PAGE;
        const effectivePageSize = pageSize === 'all' ? Math.max(tasks.length, 1) : pageSize;
        const totalPages = Math.max(1, Math.ceil(tasks.length / effectivePageSize));
        const currentPage = Math.min(pageByStatus[col.status] || 1, totalPages);
        const pageStart = (currentPage - 1) * effectivePageSize;
        const visibleTasks = tasks.slice(pageStart, pageStart + effectivePageSize);
        const isDragOver = dragOverColId === col.id;

        return (
          <div
            key={col.id}
            onDragOver={(e) => e.preventDefault()}
            onDragEnter={(e) => handleDragEnter(e, col.id)}
            onDragLeave={(e) => handleDragLeave(e, col.id)}
            onDrop={(e) => handleDrop(e, col)}
            className={cn(
              'flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border/50 bg-card/60 p-3 transition-colors duration-200 snap-start',
              compact ? 'h-[min(54vh,34rem)] min-h-[15rem]' : 'h-[min(68vh,40rem)] min-h-[18rem]',
              isDragOver && 'border-primary/60 bg-primary/[0.04] ring-2 ring-primary/20'
            )}
          >
            {/* Column Header */}
            <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-2 flex shrink-0 items-center justify-between border-b border-border/40 bg-card/95 px-5 py-3 backdrop-blur-sm">
              <div className="flex items-center gap-2">
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: col.color }}
                />
                <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                  {col.label}
                </h3>
              </div>
              <Badge variant="outline" className={cn('text-[10px] font-black border-none', col.bgBadge)}>
                {tasks.length}
              </Badge>
            </div>

            {/* Task list in column */}
            <div
              role="region"
              aria-label={`${col.label}: tareas`}
              tabIndex={0}
              className="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto overscroll-contain pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {tasks.length === 0 && (
                <div className="flex h-32 items-center justify-center rounded-2xl border border-dashed border-border/40 text-[11px] text-muted-foreground/60">
                  Sin tareas en esta etapa
                </div>
              )}
              {visibleTasks.map((task) => {
                const isDragging = draggedTaskId === String(task.id);
                const subtasks = task.subtasks || [];
                const completedSubtasks = subtasks.filter((s: any) => s.isCompleted).length;
                const isPaused = isPausedTask(task);
                const deadlineStopped = isDeadlineStopped(task);
                const mayPause = Boolean(canPauseTask?.(task));
                const isOverdue =
                  !deadlineStopped &&
                  task.dueDate &&
                  new Date(task.dueDate).getTime() < Date.now() &&
                  !['COMPLETED', 'CANCELLED'].includes(String(task.status).toUpperCase());

                return (
                  <motion.div
                    key={task.id}
                    layout
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: isDragging ? 0.4 : 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.15 }}
                    draggable={mayPause || [
                      'PENDING', 'IN_PROGRESS', 'WAITING_APPROVAL', 'COMPLETED',
                    ].some((targetStatus) => targetStatus !== String(task.status || 'PENDING').toUpperCase() && canMoveToStatus(task, targetStatus))}
                    onDragStart={(e) => handleDragStart(e as any, String(task.id))}
                    onDragEnd={handleDragEnd}
                    onClick={() => onViewDetail(task)}
                    className={cn(
                      'group cursor-grab active:cursor-grabbing rounded-2xl border border-border/60 bg-card p-3.5 shadow-sm transition-all duration-150',
                      'hover:-translate-y-0.5 hover:shadow-md hover:border-primary/30',
                      isDragging && 'opacity-40 scale-[0.98]'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <GripVertical className="size-3 text-muted-foreground/40 group-hover:text-muted-foreground transition-colors shrink-0" />
                        <p role="heading" aria-level={4} className="line-clamp-2 min-w-0 break-words text-[13px] font-bold leading-[1.15rem] text-foreground" title={task.title}>
                          {truncateText(task.title, 70)}
                        </p>
                      </div>
                    </div>

                    <ComplianceChips task={task} showPauseReason hidePauseBadge className="mb-2" />

                    {task.description && (
                      <p className="text-[11px] text-muted-foreground line-clamp-2 mb-2.5" title={String(task.description)}>
                        {truncateText(task.description, 90)}
                      </p>
                    )}

                    {/* Progress of subtasks */}
                    {subtasks.length > 0 && (
                      <div className="mb-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                          <span>Subtareas</span>
                          <span>
                            {completedSubtasks}/{subtasks.length}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary transition-all duration-300"
                            style={{
                              width: `${(completedSubtasks / subtasks.length) * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Rejection / Approval Banner if applicable */}
                    {task.rejectedReason && col.status === 'IN_PROGRESS' && (
                      <div className="mb-2 rounded-lg bg-rose-500/10 border border-rose-500/20 p-1.5 text-[10px] font-semibold text-rose-600">
                        <AlertTriangle className="size-3 inline mr-1" />
                        Rechazado: {task.rejectedReason}
                      </div>
                    )}

                    <div className="mb-2 space-y-1">
                      <TaskTraceLine task={task as never} />
                      <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground" title={assigneeNames(task as never).join(', ') || 'Sin asignar'}>
                        <Users className="size-3 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 truncate">{assigneeNames(task as never).join(', ') || 'Sin asignar'}</span>
                      </p>
                    </div>

                    {/* Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-2 border-t border-border/40 text-[10px]">
                      <span
                        className={cn(
                          'flex items-center gap-1 text-muted-foreground',
                          isOverdue && 'font-bold text-rose-600'
                        )}
                      >
                        <Clock className="size-3" />
                        {deadlineStopped
                          ? <span className="whitespace-nowrap font-bold text-violet-700 dark:text-violet-300" title={task.dueDate ? `Vencía ${format(new Date(task.dueDate), 'dd/MM HH:mm')}` : undefined}>Plazo detenido</span>
                          : task.dueDate ? format(new Date(task.dueDate), 'dd/MM HH:mm') : 'Sin fecha'}
                      </span>

                      <div className="ml-auto flex items-center gap-1.5">
                        <div className="flex shrink-0 items-center gap-0.5">
                          {mayPause && (isPaused ? onResume : onPause) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title={isPaused ? 'Reanudar tarea' : 'Poner en pausa'}
                              aria-label={isPaused ? 'Reanudar tarea' : 'Poner en pausa'}
                              data-testid={`activities-kanban-${isPaused ? 'resume' : 'pause'}-${task.id}`}
                              className={cn('size-5 shrink-0 rounded-md text-violet-600 transition-opacity hover:text-violet-700 dark:text-violet-300', !isPaused && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isPaused) onResume?.(task); else onPause?.(task);
                              }}
                            >
                              {isPaused ? <PlayCircle className="size-3.5" /> : <PauseCircle className="size-3.5" />}
                            </Button>
                          )}
                          {onEdit && (canEditTask ? canEditTask(task) : true) && !['COMPLETED', 'CANCELLED'].includes(String(task.status || '').toUpperCase()) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Editar tarea"
                              aria-label="Editar tarea"
                              data-testid={`activities-kanban-edit-${task.id}`}
                              className="size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity rounded-md text-muted-foreground hover:text-primary shrink-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEdit(task);
                              }}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Ver detalle"
                            aria-label="Ver detalle"
                            className="size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity rounded-md text-muted-foreground hover:text-primary shrink-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewDetail(task);
                            }}
                          >
                            <Eye className="size-3.5" />
                          </Button>
                        </div>
                        {task.priority && (
                          <span
                            className={cn(
                              'font-black uppercase text-[9px]',
                              task.priority === 'URGENT' && 'text-rose-500',
                              task.priority === 'HIGH' && 'text-amber-500',
                              task.priority === 'MEDIUM' && 'text-blue-500',
                              task.priority === 'LOW' && 'text-slate-500'
                            )}
                          >
                            {task.priority}
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
            <div className="mt-2 flex shrink-0 flex-col gap-1.5 border-t border-border/40 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[10px] text-muted-foreground" aria-live="polite">
                  {tasks.length === 0 ? '0 de 0' : `${pageStart + 1}–${Math.min(pageStart + effectivePageSize, tasks.length)} de ${tasks.length}`}
                </span>
                <Select
                  value={String(pageSize)}
                  onValueChange={(value) => {
                    const nextPageSize = value === 'all' ? 'all' : Number(value);
                    setPageSizeByStatus((current) => ({ ...current, [col.status]: nextPageSize }));
                    setPageByStatus((current) => ({ ...current, [col.status]: 1 }));
                  }}
                >
                  <SelectTrigger className="h-8 w-[76px] shrink-0 rounded-lg px-2 text-[10px] tabular-nums" aria-label={`Tareas por página en ${col.label}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASKS_PER_STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option} value={String(option)} className="min-h-8 text-xs tabular-nums">{option}</SelectItem>
                    ))}
                    <SelectItem value="all" className="min-h-8 text-xs">Todas</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {totalPages > 1 && <div className="flex items-center justify-between gap-2 border-t border-border/30 pt-1">
                <span className="text-[10px] font-medium tabular-nums text-muted-foreground" aria-live="polite">Página {currentPage} de {totalPages}</span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button type="button" variant="outline" size="icon" className="size-7 rounded-lg" aria-label={`Página anterior de ${col.label}`} onClick={() => setPageByStatus((current) => ({ ...current, [col.status]: currentPage - 1 }))} disabled={currentPage <= 1}>
                    <ChevronLeft className="size-4" />
                  </Button>
                  <Button type="button" variant="outline" size="icon" className="size-7 rounded-lg" aria-label={`Página siguiente de ${col.label}`} onClick={() => setPageByStatus((current) => ({ ...current, [col.status]: currentPage + 1 }))} disabled={currentPage >= totalPages}>
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>}
            </div>
          </div>
        );
      })}
    </div>
  );
};
