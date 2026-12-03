import { useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EditableDataTable } from '../ui/EditableDataTable';
import { Task } from '../../types';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Plus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ListTodo,
  Paperclip,
  Eye,
  Send,
  XCircle,
  Undo2,
  Star,
  Loader2,
  Filter,
  Play,
  RotateCcw,
  HandHelping,
  UserCog,
  Tag,
  UserCheck,
  Gauge,
  Pencil,
  ArrowUp,
  ArrowDown,
  PauseCircle,
  PlayCircle,
  Layers,
  List as ListIcon,
} from 'lucide-react';
import { activityFavoritesService, tasksService } from '../../services/actividades.service';
import { usersService } from '../../services/users.service';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from '@/app/services/toast';
import { cn } from '../ui/utils';
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../ui/dialog';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { storageService } from '../../services/storage.service';
import { asList, invalidateTenantQueries, useTenantQuery } from '../../hooks/useTenantQuery';
import { useLocalStorageState } from '../../hooks/useLocalStorageState';
import { ActivityDetailSheet } from './ActivityDetailSheet';
import { TABLE_LAYOUT_BREAKPOINT, ViewLayoutSelect, useCardsOnlyBelowTableBreakpoint, type ViewLayoutMode } from '../ui/ViewLayoutSelect';
import { TareasKanban } from './TareasKanban';
import { TareasCardsView } from './TareasCardsView';
import { TareasCategoriasView } from './TareasCategoriasView';
import { CategoryGroupedSections } from './CategoryGroupedSections';
import { NewTaskDialog, MAX_TASK_EVIDENCE_FILES, type NewTaskDialogHandle } from './NewTaskDialog';
import { TaskSearchBox } from './TaskSearchBox';
import { MyComplianceButton } from './MyComplianceButton';
import { TaskEditDialog, type TaskEditPatch } from './TaskEditDialog';
import { canEditTaskContent, localDayKey, sortOverdueFirst, truncateText } from './taskTrace';
import { NO_CATEGORY_KEY } from './taskCategoryStats';
import { TaskTraceLine } from './TaskTraceLine';
import { ComplianceChips } from './ComplianceChips';
import { PauseTaskDialog, type PausePayload } from './PauseTaskDialog';
import {
  REBOUND_CATEGORY_OPTIONS,
  canPauseTaskAs,
  displayStatusOf,
  isDeadlineStopped,
  isPausedTask,
  matchesStatusFilter,
  type ReboundCategory,
} from './taskCompliance';
import { groupTasksByCategory } from './taskCategoryGroups';
import { CategoryManagerDialog } from './CategoryManagerDialog';
import { useActivityCategories } from './useActivityCategories';
import { SlaBadge } from './SlaBadge';
import { ReassignTaskModal } from './ReassignTaskModal';


import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { DateField } from '../ui/DateField';
import { KpiSummaryNotice } from '../ui/KpiSummaryNotice';
import { SalesKpiCard } from '../ventas/SalesKpiCard';
import { ActivityViewHeader } from './ActivityViewHeader';
import { TaskSavedViews, type TaskViewFilters } from './TaskSavedViews';
import { TaskProgressCell } from './TaskProgressCell';
import { getTaskProgress } from './actividades.progress';
import {
  readTaskGroupByCategoryPreference,
  readTaskKanbanGroupByCategoryPreference,
  readTaskLayoutPreference,
  writeTaskGroupByCategoryPreference,
  writeTaskKanbanGroupByCategoryPreference,
  writeTaskLayoutPreference,
} from './taskViewPreferences';

interface TareasViewProps {
  data: Task[];
  loading: boolean;
  summaryError?: boolean;
  onRefresh: () => void;
  notificationTargetId?: string;
  onClearNotificationTarget?: (id: string) => void;
}

/** Tareas que se pintan al principio de cada grupo; el resto se pide con «Mostrar más». */
const TASKS_PER_PAGE = 25;
const TASK_EVIDENCE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

/** Subconjunto de `Task` que necesitan los filtros de identidad, responsable y estado. */
type TaskLike = Pick<Task, 'id' | 'status' | 'assignedToId' | 'categoryId'> & {
  assignments?: Array<{ userId?: string | null }>;
};

/** «En pausa», «Vencida» o el estado guardado. */
const getTaskDisplayStatus = (task: any) => displayStatusOf(task || {}, Date.now());

/** Estados finales: el SLA se apaga (§5) y no tiene sentido reasignar ni tomar. */
const isClosedTaskStatus = (task?: TaskLike | null) => {
  const status = String(task?.status || '').toUpperCase();
  return status === 'COMPLETED' || status === 'CANCELLED';
};

/** Responsable efectivo: `assignedToId` y, por compatibilidad, la asignación más reciente. */
const getTaskAssigneeId = (task?: TaskLike | null): string => {
  const direct = String(task?.assignedToId || '').trim();
  if (direct) return direct;
  const assignments = Array.isArray(task?.assignments) ? task.assignments : [];
  const fromAssignments = assignments.find((assignment) => String(assignment?.userId || '').trim());
  return String(fromAssignments?.userId || '').trim();
};

const getTaskAssigneeIds = (task?: TaskLike | null): string[] => [...new Set([
  task?.assignedToId,
  ...(Array.isArray(task?.assignments) ? task.assignments.map((assignment) => assignment?.userId) : []),
].map((value) => String(value || '').trim()).filter(Boolean))];

export const TareasView: React.FC<TareasViewProps> = ({ data, loading, summaryError = false, onRefresh, notificationTargetId, onClearNotificationTarget }) => {
  const { user, canPerform } = useAuth();
  const currentUserId = user?.id ? String(user.id) : null;
  const [searchTerm, setSearchTerm] = useState('');
  const [viewLayoutState, setViewLayoutState] = useState<{ userId: string | null; mode: ViewLayoutMode }>(() => ({
    userId: currentUserId,
    mode: readTaskLayoutPreference(currentUserId),
  }));
  const viewLayout = viewLayoutState.userId === currentUserId
    ? viewLayoutState.mode
    : readTaskLayoutPreference(currentUserId);
  const setViewLayout = (mode: ViewLayoutMode) => {
    setViewLayoutState({ userId: currentUserId, mode });
    writeTaskLayoutPreference(currentUserId, mode);
  };
  const [kanbanGroupingState, setKanbanGroupingState] = useState<{ userId: string | null; groupByCategory: boolean }>(() => ({
    userId: currentUserId,
    groupByCategory: readTaskKanbanGroupByCategoryPreference(currentUserId),
  }));
  const kanbanGroupByCategory = kanbanGroupingState.userId === currentUserId
    ? kanbanGroupingState.groupByCategory
    : readTaskKanbanGroupByCategoryPreference(currentUserId);
  const setKanbanGroupByCategory = (groupByCategory: boolean) => {
    setKanbanGroupingState({ userId: currentUserId, groupByCategory });
    writeTaskKanbanGroupByCategoryPreference(currentUserId, groupByCategory);
  };
  const listLayoutKey = viewLayout === 'cards' ? 'cards' as const : 'table' as const;
  const [listGroupingVersion, setListGroupingVersion] = useState<{ key: string; value: boolean } | null>(null);
  const listGroupingKey = `${currentUserId}:${listLayoutKey}`;
  const listGroupByCategory = listGroupingVersion?.key === listGroupingKey
    ? listGroupingVersion.value
    : readTaskGroupByCategoryPreference(currentUserId, listLayoutKey);
  const setListGroupByCategory = (groupByCategory: boolean) => {
    setListGroupingVersion({ key: listGroupingKey, value: groupByCategory });
    writeTaskGroupByCategoryPreference(currentUserId, listLayoutKey, groupByCategory);
  };
  const [kanbanCreatedAtOrder, setKanbanCreatedAtOrder] = useLocalStorageState<'newest' | 'oldest'>(
    'activities-task-kanban-created-at-order',
    'newest',
    24 * 365,
  );
  const isCompactViewport = useCardsOnlyBelowTableBreakpoint();
  const [isCompactContainer, setIsCompactContainer] = useState(false);
  const filtersContainerRef = useRef<HTMLDivElement>(null);
  const isCardsLayout = viewLayout === 'cards' || (viewLayout === 'table' && (isCompactViewport || isCompactContainer));
  const filterUsesCompactGrid = isCardsLayout || viewLayout === 'kanban' || viewLayout === 'categories';
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [assignedFilter, setAssignedFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  /** Cuántas tareas se pintan por grupo: pintar cientos de filas de golpe vuelve lenta cada acción. */
  const [rowLimitsState, setRowLimitsState] = useState<{ signature: string; limits: Record<string, number> }>({ signature: '', limits: {} });
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('activities-task-groups-collapsed');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map((key) => String(key)) : []);
    } catch {
      return new Set();
    }
  });
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [mineOnly, setMineOnly] = useState<boolean>(false);
  const [favoritesOnly, setFavoritesOnly] = useState<boolean>(false);
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState<string | null>(null);
  const [showFilterPanel, setShowFilterPanel] = useState<boolean>(false);
  const newTaskDialog = useRef<NewTaskDialogHandle>(null);
  const [isCompleteOpen, setIsCompleteOpen] = useState(false);
  const [isApprovalOpen, setIsApprovalOpen] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isReassignOpen, setIsReassignOpen] = useState(false);
  const [reassignTask, setReassignTask] = useState<Task | null>(null);
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [detailTask, setDetailTask] = useState<any>(null);

  const [actionLoading, setActionLoading] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  // Complete & Approval Task form state
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [completeNotes, setCompleteNotes] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [rejectCategory, setRejectCategory] = useState<ReboundCategory | ''>('');
  const [pauseTarget, setPauseTarget] = useState<Task | null>(null);
  const [pauseSaving, setPauseSaving] = useState(false);

  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const queryClient = useQueryClient();
  const taskNotificationQuery = useTenantQuery<Task>(
    ['activities', 'task-notification-target', notificationTargetId || 'none'],
    (signal) => tasksService.getById(String(notificationTargetId), signal),
    {
      enabled: Boolean(notificationTargetId)
        && !loading
        && !data.some((task) => String(task.id) === notificationTargetId)
        && canPerform('ACTIVITIES_TASKS', 'view'),
      retry: false,
    },
  );
  useEffect(() => {
    if (!notificationTargetId) return;
    if (!canPerform('ACTIVITIES_TASKS', 'view')) {
      onClearNotificationTarget?.(notificationTargetId);
      return;
    }

    const task = data.find((item) => String(item.id) === notificationTargetId);
    if (task) {
      setDetailTask(task);
      onClearNotificationTarget?.(notificationTargetId);
      return;
    }
    if (loading || taskNotificationQuery.isPending) return;
    if (taskNotificationQuery.isSuccess && taskNotificationQuery.data) {
      setDetailTask(taskNotificationQuery.data);
      onClearNotificationTarget?.(notificationTargetId);
    } else if (taskNotificationQuery.isError) {
      toast.error('No se encontró la tarea o no tienes acceso para verla.');
      onClearNotificationTarget?.(notificationTargetId);
    }
  }, [notificationTargetId, data, loading, canPerform, taskNotificationQuery.data, taskNotificationQuery.isError, taskNotificationQuery.isPending, taskNotificationQuery.isSuccess, onClearNotificationTarget]);
  // Título, descripción, fechas y subtareas: solo quien creó la tarea o un administrador (igual que el backend).
  const viewerIsAdmin = Boolean(user?.isTenantAdmin || user?.isPlatformAdmin);
  const canEditTask = (task?: Task | null): boolean => Boolean(task) && canEditTaskContent(task as never, { id: currentUserId, isAdmin: viewerIsAdmin, canEdit: canPerform('ACTIVITIES_TASKS', 'edit') });
  const slaNow = useMemo(() => new Date(currentTime), [currentTime]);

  const categoriesApi = useActivityCategories();
  const canCreateTaskCategory = canPerform('ACTIVITIES_TASKS', 'create');
  const canManageTaskCategories = canCreateTaskCategory && canPerform('ACTIVITIES_TASKS', 'edit');
  const favoritesQuery = useTenantQuery<string[]>(['activities', 'favorites'], (signal) => activityFavoritesService.list(signal));
  const favoriteIds = useMemo(() => new Set(asList(favoritesQuery.data).map((id) => String(id))), [favoritesQuery.data]);
  const categoryTaskCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of data) {
      const key = String(task.categoryId || '').trim().toUpperCase();
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [data]);

  const toggleFavorite = async (task: Task) => {
    const id = String(task.id);
    try {
      setTogglingFavoriteId(id);
      await activityFavoritesService.set(id, !favoriteIds.has(id));
      await favoritesQuery.refetch();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo actualizar la favorita');
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  /** Abre «Nueva tarea» con la categoría ya elegida (botón + de cada categoría). */
  const openCreateInCategory = (categoryKey: string | null) => {
    newTaskDialog.current?.open(categoryKey);
  };

  useEffect(() => {
    const element = filtersContainerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const updateCompactState = () => {
      const isCompact = element.getBoundingClientRect().width < TABLE_LAYOUT_BREAKPOINT;
      setIsCompactContainer((current) => current === isCompact ? current : isCompact);
    };
    const observer = new ResizeObserver(updateCompactState);
    observer.observe(element);
    const frame = window.requestAnimationFrame(updateCompactState);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const usersQuery = useTenantQuery<any[]>(
    ['activities', 'task-users'],
    (signal) => usersService.getLookup(undefined, signal),
    {
      enabled: true,
    }
  );
  const employees = asList(usersQuery.data);

  /** Refresca la lista con TanStack Query: la clave viva es `['tenant-module', tenant, ...]`. */
  const refreshTasks = () => {
    invalidateTenantQueries(queryClient);
    onRefresh();
  };

  /** Solo una tarea libre o de otro usuario se puede tomar (§2.2). */
  const canClaimTask = (task?: TaskLike | null): boolean => {
    if (!currentUserId || isClosedTaskStatus(task)) return false;
    if (String(task?.status || '').toUpperCase() === 'WAITING_APPROVAL') return false;
    return !getTaskAssigneeIds(task).includes(currentUserId);
  };

  const isTaskMine = (task?: TaskLike | null): boolean => {
    if (!currentUserId) return false;
    return getTaskAssigneeIds(task).includes(currentUserId);
  };

  const canMoveTaskToStatus = (task: Task, targetStatus: string): boolean => {
    const currentStatus = String(task.status || 'PENDING').toUpperCase();
    if (currentStatus === 'PENDING' && targetStatus === 'IN_PROGRESS') return canPerform('ACTIVITIES_TASKS', 'startTask');
    if (currentStatus === 'IN_PROGRESS' && targetStatus === 'PENDING') return canPerform('ACTIVITIES_TASKS', 'returnTaskToPending');
    if (['PENDING', 'IN_PROGRESS'].includes(currentStatus) && targetStatus === 'WAITING_APPROVAL') return canPerform('ACTIVITIES_TASKS', 'submit');
    if (currentStatus === 'WAITING_APPROVAL' && targetStatus === 'COMPLETED') return canPerform('ACTIVITIES_TASKS', 'approve');
    if (['PENDING', 'IN_PROGRESS'].includes(currentStatus) && targetStatus === 'COMPLETED') return canPerform('ACTIVITIES_TASKS', 'complete');
    return false;
  };

  const pauseViewer = { id: currentUserId || '', isAdmin: viewerIsAdmin, canApprove: canPerform('ACTIVITIES_TASKS', 'approve') };
  const canPauseTask = (task?: Task | null): boolean =>
    Boolean(task) && ['PENDING', 'IN_PROGRESS'].includes(String(task?.status || '').toUpperCase()) && canPauseTaskAs(task as never, pauseViewer);

  const handlePauseTask = async (task: Task, payload: PausePayload) => {
    try {
      setPauseSaving(true);
      await tasksService.pause(String(task.id), payload);
      toast.success('Tarea en pausa. El plazo sigue corriendo hasta que se apruebe.');
      setPauseTarget(null);
      refreshTasks();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo pausar la tarea');
    } finally {
      setPauseSaving(false);
    }
  };

  const handleResumeTask = async (task: Task) => {
    if (!canPauseTask(task)) return;
    try {
      await tasksService.resume(String(task.id));
      toast.success('Tarea reanudada');
      refreshTasks();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo reanudar la tarea');
    }
  };

  const handleClaimTask = async (task: Task) => {
    if (!task?.id || !canPerform('ACTIVITIES_TASKS', 'claim')) return;
    try {
      setClaimingId(task.id);
      await tasksService.claim(task.id);
      toast.success('Tarea tomada. Ahora es tuya.');
      refreshTasks();
    } catch (e: unknown) {
      const failure = e as { response?: { data?: { message?: ReactNode } }; message?: ReactNode } | null;
      toast.error(failure?.response?.data?.message || failure?.message || 'No se pudo tomar la tarea');
    } finally {
      setClaimingId(null);
    }
  };

  const handleOpenReassign = (task: Task) => {
    if (!task?.id || !canPerform('ACTIVITIES_TASKS', 'reassign')) return;
    setReassignTask(task);
    setIsReassignOpen(true);
  };

  const handleReassigned = () => {
    setReassignTask(null);
    refreshTasks();
  };

  const resetFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setPriorityFilter('ALL');
    setAssignedFilter('ALL');
    setCategoryFilter('ALL');
    setFavoritesOnly(false);
    setDateFrom('');
    setDateTo('');
    setMineOnly(false);
  };

  const currentFilters: TaskViewFilters = {
    status: statusFilter, priority: priorityFilter, assigned: assignedFilter, category: categoryFilter,
    dateFrom, dateTo, search: searchTerm, mine: mineOnly,
    layout: viewLayout,
    kanbanGroupByCategory,
    kanbanCreatedAtOrder,
    listGroupByCategory,
  };
  const applyFilters = (filters: TaskViewFilters) => {
    setStatusFilter(filters.status);
    setPriorityFilter(filters.priority);
    setAssignedFilter(filters.assigned);
    setCategoryFilter(filters.category);
    setDateFrom(filters.dateFrom);
    setDateTo(filters.dateTo);
    setSearchTerm(filters.search);
    setMineOnly(filters.mine);
    if (filters.layout) setViewLayout(filters.layout);
    if (typeof filters.kanbanGroupByCategory === 'boolean') setKanbanGroupByCategory(filters.kanbanGroupByCategory);
    if (filters.kanbanCreatedAtOrder) setKanbanCreatedAtOrder(filters.kanbanCreatedAtOrder);
    if (typeof filters.listGroupByCategory === 'boolean') {
      // La distribución recién aplicada todavía no está en el estado: se guarda para la que trae la vista.
      const target = (filters.layout ?? viewLayout) === 'cards' ? 'cards' as const : 'table' as const;
      setListGroupingVersion({ key: `${currentUserId}:${target}`, value: filters.listGroupByCategory });
      writeTaskGroupByCategoryPreference(currentUserId, target, filters.listGroupByCategory);
    }
  };

  const statusOpts = [
    { value: 'PENDING', label: 'Pendiente', color: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
    { value: 'IN_PROGRESS', label: 'En Progreso', color: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
    // Solo para mostrarla: la pausa no es un estado que se elija en la celda.
    { value: 'PAUSED', label: 'En pausa', color: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300' },
    { value: 'WAITING_APPROVAL', label: 'Por Aprobar', color: 'bg-primary/10 text-primary border-primary/20' },
    { value: 'COMPLETED', label: 'Completada', color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
    { value: 'CANCELLED', label: 'Cancelada', color: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
  ];

  const priorityOpts = [
    { value: 'LOW', label: 'Baja', color: 'text-muted-foreground' },
    { value: 'MEDIUM', label: 'Media', color: 'text-primary font-medium' },
    { value: 'HIGH', label: 'Alta', color: 'text-primary font-bold' },
    { value: 'URGENT', label: 'Urgente', color: 'text-primary font-black' },
  ];

  const categoryOpts = [
    ...categoriesApi.active.map((category) => ({ value: category.key, label: category.name, color: '' })),
    { value: '', label: 'Sin categoría', color: '' },
  ];

  const handleUpdate = async (id: string | number, updates: Partial<Task>) => {
    const current = data.find((task) => String(task.id) === String(id));
    if (!current) return;
    if (Object.prototype.hasOwnProperty.call(updates || {}, 'status')) {
      if (!canMoveTaskToStatus(current, String(updates.status || ''))) return;
    } else if (!canPerform('ACTIVITIES_TASKS', 'edit')) return;
    try {
      await tasksService.update(id as string, updates);
      toast.success('Tarea actualizada');
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al actualizar tarea');
    }
  };

  /** Guarda los cambios hechos en «Editar tarea». Solo se envía lo que cambió. */
  const handleSaveEdit = async (task: Task, patch: TaskEditPatch) => {
    if (!canPerform('ACTIVITIES_TASKS', 'edit') || Object.keys(patch).length === 0) return;
    try {
      setSavingEdit(true);
      await tasksService.update(task.id, patch as Partial<Task>);
      toast.success('Tarea actualizada');
      setEditingTask(null);
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'No se pudo guardar la tarea');
    } finally {
      setSavingEdit(false);
    }
  };

  /** Serializa los campos personalizados del formulario al objeto plano de §7. */
  const appendApprovalEvidenceFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    const available = Math.max(0, MAX_TASK_EVIDENCE_FILES - evidenceFiles.length);
    const accepted = incoming.slice(0, available);
    if (accepted.length > 0) setEvidenceFiles((current) => [...current, ...accepted].slice(0, MAX_TASK_EVIDENCE_FILES));
    if (accepted.length < incoming.length) toast.error('Puedes adjuntar hasta 10 archivos por envío.');
    if (accepted.length > 0) toast.success(accepted.length === 1 ? 'Archivo agregado a la evidencia.' : `${accepted.length} archivos agregados a la evidencia.`);
  };

  const handleApprovalPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    if (actionLoading) return;
    const filesFromItems = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.toLowerCase().startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    const pastedImages = filesFromItems.length > 0
      ? filesFromItems
      : Array.from(event.clipboardData.files).filter((file) => file.type.toLowerCase().startsWith('image/'));
    if (pastedImages.length === 0) return;

    event.preventDefault();
    const supportedImages = pastedImages
      .filter((file) => TASK_EVIDENCE_IMAGE_TYPES.has(file.type.toLowerCase()))
      .map((file, index) => {
        if (file.name.trim()) return file;
        const extension = file.type.toLowerCase().slice('image/'.length).replace('jpeg', 'jpg');
        return new File([file], `captura-portapapeles-${Date.now()}-${index + 1}.${extension}`, {
          type: file.type,
          lastModified: Date.now(),
        });
      });

    if (supportedImages.length < pastedImages.length) {
      toast.error('Solo se aceptan capturas PNG, JPEG, WebP, GIF o AVIF.');
    }
    appendApprovalEvidenceFiles(supportedImages);
  };

  /** Sube los archivos elegidos (y el enlace, si lo hay) y los devuelve en el formato que reciben completar y enviar a aprobación. */
  const collectEvidence = async (taskId: string) => {
    const files: Array<{ url: string; name: string; size?: number; type?: string }> = [];
    for (const file of evidenceFiles) {
      const uploaded = await storageService.uploadFile('task-evidence', file, { folder: taskId });
      files.push({ url: uploaded.uri, name: file.name, size: file.size, type: file.type });
    }
    const link = evidenceUrl.trim();
    if (link) files.push({ url: link, name: link.length > 60 ? `${link.slice(0, 57)}…` : link });
    return files;
  };

  const handleCompleteTask = async () => {
    if (!selectedTask || !canPerform('ACTIVITIES_TASKS', 'complete')) return;
    try {
      setActionLoading(true);
      const files = await collectEvidence(selectedTask.id);
      await tasksService.complete(selectedTask.id, { files, notes: completeNotes.trim() || undefined });
      toast.success('Tarea completada. Tu reporte de cierre quedó guardado.');
      setIsCompleteOpen(false);
      setEvidenceUrl('');
      setEvidenceFiles([]);
      setCompleteNotes('');
      setSelectedTask(null);
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al completar la tarea');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmitApproval = async () => {
    if (!selectedTask || !canPerform('ACTIVITIES_TASKS', 'submit')) return;
    try {
      setActionLoading(true);
      const files = await collectEvidence(selectedTask.id);
      await tasksService.submitApproval(selectedTask.id, {
        files,
        notes: approvalNotes.trim(),
      });
      toast.success('Tarea enviada para aprobación. Tu reporte quedó guardado.');
      setIsApprovalOpen(false);
      setEvidenceUrl('');
      setEvidenceFiles([]);
      setApprovalNotes('');
      setSelectedTask(null);
      onRefresh();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al enviar a aprobación');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveTask = async (task: Task) => {
    if (!canPerform('ACTIVITIES_TASKS', 'approve')) return;
    try {
      await tasksService.approve(String(task.id));
      toast.success('Tarea aprobada y completada');
      onRefresh();
      if (detailTask?.id === task.id) setDetailTask(null);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al aprobar tarea');
    }
  };

  const handleRejectTask = async () => {
    if (!selectedTask || !canPerform('ACTIVITIES_TASKS', 'reject')) return;
    if (!rejectCategory) {
      toast.error('Indica por qué se devuelve');
      return;
    }
    if (!rejectReason.trim()) {
      toast.error('Indica el motivo del rechazo');
      return;
    }
    try {
      setActionLoading(true);
      await tasksService.reject(selectedTask.id, rejectReason.trim(), rejectCategory);
      toast.warning('Tarea rechazada y devuelta a "En Progreso"');
      setIsRejectOpen(false);
      setRejectReason('');
      setRejectCategory('');
      setSelectedTask(null);
      onRefresh();
      if (detailTask?.id === selectedTask.id) setDetailTask(null);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.message || 'Error al rechazar tarea');
    } finally {
      setActionLoading(false);
    }
  };

  const columns = [
    {
      key: 'title',
      header: 'Título',
      width: '380px',
      editable: (row: Task) => canEditTask(row) && !isClosedTaskStatus(row),
      render: (value: unknown, row: any) => (
        <div className="min-w-0 max-w-full space-y-1">
          <span className="block min-w-0 max-w-full whitespace-normal break-words leading-5 [overflow-wrap:anywhere]" title={String(value || '')}>
            {truncateText(value, 100) || '—'}
          </span>
          {row && <ComplianceChips task={row} showPauseReason hidePauseBadge />}
        </div>
      ),
    },
    {
      key: 'assignments',
      header: 'Asignados',
      width: '250px',
      editable: false,
      render: (_val: any, row: any) => {
        const asgs = row.assignments || [];
        if (asgs.length === 0) return <span className="text-muted-foreground text-xs">Sin asignar</span>;
        return (
          <div className="flex min-w-0 max-w-full flex-wrap gap-1">
            {asgs.map((a: any) => (
              <Badge key={a.id} variant="outline" className="max-w-full whitespace-normal break-words bg-secondary/50 text-left leading-4 [overflow-wrap:anywhere]">
                {a.user ? a.user.name : 'Usuario'}
              </Badge>
            ))}
          </div>
        );
      },
    },
    {
      key: 'createdAt',
      header: 'Registro',
      width: '230px',
      editable: false,
      render: (_val: unknown, row: any) => <TaskTraceLine task={row} />,
    },
    {
      key: 'priority',
      header: 'Prioridad',
      width: '115px',
      editable: false,
      type: 'select' as const,
      options: priorityOpts,
      render: (val: any) => {
        const o = priorityOpts.find((x) => x.value === (val || '').toUpperCase());
        return (
          <span className={cn('text-[10px] font-bold uppercase', o?.color || 'text-muted-foreground')}>
            {o?.label || val}
          </span>
        );
      },
    },
    {
      key: 'categoryId',
      header: 'Categoría',
      width: '200px',
      editable: canPerform('ACTIVITIES_TASKS', 'edit'),
      type: 'select' as const,
      options: categoryOpts,
      render: (val: string | null | undefined) => {
        if (!val) return <span className="text-muted-foreground text-xs">—</span>;
        return (
          <Badge variant="outline" className="min-w-0 max-w-full truncate bg-secondary/40 text-[9px] font-bold uppercase">
            {categoriesApi.labelOf(val)}
          </Badge>
        );
      },
    },
    {
      key: 'slaDueAt',
      header: 'SLA',
      width: '225px',
      editable: false,
      render: (val: string | null | undefined, row: Task) => (
        <div className="flex min-w-0 flex-wrap gap-1">
          <SlaBadge slaDueAt={val ?? row?.dueDate ?? null} status={row?.status} showRemaining now={slaNow} deadlineStopped={isDeadlineStopped(row)} />
        </div>
      ),
    },
    {
      key: 'dueDate',
      header: 'Vencimiento',
      width: '155px',
      editable: canPerform('ACTIVITIES_TASKS', 'edit'),
      type: 'datetime-local' as const,
      render: (val: any) => (val ? format(new Date(val), 'dd/MM/yyyy HH:mm') : '-'),
    },
    {
      key: 'status',
      header: 'Estado',
      width: '140px',
      editable: false,
      type: 'select' as const,
      options: statusOpts,
      render: (val: any, row: any) => {
        const status = getTaskDisplayStatus({ ...row, status: val });
        const o = statusOpts.find((x) => x.value === status);
        const label = status === 'OVERDUE' ? 'Vencida' : o?.label || val;
        return (
          <Badge
            variant="outline"
            className={cn(
              'px-2 py-0.5 text-[9px] font-black uppercase',
              status === 'OVERDUE'
                ? 'border-rose-500/20 bg-rose-500/10 text-rose-600'
                : o?.color || 'border-none bg-muted/20 text-muted-foreground'
            )}
          >
            {label}
          </Badge>
        );
      },
    },
    {
      key: 'progress',
      header: 'Avance',
      width: '165px',
      editable: false,
      render: (_val: unknown, row: any) => <TaskProgressCell task={row} />,
    },
  ];

  const filterTasks = (includeStatusFilter: boolean) => data.filter((t) => {
    // Search filter
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !term ||
      t.title?.toLowerCase().includes(term) ||
      t.description?.toLowerCase().includes(term) ||
      String((t as any).createdBy?.name || '').toLowerCase().includes(term) ||
      (t.assignments || []).some((a: any) => String(a?.user?.name || '').toLowerCase().includes(term));

    // Status filter
    // «Pendientes» y «En progreso» van sin las vencidas ni las pausadas, que tienen su propia tarjeta arriba.
    // Una pausa sin aprobar sigue contando en «Vencidas» si la fecha ya pasó.
    const matchesStatus = !includeStatusFilter ||
      (['PENDING', 'IN_PROGRESS'].includes(statusFilter)
        ? getTaskDisplayStatus(t) === statusFilter
        : matchesStatusFilter(t as never, statusFilter, currentTime));

    // Priority filter
    const matchesPriority = priorityFilter === 'ALL' || (t.priority || '').toUpperCase() === priorityFilter;

    // Assigned filter
    const matchesAssigned =
      assignedFilter === 'ALL' ||
      getTaskAssigneeId(t) === assignedFilter ||
      (t.assignments || []).some((a: any) => a.userId === assignedFilter || a.employeeId === assignedFilter);

    // Categoría / Departamento: catálogo cerrado (§4), filtrado en cliente.
    const taskCategory = String(t.categoryId || '').trim().toUpperCase();
    const matchesCategory = categoryFilter === 'ALL' || (categoryFilter === NO_CATEGORY_KEY ? !taskCategory : taskCategory === categoryFilter.toUpperCase());

    // «Mis tareas»: solo las que tengo asignadas.
    const matchesMine = !mineOnly || isTaskMine(t);

    // «Favoritas»: las que marqué con la estrella.
    const matchesFavorite = !favoritesOnly || favoriteIds.has(String(t.id));

    // Date range filter
    // Día local: con toISOString una tarea que vence a las 8 p. m. caía en el día siguiente.
    const dueDate = localDayKey(t.dueDate);
    const matchesDateFrom = !dateFrom || (dueDate && dueDate >= dateFrom);
    const matchesDateTo = !dateTo || (dueDate && dueDate <= dateTo);

    return (
      matchesSearch &&
      matchesStatus &&
      matchesPriority &&
      matchesAssigned &&
      matchesCategory &&
      matchesMine &&
      matchesFavorite &&
      matchesDateFrom &&
      matchesDateTo
    );
  });
  // El detalle abierto toma siempre la versión más reciente de la lista (subtareas, reportes y comentarios cambian sin cerrarlo).
  const liveDetailTask = detailTask ? (data.find((task) => String(task.id) === String(detailTask.id)) ?? detailTask) : null;
  const filteredWithoutStatus = filterTasks(false);
  // Vencidas primero (la más atrasada arriba) y el resto en su orden; el agrupado por categoría se conserva.
  const filtered = sortOverdueFirst(filterTasks(true), currentTime);

  // «Todas las categorías» significa mostrar todas, no mezclarlas: cada categoría con su encabezado y sus tareas.
  // El tablero y las listas tienen su propio interruptor; «Por categoría» siempre va agrupada.
  const wantsGrouping = viewLayout === 'kanban' ? kanbanGroupByCategory : viewLayout === 'categories' || listGroupByCategory;
  const groupByCategory = categoryFilter === 'ALL' && filtered.length > 0 && wantsGrouping;
  const categoryGroups = groupByCategory ? groupTasksByCategory(filtered, categoriesApi.categories) : [];
  const updateCollapsedGroups = (next: Set<string>) => {
    setCollapsedGroups(next);
    try { window.localStorage.setItem('activities-task-groups-collapsed', JSON.stringify([...next])); } catch { /* sin almacenamiento */ }
  };
  const filtersSignature = [statusFilter, priorityFilter, assignedFilter, categoryFilter, dateFrom, dateTo, searchTerm, mineOnly, favoritesOnly, viewLayout].join('|');
  // Al cambiar un filtro se vuelve a las primeras tareas; no hace falta un efecto: el límite guardado solo vale con los mismos filtros.
  const rowLimits = rowLimitsState.signature === filtersSignature ? rowLimitsState.limits : {};
  const setRowLimit = (key: string, value: number) => setRowLimitsState((current) => ({
    signature: filtersSignature,
    limits: { ...(current.signature === filtersSignature ? current.limits : {}), [key]: value },
  }));
  /** Pinta las primeras tareas del grupo y deja un botón para ver el resto. */
  const renderWindow = (key: string, rows: Task[], render: (rows: Task[]) => ReactNode): ReactNode => {
    const limit = rowLimits[key] ?? TASKS_PER_PAGE;
    const shown = rows.slice(0, limit);
    const hidden = rows.length - shown.length;
    return (
      <>
        {render(shown)}
        {hidden > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border/40 px-4 py-3" data-testid={`activities-show-more-${key}`}>
            <span className="text-xs text-muted-foreground">Se muestran {shown.length} de {rows.length}</span>
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg text-xs font-bold" onClick={() => setRowLimit(key, limit + TASKS_PER_PAGE)}>
              Mostrar {Math.min(TASKS_PER_PAGE, hidden)} más
            </Button>
            {hidden > TASKS_PER_PAGE && (
              <Button type="button" variant="ghost" size="sm" className="h-8 rounded-lg text-xs font-bold" onClick={() => setRowLimit(key, rows.length)}>
                Mostrar las {rows.length}
              </Button>
            )}
          </div>
        )}
      </>
    );
  };
  const renderGrouped = (render: (rows: Task[]) => ReactNode, windowed = true): ReactNode => {
    if (!groupByCategory) return windowed ? renderWindow('all', filtered as Task[], render) : render(filtered as Task[]);
    return (
      <CategoryGroupedSections
        groups={categoryGroups}
        collapsed={collapsedGroups}
        onToggle={(key) => {
          const next = new Set(collapsedGroups);
          if (next.has(key)) next.delete(key); else next.add(key);
          updateCollapsedGroups(next);
        }}
        onToggleAll={(collapseAll) => updateCollapsedGroups(collapseAll ? new Set(categoryGroups.map((group) => group.key)) : new Set())}
      >
        {(group) => (windowed ? renderWindow(group.key, group.tasks, render) : render(group.tasks))}
      </CategoryGroupedSections>
    );
  };
  const renderKanban = (rows: Task[], compact: boolean): ReactNode => (
    <TareasKanban
      data={rows}
      compact={compact}
      createdAtOrder={kanbanCreatedAtOrder}
      onEdit={(task) => setEditingTask(task)}
      canEditTask={canEditTask}
      onViewDetail={(task) => setDetailTask(task)}
      canMoveToStatus={canMoveTaskToStatus}
      canPauseTask={canPauseTask}
      onPause={(task) => setPauseTarget(task)}
      onResume={(task) => void handleResumeTask(task)}
      onStatusChange={async (taskId, status) => {
        await handleUpdate(taskId, { status: status as any });
      }}
      onSubmitApproval={(task) => {
        setSelectedTask(task);
        setIsApprovalOpen(true);
      }}
      onApprove={(task) => handleApproveTask(task)}
      onComplete={(task) => {
        setDetailTask(null);
        setSelectedTask(task);
        setIsCompleteOpen(true);
      }}
    />
  );
  const kpiTasks = filteredWithoutStatus.filter((t) => String(t.status || '').toUpperCase() !== 'CANCELLED');
  const averageProgress = kpiTasks.length ? Math.round(kpiTasks.reduce((sum, t) => sum + getTaskProgress(t).percent, 0) / kpiTasks.length) : 0;
  const overdueCount = filteredWithoutStatus.filter((t) => matchesStatusFilter(t as never, 'OVERDUE', currentTime)).length;
  const kpis = [
    { id: 'ALL', title: 'Total Tareas', value: filteredWithoutStatus.length, icon: ListTodo },
    { id: 'PENDING', title: 'Pendientes', value: filteredWithoutStatus.filter((t) => getTaskDisplayStatus(t) === 'PENDING').length, icon: Clock },
    { id: 'IN_PROGRESS', title: 'En progreso', value: filteredWithoutStatus.filter((t) => getTaskDisplayStatus(t) === 'IN_PROGRESS').length, icon: Play },
    { id: 'PAUSED', title: 'En pausa', value: filteredWithoutStatus.filter((t) => isPausedTask(t as never)).length, icon: PauseCircle },
    { id: 'WAITING_APPROVAL', title: 'Por Aprobar', value: filteredWithoutStatus.filter((t) => String(t.status || '').toUpperCase() === 'WAITING_APPROVAL').length, icon: Send },
    { id: 'OVERDUE', title: 'Vencidas', value: overdueCount, icon: AlertTriangle },
    { id: 'COMPLETED', title: 'Completadas', value: filteredWithoutStatus.filter((t) => (t.status || '').toUpperCase() === 'COMPLETED').length, icon: CheckCircle2 },
  ];

  const activeFiltersCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (priorityFilter !== 'ALL' ? 1 : 0) +
    (assignedFilter !== 'ALL' ? 1 : 0) +
    (categoryFilter !== 'ALL' ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0) +
    (mineOnly ? 1 : 0) +
    (favoritesOnly ? 1 : 0);
  const filterFieldLayout = filterUsesCompactGrid ? 'sm:col-span-1' : 'sm:col-span-1 lg:col-span-3';

  return (
    <div className="w-full min-w-0 max-w-full space-y-6 animate-in fade-in duration-500">
      <ActivityViewHeader
        title="Tareas"
        tourPrefix="tareas-tutorial"
        helpLabel="Qué son las Tareas"
        helpTitle="Tareas"
        helpDescription="Las tareas te permiten crear, asignar y dar seguimiento al trabajo del equipo: prioridad, vencimiento, SLA, avance, reportes y comentarios en un solo lugar."
        dataTitle="Crear y asignar"
        dataDescription="Haz clic en «Nueva Tarea». Asigna una o varias personas (así la comparten), prioridad, categoría y fecha de vencimiento."
        actionsTitle="Dar seguimiento"
        actionsDescription="Abre una tarea para reportar avance con documentos, comentar con el equipo y revisar subtareas. Cambia entre tabla, tablero y tarjetas, y guarda tus filtros como vistas."
        purpose="El lugar de trabajo del equipo: quién tiene qué, para cuándo, cuánto lleva avanzado y qué reportó cada persona."
      />

      <div className="space-y-2" data-tour="tareas-tutorial-data" aria-busy={loading}>
        <KpiSummaryNotice loading={loading} error={summaryError} />
        <div className="@container min-w-0">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 @min-[1280px]:grid-cols-8">
          {kpis.map((kpi) => (
            <SalesKpiCard
              key={kpi.id}
              title={kpi.title}
              value={loading || summaryError ? '—' : kpi.value}
              icon={kpi.icon}
              kind="filter"
              active={statusFilter === kpi.id}
              tone={kpi.id === 'OVERDUE' && kpi.value > 0 && !loading && !summaryError ? 'bad' : 'default'}
              onClick={() => setStatusFilter((current) => (current === kpi.id ? 'ALL' : kpi.id))}
            />
          ))}
          <SalesKpiCard title="Avance promedio" value={loading || summaryError ? '—' : `${averageProgress}%`} icon={Gauge} kind="indicator" hint="Promedio de avance sin contar las canceladas" />
        </div>
        </div>
      </div>

      <div ref={filtersContainerRef} className="min-w-0 space-y-3">
        <div className="erp-list-toolbar activities-task-toolbar flex min-w-0 flex-wrap items-center gap-3" data-tour="tareas-tutorial-actions" data-layout-mode={filterUsesCompactGrid && viewLayout === 'table' ? 'cards' : viewLayout}>
          <TaskSearchBox value={searchTerm} onCommit={setSearchTerm} />
          <Button
            type="button"
            variant="outline"
            data-toolbar-role="filters"
            onClick={() => setShowFilterPanel(!showFilterPanel)}
            className="h-10 shrink-0 gap-2 rounded-xl px-3 text-xs font-bold"
          >
            <Filter className="size-3.5 text-primary" /> Filtros
            {activeFiltersCount > 0 && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[9px] font-black">{activeFiltersCount}</Badge>
            )}
          </Button>
          <Button
            type="button"
            variant={mineOnly ? 'default' : 'outline'}
            data-toolbar-role="filters"
            data-testid="activities-task-mine"
            aria-pressed={mineOnly}
            onClick={() => setMineOnly((value) => !value)}
            className="h-10 shrink-0 gap-2 rounded-xl px-3 text-xs font-bold"
          >
            <UserCheck className="size-3.5" /> Mis tareas
          </Button>
          <Button
            type="button"
            variant={favoritesOnly ? 'default' : 'outline'}
            data-toolbar-role="filters"
            data-testid="activities-task-favorites"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((value) => !value)}
            className="h-10 shrink-0 gap-2 rounded-xl px-3 text-xs font-bold"
          >
            <Star className={favoritesOnly ? 'size-3.5 fill-current' : 'size-3.5'} /> Favoritas
          </Button>
          <MyComplianceButton userId={currentUserId} />
          <TaskSavedViews userId={currentUserId} current={currentFilters} onApply={applyFilters} />
          <ViewLayoutSelect preferenceKey="activities.tasks"
            value={viewLayout}
            onChange={(val) => setViewLayout(val)}
            showKanban={true}
            showCategories={true}
          />
          {(viewLayout === 'table' || viewLayout === 'cards') && categoryFilter === 'ALL' && (
            <div role="group" aria-label="Agrupar la lista" data-toolbar-role="layout" className="flex shrink-0 items-center gap-1 rounded-xl border border-border/50 bg-background/50 p-1">
              <Button
                type="button"
                variant={listGroupByCategory ? 'default' : 'ghost'}
                aria-pressed={listGroupByCategory}
                data-testid="activities-list-grouping-category"
                onClick={() => setListGroupByCategory(true)}
                className="h-8 gap-1.5 rounded-lg px-2.5 text-[10px] font-bold sm:px-3 sm:text-xs"
              >
                <Layers className="size-3.5" /> Por categoría
              </Button>
              <Button
                type="button"
                variant={!listGroupByCategory ? 'default' : 'ghost'}
                aria-pressed={!listGroupByCategory}
                data-testid="activities-list-grouping-flat"
                onClick={() => setListGroupByCategory(false)}
                className="h-8 gap-1.5 rounded-lg px-2.5 text-[10px] font-bold sm:px-3 sm:text-xs"
              >
                <ListIcon className="size-3.5" /> Todas juntas
              </Button>
            </div>
          )}
          {viewLayout === 'kanban' && (
            <div className="flex shrink-0 flex-wrap items-center gap-2" data-toolbar-role="layout">
              {categoryFilter === 'ALL' && (
                <div role="group" aria-label="Agrupar tablero Kanban" className="flex items-center gap-1 rounded-xl border border-border/50 bg-background/50 p-1">
                  <Button
                    type="button"
                    variant={kanbanGroupByCategory ? 'default' : 'ghost'}
                    aria-pressed={kanbanGroupByCategory}
                    data-testid="activities-kanban-grouping-category"
                    onClick={() => setKanbanGroupByCategory(true)}
                    className="h-8 gap-1.5 rounded-lg px-2.5 text-[10px] font-bold sm:px-3 sm:text-xs"
                  >
                    <Tag className="size-3.5" /> Categorías
                  </Button>
                  <Button
                    type="button"
                    variant={!kanbanGroupByCategory ? 'default' : 'ghost'}
                    aria-pressed={!kanbanGroupByCategory}
                    data-testid="activities-kanban-grouping-status"
                    onClick={() => setKanbanGroupByCategory(false)}
                    className="h-8 gap-1.5 rounded-lg px-2.5 text-[10px] font-bold sm:px-3 sm:text-xs"
                  >
                    <ListTodo className="size-3.5" /> Estados
                  </Button>
                </div>
              )}
              <div role="group" aria-label="Ordenar tareas por fecha de creación" className="flex items-center gap-1 rounded-xl border border-border/50 bg-background/50 p-1">
                <Button
                  type="button"
                  size="icon"
                  variant={kanbanCreatedAtOrder === 'oldest' ? 'default' : 'ghost'}
                  aria-label="Más antiguos primero"
                  aria-pressed={kanbanCreatedAtOrder === 'oldest'}
                  title="Más antiguos primero"
                  data-testid="activities-kanban-sort-oldest"
                  onClick={() => setKanbanCreatedAtOrder('oldest')}
                  className="size-8 rounded-lg"
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant={kanbanCreatedAtOrder === 'newest' ? 'default' : 'ghost'}
                  aria-label="Más recientes primero"
                  aria-pressed={kanbanCreatedAtOrder === 'newest'}
                  title="Más recientes primero"
                  data-testid="activities-kanban-sort-newest"
                  onClick={() => setKanbanCreatedAtOrder('newest')}
                  className="size-8 rounded-lg"
                >
                  <ArrowDown className="size-4" />
                </Button>
              </div>
            </div>
          )}
          {activeFiltersCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-toolbar-role="alerts"
              onClick={resetFilters}
              className="h-9 gap-1.5 text-xs font-bold text-muted-foreground hover:text-destructive"
            >
              <RotateCcw className="size-3.5" /> Limpiar filtros
            </Button>
          )}
          {canPerform('ACTIVITIES_TASKS', 'create') && (
            <Button
              data-toolbar-role="primary"
              data-testid="activities-new-task"
              variant="default"
              onClick={() => newTaskDialog.current?.open()}
              className="shrink-0 rounded-xl px-4 h-10 gap-2 font-black uppercase text-[10px] tracking-widest"
            >
              <Plus className="size-4" /> Nueva Tarea
            </Button>
          )}
        </div>

        {showFilterPanel && (
          <div
            className={cn(
              'grid min-w-0 grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-muted/30 p-4',
              filterUsesCompactGrid ? 'sm:grid-cols-2 xl:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-12',
            )}
            data-activities-task-filters="true"
            data-layout-mode={filterUsesCompactGrid && viewLayout === 'table' ? 'cards' : viewLayout}
          >
            {/* Priority Filter */}
            <div className={cn('flex min-w-0 flex-col gap-1.5', filterFieldLayout)}>
              <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                Prioridad
              </label>
              <Select value={priorityFilter} onValueChange={(val) => setPriorityFilter(val)}>
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue placeholder="Todas las prioridades" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todas las prioridades</SelectItem>
                  <SelectItem value="LOW">Baja</SelectItem>
                  <SelectItem value="MEDIUM">Media</SelectItem>
                  <SelectItem value="HIGH">Alta</SelectItem>
                  <SelectItem value="URGENT">Urgente</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Assigned To Filter */}
            <div className={cn('flex min-w-0 flex-col gap-1.5', filterFieldLayout)}>
              <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                Responsable
              </label>
              <Select value={assignedFilter} onValueChange={(val) => setAssignedFilter(val)}>
                <SelectTrigger className="h-9 w-full text-xs">
                  <SelectValue placeholder="Todos los responsables" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todos los responsables</SelectItem>
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Category / Department Filter */}
            <div className={cn('flex min-w-0 flex-col gap-1.5', filterFieldLayout)}>
              <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                Categoría / Departamento
              </label>
              <Select value={categoryFilter} onValueChange={(val) => setCategoryFilter(val)}>
                <SelectTrigger className="h-9 w-full text-xs" data-testid="activities-task-category-filter">
                  <SelectValue placeholder="Todas las categorías" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todas las categorías</SelectItem>
                  {categoriesApi.active.map((category) => (
                    <SelectItem key={category.key} value={category.key}>
                      {category.name}
                    </SelectItem>
                  ))}
                  {/* Las archivadas y «Sin categoría» también se pueden filtrar: si no, sus tareas solo se veían en «Todas». */}
                  {categoriesApi.categories.filter((category) => category.isArchived && categoryTaskCounts.has(category.key.toUpperCase())).map((category) => (
                    <SelectItem key={category.key} value={category.key}>
                      {category.name} (archivada)
                    </SelectItem>
                  ))}
                  <SelectItem value={NO_CATEGORY_KEY}>Sin categoría</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Date From */}
            <div className={cn('flex min-w-0 flex-col gap-1.5', filterFieldLayout)}>
              <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                Vencimiento Desde
              </label>
              <DateField
                value={dateFrom}
                onChange={(val) => setDateFrom(val)}
                maxDate={dateTo || undefined}
                placeholder="Fecha inicial"
                className="w-full"
              />
            </div>

            {/* Date To */}
            <div className={cn('flex min-w-0 flex-col gap-1.5', filterFieldLayout)}>
              <label className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                Vencimiento Hasta
              </label>
              <DateField
                value={dateTo}
                onChange={(val) => setDateTo(val)}
                minDate={dateFrom || undefined}
                placeholder="Fecha final"
                className="w-full"
              />
            </div>
          </div>
        )}
      </div>

      <Card className="min-w-0 overflow-hidden rounded-3xl border-border/50 bg-card/80 shadow-sm">
        {viewLayout === 'kanban' ? (
          categoryFilter === 'ALL' && kanbanGroupByCategory
            ? renderGrouped((rows) => renderKanban(rows, groupByCategory), false)
            : renderKanban(filtered as Task[], false)
        ) : viewLayout === 'categories' ? (
          <TareasCategoriasView
            tasks={filtered}
            categories={categoriesApi.categories}
            favoriteIds={favoriteIds}
            onToggleFavorite={(task) => void toggleFavorite(task)}
            togglingFavoriteId={togglingFavoriteId}
            onOpenTask={(task) => setDetailTask(task)}
            onCreateInCategory={canPerform('ACTIVITIES_TASKS', 'create') ? openCreateInCategory : undefined}
            onManageCategories={canManageTaskCategories ? () => setIsCategoryManagerOpen(true) : undefined}
            people={employees.map((person: any) => ({ id: String(person.id), name: String(person.name || person.email || 'Usuario') }))}
            now={slaNow}
            loading={loading}
          />
        ) : isCardsLayout ? (
          renderGrouped((rows) => <TareasCardsView
            data={rows}
            onViewDetail={(task) => setDetailTask(task)}
            onSubmitApproval={(task) => {
              setSelectedTask(task);
              setIsApprovalOpen(true);
            }}
            onApprove={(task) => handleApproveTask(task)}
            onReject={(task) => {
              setSelectedTask(task);
              setIsRejectOpen(true);
            }}
            onComplete={(task) => {
              setDetailTask(null);
              setSelectedTask(task);
              setIsCompleteOpen(true);
            }}
            canSubmitApproval={canPerform('ACTIVITIES_TASKS', 'submit')}
            canApprove={canPerform('ACTIVITIES_TASKS', 'approve')}
            canReject={canPerform('ACTIVITIES_TASKS', 'reject')}
            canComplete={canPerform('ACTIVITIES_TASKS', 'complete')}
            canClaimAction={canPerform('ACTIVITIES_TASKS', 'claim')}
            canReassignAction={canPerform('ACTIVITIES_TASKS', 'reassign')}
            getTaskDisplayStatus={getTaskDisplayStatus}
            categoryFilter={categoryFilter}
            onCategoryFilterChange={setCategoryFilter}
            now={slaNow}
            currentUserId={currentUserId}
            isTaskMine={isTaskMine}
            canClaimTask={canClaimTask}
            isClaiming={claimingId}
            onClaimTask={handleClaimTask}
            onReassignTask={handleOpenReassign}
            onEdit={(task) => setEditingTask(task)}
            canEditAction={canPerform('ACTIVITIES_TASKS', 'edit')}
            canEditTask={canEditTask}
            canPauseTask={canPauseTask}
            onPause={(task) => setPauseTarget(task)}
            onResume={(task) => void handleResumeTask(task)}
          />)
        ) : (
          renderGrouped((rows) => <div className="min-w-0" data-activities-task-table="true">
          <EditableDataTable preferenceKey="activities.tasks"
            data={rows}
            columns={columns}
            layoutMode={isCardsLayout ? 'cards' : 'table'}
            onRowUpdate={canPerform('ACTIVITIES_TASKS', 'edit') ? handleUpdate : undefined}
            onRowClick={(row) => setDetailTask(row)}
            isLoading={loading}
            bulkActions={(selectedIds) => (
              <div className="flex flex-wrap items-center gap-2">
                {canPerform('ACTIVITIES_TASKS', 'submit') && rows.filter((task) => selectedIds.includes(task.id)).every((task) => ['PENDING', 'IN_PROGRESS'].includes(String(task.status || '').toUpperCase())) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-[10px] font-black uppercase tracking-wider text-primary border-primary/30 hover:bg-primary/10"
                    onClick={async () => {
                      try {
                        await Promise.all(selectedIds.map((id) => tasksService.submitApproval(String(id))));
                        toast.success(`${selectedIds.length} tareas enviadas a aprobación`);
                        onRefresh();
                      } catch (e: any) {
                        toast.error(e?.response?.data?.message || e?.message || 'Error al enviar tareas a aprobación');
                      }
                    }}
                  >
                    <Send className="mr-1.5 size-3" /> Enviar a Aprobación ({selectedIds.length})
                  </Button>
                )}
                {canPerform('ACTIVITIES_TASKS', 'complete') && rows.filter((task) => selectedIds.includes(task.id)).every((task) => ['PENDING', 'IN_PROGRESS'].includes(String(task.status || '').toUpperCase())) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-[10px] font-black uppercase tracking-wider text-emerald-600 border-emerald-500/30 hover:bg-emerald-500/10"
                    onClick={async () => {
                      try {
                        await Promise.all(selectedIds.map((id) => tasksService.complete(String(id))));
                        toast.success(`${selectedIds.length} tareas completadas`);
                        onRefresh();
                      } catch (e: any) {
                        toast.error(e?.response?.data?.message || e?.message || 'Error al completar tareas seleccionadas');
                      }
                    }}
                  >
                    <CheckCircle2 className="mr-1.5 size-3" /> Completar ({selectedIds.length})
                  </Button>
                )}
              </div>
            )}
            actions={(row: any) => {
              const status = String(row.status || '').toUpperCase();
              return (
                <div
                  className="flex min-w-max items-center justify-end gap-1"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => event.stopPropagation()}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-testid={`activities-open-detail-${row.id}`}
                    title="Ver detalle de la tarea"
                    aria-label="Ver detalle de la tarea"
                    className="size-8 rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    onClick={() => setDetailTask(row)}
                  >
                    <Eye className="size-4" />
                  </Button>

                  {/* Tomar Tarea: solo si la tarea no es del usuario actual (§2.2) */}
                  {canClaimTask(row) && canPerform('ACTIVITIES_TASKS', 'claim') && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-testid={`activities-claim-${row.id}`}
                      title="Tomar tarea"
                      aria-label="Tomar tarea"
                      disabled={claimingId === row.id}
                      className="size-8 rounded-lg text-primary hover:bg-primary/10"
                      onClick={() => void handleClaimTask(row as Task)}
                    >
                      {claimingId === row.id ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <HandHelping className="size-4" />
                      )}
                    </Button>
                  )}

                  {/* Reasignar responsable */}
                  {!isClosedTaskStatus(row) && canPerform('ACTIVITIES_TASKS', 'reassign') && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-testid={`activities-reassign-${row.id}`}
                      title="Reasignar tarea"
                      aria-label="Reasignar tarea"
                      className="size-8 rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
                      onClick={() => handleOpenReassign(row as Task)}
                    >
                      <UserCog className="size-4" />
                    </Button>
                  )}

                  {canPauseTask(row as Task) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-testid={`activities-${isPausedTask(row) ? 'resume' : 'pause'}-${row.id}`}
                      title={isPausedTask(row) ? 'Reanudar tarea' : 'Poner en pausa'}
                      aria-label={isPausedTask(row) ? 'Reanudar tarea' : 'Poner en pausa'}
                      className="size-8 rounded-lg text-violet-600 hover:bg-violet-500/10 dark:text-violet-300"
                      onClick={() => { if (isPausedTask(row)) void handleResumeTask(row as Task); else setPauseTarget(row as Task); }}
                    >
                      {isPausedTask(row) ? <PlayCircle className="size-4" /> : <PauseCircle className="size-4" />}
                    </Button>
                  )}

                  {/* Send to approval button */}
                  {['PENDING', 'IN_PROGRESS'].includes(status) && canPerform('ACTIVITIES_TASKS', 'submit') && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title="Enviar a aprobación"
                      aria-label="Enviar a aprobación"
                      className="size-8 rounded-lg text-primary hover:bg-primary/10"
                      onClick={() => {
                        setSelectedTask(row);
                        setIsApprovalOpen(true);
                      }}
                    >
                      <Send className="size-4" />
                    </Button>
                  )}

                  {/* Approve / Reject buttons for Authorizers */}
                  {status === 'WAITING_APPROVAL' && (canPerform('ACTIVITIES_TASKS', 'approve') || canPerform('ACTIVITIES_TASKS', 'reject')) && (
                    <>
                      {canPerform('ACTIVITIES_TASKS', 'approve') && <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        title="Aprobar tarea"
                        aria-label="Aprobar tarea"
                        className="size-8 rounded-lg text-emerald-600 hover:bg-emerald-500/10"
                        onClick={() => handleApproveTask(row)}
                      >
                        <CheckCircle2 className="size-4" />
                      </Button>}
                      {canPerform('ACTIVITIES_TASKS', 'reject') && <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        title="Rechazar y devolver la tarea (no la elimina)"
                        aria-label="Rechazar y devolver la tarea"
                        className="size-8 rounded-lg text-amber-600 hover:bg-amber-500/10 dark:text-amber-400"
                        onClick={() => {
                          setSelectedTask(row);
                          setIsRejectOpen(true);
                        }}
                      >
                        <Undo2 className="size-4" />
                      </Button>}
                    </>
                  )}

                  {/* Direct complete with evidence for non-approval flow */}
                  {status !== 'COMPLETED' && status !== 'WAITING_APPROVAL' && canPerform('ACTIVITIES_TASKS', 'complete') && (
                    <Button
                      type="button"
                      data-testid={`activities-complete-${row.id}`}
                      variant="ghost"
                      size="icon"
                      title="Completar tarea directamente"
                      aria-label="Completar tarea directamente"
                      className="size-8 rounded-lg text-emerald-600 hover:bg-emerald-500/10"
                      onClick={() => {
                        setDetailTask(null);
                        setSelectedTask(row);
                        setIsCompleteOpen(true);
                      }}
                    >
                      <CheckCircle2 className="size-4" />
                    </Button>
                  )}

                  {status === 'COMPLETED' && row.evidences?.[0]?.fileUrl && (
                    <a
                      href={row.evidences[0].fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir evidencia"
                      aria-label="Abrir evidencia"
                      className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    >
                      <Paperclip className="size-4" />
                    </a>
                  )}
                </div>
              );
            }}
            actionsWidth="w-72"
            fitContent
            showHorizontalControls
            verticalScroll={!groupByCategory}
          />
          </div>)
        )}
      </Card>

      <TaskEditDialog
        task={editingTask}
        categories={categoriesApi.categories}
        open={Boolean(editingTask)}
        saving={savingEdit}
        onOpenChange={(open) => { if (!open) setEditingTask(null); }}
        onSave={handleSaveEdit}
      />

      <CategoryManagerDialog
        open={isCategoryManagerOpen}
        onOpenChange={setIsCategoryManagerOpen}
        categories={categoriesApi.categories}
        taskCounts={categoryTaskCounts}
        onChanged={() => void categoriesApi.refetch()}
      />

      <ActivityDetailSheet
        kind="task"
        item={liveDetailTask}
        onUpdate={() => onRefresh()}
        extraActions={
          detailTask && (
            <div className="flex flex-wrap gap-2">
              {canEditTask(detailTask as Task) && !isClosedTaskStatus(detailTask) && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-border/60 bg-background text-foreground hover:bg-muted"
                  data-testid="activities-detail-edit"
                  onClick={() => {
                    const task = detailTask as Task;
                    setDetailTask(null);
                    setEditingTask(task);
                  }}
                >
                  <Pencil className="mr-1.5 size-4" /> Editar
                </Button>
              )}
              {canPauseTask(liveDetailTask as Task) && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-violet-500/30 bg-violet-500/5 text-violet-700 hover:bg-violet-500/10 dark:text-violet-300"
                  data-testid="activities-detail-pause"
                  onClick={() => {
                    const task = liveDetailTask as Task;
                    if (isPausedTask(task as never)) void handleResumeTask(task);
                    else setPauseTarget(task);
                  }}
                >
                  {isPausedTask(liveDetailTask as never)
                    ? <><PlayCircle className="mr-1.5 size-4" /> Reanudar</>
                    : <><PauseCircle className="mr-1.5 size-4" /> Pausar</>}
                </Button>
              )}

              {canClaimTask(detailTask) && canPerform('ACTIVITIES_TASKS', 'claim') && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
                  disabled={claimingId === detailTask.id}
                  onClick={() => void handleClaimTask(detailTask as Task)}
                >
                  {claimingId === detailTask.id ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <HandHelping className="mr-1.5 size-4" />
                  )}
                  Tomar Tarea
                </Button>
              )}

              {!isClosedTaskStatus(detailTask) && canPerform('ACTIVITIES_TASKS', 'reassign') && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-border/60 bg-background text-foreground hover:bg-muted"
                  onClick={() => handleOpenReassign(detailTask as Task)}
                >
                  <UserCog className="mr-1.5 size-4" /> Reasignar
                </Button>
              )}

              {['PENDING', 'IN_PROGRESS'].includes(String(detailTask.status || '').toUpperCase()) &&
                canPerform('ACTIVITIES_TASKS', 'submit') && (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl border-primary/30 text-primary hover:bg-primary/10 bg-primary/5"
                    onClick={() => {
                      setSelectedTask(detailTask);
                      setIsApprovalOpen(true);
                    }}
                  >
                    <Send className="mr-1.5 size-4" /> Enviar a Aprobación
                  </Button>
                )}

              {String(detailTask.status || '').toUpperCase() === 'WAITING_APPROVAL' &&
                (canPerform('ACTIVITIES_TASKS', 'approve') || canPerform('ACTIVITIES_TASKS', 'reject')) && (
                  <>
                    {canPerform('ACTIVITIES_TASKS', 'approve') && <Button
                      type="button"
                      className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={() => handleApproveTask(detailTask)}
                    >
                      <CheckCircle2 className="mr-1.5 size-4" /> Aprobar
                    </Button>}
                    {canPerform('ACTIVITIES_TASKS', 'reject') && <Button
                      type="button"
                      variant="outline"
                      className="rounded-xl border-rose-500/30 text-rose-600 hover:bg-rose-500/10"
                      onClick={() => {
                        setSelectedTask(detailTask);
                        setIsRejectOpen(true);
                      }}
                    >
                      <XCircle className="mr-1.5 size-4" /> Rechazar
                    </Button>}
                  </>
                )}

              {String(detailTask.status || '').toUpperCase() !== 'COMPLETED' &&
                String(detailTask.status || '').toUpperCase() !== 'WAITING_APPROVAL' &&
                canPerform('ACTIVITIES_TASKS', 'complete') && (
                  <Button
                    type="button"
                    className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() => {
                      setSelectedTask(detailTask);
                      setIsCompleteOpen(true);
                    }}
                  >
                    <CheckCircle2 className="mr-2 size-4" /> Completar tarea
                  </Button>
                )}
            </div>
          )
        }
        onOpenChange={(open) => {
          if (!open) setDetailTask(null);
        }}
      />

      <NewTaskDialog
        ref={newTaskDialog}
        employees={employees}
        usersQuery={usersQuery}
        categoriesApi={categoriesApi}
        canCreateTaskCategory={canCreateTaskCategory}
        onCreated={onRefresh}
      />

      {/* Dialog: Complete Task (Direct closure) */}
      <Dialog open={isCompleteOpen} onOpenChange={setIsCompleteOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto rounded-3xl border-border/60 bg-background/95 p-0 shadow-2xl sm:max-w-[480px]">
          <DialogHeader className="border-b border-border/50 bg-gradient-to-br from-emerald-500/10 via-background to-background px-6 py-5 sm:px-8">
            <div className="flex items-start gap-3 pr-6">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="size-5" />
              </div>
              <div>
                <DialogTitle className="font-black tracking-tight sm:text-lg">Completar tarea</DialogTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Agrega una evidencia para dejar constancia del cierre.
                </p>
              </div>
            </div>
          </DialogHeader>
          <div className="grid gap-5 px-6 py-6 sm:px-8">
            <div className="rounded-2xl border border-emerald-500/15 bg-emerald-500/5 p-4">
              <p className="text-sm leading-6 text-muted-foreground">
                Estás a punto de marcar la tarea <strong className="text-foreground">{selectedTask?.title}</strong> como completada.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Reporte de cierre <span className="font-normal text-muted-foreground">(opcional)</span></Label>
              <Textarea
                placeholder="Qué se hizo, qué quedó pendiente o cualquier dato que el equipo deba saber..."
                value={completeNotes}
                onChange={(e) => setCompleteNotes(e.target.value)}
                className="min-h-20 text-xs rounded-xl bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-bold">Archivos de evidencia</Label>
              <Input
                type="file"
                multiple
                onChange={(e) => setEvidenceFiles(Array.from(e.target.files || []).slice(0, 10))}
                className="h-11 rounded-xl bg-background file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-1 file:font-bold file:text-primary"
              />
              <Label className="text-xs font-semibold text-muted-foreground">O usa un enlace externo</Label>
              <Input
                placeholder="https://ejemplo.com/imagen.jpg"
                value={evidenceUrl}
                data-testid="activities-task-evidence-url"
                onChange={(e) => setEvidenceUrl(e.target.value)}
                className="h-11 rounded-xl bg-background"
              />
              <p className="text-[10px] text-muted-foreground">
                El archivo se guarda de forma privada y solo usuarios autorizados podrán abrirlo.
              </p>
            </div>
          </div>
          <DialogFooter className="border-t border-border/50 bg-muted/[0.12] px-6 py-4 sm:px-8">
            <Button variant="outline" className="rounded-xl" onClick={() => setIsCompleteOpen(false)} disabled={actionLoading}>
              Cancelar
            </Button>
            {canPerform('ACTIVITIES_TASKS', 'complete') && (
              <Button
                data-testid="activities-task-complete-submit"
                onClick={handleCompleteTask}
                disabled={actionLoading}
                className="rounded-xl px-5"
              >
                {actionLoading ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
                Confirmar cierre
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Submit Task for Approval */}
      <Dialog open={isApprovalOpen} onOpenChange={setIsApprovalOpen}>
        <DialogContent onPaste={handleApprovalPaste} className="w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto rounded-3xl border-border/60 bg-background/95 p-0 shadow-2xl sm:max-w-[480px]">
          <DialogHeader className="border-b border-border/50 bg-gradient-to-br from-primary/10 via-background to-background px-6 py-5 sm:px-8">
            <div className="flex items-start gap-3 pr-6">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Send className="size-5" />
              </div>
              <div>
                <DialogTitle className="font-black tracking-tight sm:text-lg">Enviar a Aprobación</DialogTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Envía el entregable al supervisor para su revisión final.
                </p>
              </div>
            </div>
          </DialogHeader>
          <div className="grid gap-4 px-6 py-6 sm:px-8">
            <div className="rounded-2xl border border-primary/15 bg-primary/5 p-3.5">
              <p className="text-xs leading-5 text-muted-foreground">
                La tarea pasará al estado <strong className="text-foreground">Por Aprobar</strong>. El supervisor o aprobador será notificado para validarla.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Notas o resumen de entrega</Label>
              <Textarea
                placeholder="Indica qué se concluyó o detalles relevantes para el revisor..."
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                className="min-h-20 text-xs rounded-xl bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-bold">Archivos o entregables de evidencia</Label>
              <Input
                type="file"
                multiple
                disabled={actionLoading}
                onChange={(e) => {
                  appendApprovalEvidenceFiles(Array.from(e.currentTarget.files || []));
                  e.currentTarget.value = '';
                }}
                className="h-10 text-xs rounded-xl bg-background file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-2 file:py-1 file:text-xs file:font-bold file:text-primary"
              />
              <p className="text-[10px] text-muted-foreground">También puedes copiar una captura y pegarla con Ctrl+V mientras este diálogo está abierto. Máximo 10 archivos.</p>
              {evidenceFiles.length > 0 && <div aria-live="polite" className="space-y-1.5 rounded-xl border border-border/50 bg-muted/[0.12] p-2.5">
                <p className="text-[10px] font-semibold text-muted-foreground">{evidenceFiles.length} de {MAX_TASK_EVIDENCE_FILES} archivos adjuntos</p>
                <ul className="space-y-1">
                  {evidenceFiles.map((file, index) => <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`} className="flex min-w-0 items-center gap-2 rounded-lg bg-background/70 px-2 py-1.5">
                    <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium" title={file.name}>{file.name}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</span>
                    <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Quitar ${file.name}`} disabled={actionLoading} onClick={() => setEvidenceFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}>
                      <XCircle className="size-4" />
                    </Button>
                  </li>)}
                </ul>
              </div>}
              <Input
                placeholder="O enlace externo https://..."
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                className="h-9 text-xs rounded-xl bg-background"
              />
            </div>
          </div>
          <DialogFooter className="border-t border-border/50 bg-muted/[0.12] px-6 py-4 sm:px-8">
            <Button variant="outline" className="rounded-xl" onClick={() => setIsApprovalOpen(false)} disabled={actionLoading}>
              Cancelar
            </Button>
            {canPerform('ACTIVITIES_TASKS', 'submit') && <Button
              onClick={handleSubmitApproval}
              disabled={actionLoading}
              className="rounded-xl px-5"
            >
              {actionLoading ? <Loader2 className="size-4 animate-spin mr-2" /> : <Send className="mr-1.5 size-4" />}
              Enviar entregable
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PauseTaskDialog
        task={pauseTarget}
        openTasks={data.filter((task) => ['PENDING', 'IN_PROGRESS'].includes(String(task.status || '').toUpperCase()))}
        saving={pauseSaving}
        onClose={() => setPauseTarget(null)}
        onConfirm={(task, payload) => void handlePauseTask(task, payload)}
      />

      {/* Dialog: Reject Task */}
      <Dialog open={isRejectOpen} onOpenChange={(open) => { setIsRejectOpen(open); if (!open) { setRejectReason(''); setRejectCategory(''); } }}>
        <DialogContent className="w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto rounded-3xl border-border/60 bg-background/95 p-0 shadow-2xl sm:max-w-[440px]">
          <DialogHeader className="border-b border-border/50 bg-gradient-to-br from-rose-500/10 via-background to-background px-6 py-5 sm:px-8">
            <div className="flex items-start gap-3 pr-6">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600">
                <XCircle className="size-5" />
              </div>
              <div>
                <DialogTitle className="font-black tracking-tight sm:text-lg">Rechazar Aprobación</DialogTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Indica los motivos por los cuales no se aprueba el entregable.
                </p>
              </div>
            </div>
          </DialogHeader>
          <div className="grid gap-4 px-6 py-6 sm:px-8">
            <p className="text-xs text-muted-foreground">
              La tarea regresará a <strong className="text-foreground">En Progreso</strong> para que el responsable realice las correcciones solicitadas.
            </p>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-xs font-bold text-foreground">¿Por qué se devuelve? <span className="text-destructive">*</span></legend>
              {REBOUND_CATEGORY_OPTIONS.map((option) => (
                <label key={option.value} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2', rejectCategory === option.value ? 'border-primary/60 bg-primary/[0.06]' : 'border-border/60 hover:bg-muted/40')}>
                  <input type="radio" name="rebound-category" className="mt-0.5 size-4 accent-[var(--primary)]" checked={rejectCategory === option.value} onChange={() => setRejectCategory(option.value)} data-testid={`activities-reject-category-${option.value}`} />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-foreground">{option.label}</span>
                    <span className="block text-[11px] text-muted-foreground">{option.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">
                Motivo del rechazo <span className="text-destructive">*</span>
              </Label>
              <Textarea
                autoFocus
                placeholder="Explica qué falta o debe corregirse..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="min-h-24 text-xs rounded-xl bg-background"
              />
            </div>
          </div>
          <DialogFooter className="border-t border-border/50 bg-muted/[0.12] px-6 py-4 sm:px-8">
            <Button variant="outline" className="rounded-xl" onClick={() => setIsRejectOpen(false)} disabled={actionLoading}>
              Cancelar
            </Button>
            {canPerform('ACTIVITIES_TASKS', 'reject') && <Button
              variant="destructive"
              onClick={handleRejectTask}
              disabled={actionLoading || !rejectReason.trim() || !rejectCategory}
              data-testid="activities-reject-confirm"
              className="rounded-xl px-5"
            >
              {actionLoading ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
              Confirmar Rechazo
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Reassign Task (historial en ActivityLog, §2.1) */}
      <ReassignTaskModal
        open={isReassignOpen}
        task={reassignTask}
        onOpenChange={(open) => {
          setIsReassignOpen(open);
          if (!open) setReassignTask(null);
        }}
        onReassigned={handleReassigned}
      />
    </div>
  );
};
