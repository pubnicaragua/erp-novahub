import { forwardRef, useImperativeHandle, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlignLeft, CalendarClock, CheckCircle2, Flag, ListTodo, Loader2, Paperclip, Plus, Tag, UsersRound, XCircle } from 'lucide-react';
import type { ActivityCategory, ActivityCustomField } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { DateTimePickerField } from '../ui/DateTimePickerField';
import { cn } from '../ui/utils';
import { toast } from '@/app/services/toast';
import { activityCategoriesService, tasksService } from '../../services/actividades.service';
import { storageService } from '../../services/storage.service';
import { invalidateTenantQueries } from '../../hooks/useTenantQuery';
import type { useActivityCategories } from './useActivityCategories';
import { CUSTOM_FIELD_PRESETS, MAX_CUSTOM_FIELD_LENGTH, MAX_CUSTOM_FIELDS, toCustomFieldsRecord } from './actividades.constants';

/** Valor centinela del selector de categoría del formulario (Radix no admite ''). */
export const CATEGORY_NONE = 'NONE';
export const MAX_TASK_EVIDENCE_FILES = 10;

export interface NewTaskDialogHandle {
  /** Abre el cuadro; con una categoría la deja elegida (botón «+» de una categoría). */
  open: (categoryKey?: string | null) => void;
}

interface NewTaskDialogProps {
  employees: any[];
  /** Estado de la carga de la lista de personas (la lista misma llega en `employees`). */
  usersQuery: { isLoading: boolean; isError: boolean };
  categoriesApi: ReturnType<typeof useActivityCategories>;
  canCreateTaskCategory: boolean;
  /** Se llama al crear la tarea, para refrescar la lista. */
  onCreated: () => void;
}

/**
 * Cuadro «Nueva tarea». Su formulario vive aquí y no en la lista de tareas: así, escribir en un campo vuelve a pintar
 * solo este cuadro y no cientos de filas. El borrador se conserva si se cierra y se vuelve a abrir.
 */
export const NewTaskDialog = forwardRef<NewTaskDialogHandle, NewTaskDialogProps>(function NewTaskDialog({ employees, usersQuery, categoriesApi, canCreateTaskCategory, onCreated }, ref) {
  const queryClient = useQueryClient();
  // Abrir y cerrar se decide aquí adentro: así la lista de tareas no se vuelve a pintar cada vez que se usa el cuadro.
  const [open, onOpenChange] = useState(false);
  /** Subtareas escritas al crear la tarea: una por línea. */
  const [newSubtasksText, setNewSubtasksText] = useState('');
  const [newTaskFiles, setNewTaskFiles] = useState<File[]>([]);
  const [isCreateCategoryOpen, setIsCreateCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    dueDate: '',
    priority: 'MEDIUM',
    categoryId: CATEGORY_NONE,
    customFields: {} as Record<string, string>,
    assignedTo: [] as string[],
  });

  useImperativeHandle(ref, () => ({
    open: (categoryKey) => {
      if (categoryKey !== undefined) setNewTask((prev) => ({ ...prev, categoryId: categoryKey ?? CATEGORY_NONE }));
      onOpenChange(true);
    },
  }), []);

  const setCustomFieldValue = (key: string, value: string) => {
    setNewTask((prev) => {
      const next = { ...prev.customFields };
      const trimmed = value.trim();
      if (trimmed) next[key] = value;
      else delete next[key];
      return { ...prev, customFields: next };
    });
  };

  const resetNewTaskForm = () => {
    setNewTask({
      title: '',
      description: '',
      dueDate: '',
      priority: 'MEDIUM',
      categoryId: CATEGORY_NONE,
      customFields: {},
      assignedTo: [],
    });
    setNewSubtasksText('');
    setNewTaskFiles([]);
  };

  const handleCreateCategory = async () => {
    const name = newCategoryName.trim();
    if (!name || !canCreateTaskCategory) return;

    try {
      setIsCreatingCategory(true);
      const created = await activityCategoriesService.create({ name });
      await invalidateTenantQueries(queryClient);
      await categoriesApi.refetch();
      setNewTask((current) => ({ ...current, categoryId: created.key }));
      setNewCategoryName('');
      setIsCreateCategoryOpen(false);
      toast.success('Categoría creada y asignada a la tarea');
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo crear la categoría');
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const buildCustomFieldsPayload = (values: Record<string, string>): Record<string, string> =>
    toCustomFieldsRecord(
      CUSTOM_FIELD_PRESETS
        .map((preset) => ({ key: preset.key, value: String(values[preset.key] ?? '') }))
        .filter((field) => Boolean(field.value.trim())) as ActivityCustomField[]
    );

  const appendNewTaskFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    const available = Math.max(0, MAX_TASK_EVIDENCE_FILES - newTaskFiles.length);
    const accepted = incoming.slice(0, available);
    if (accepted.length > 0) setNewTaskFiles((current) => [...current, ...accepted].slice(0, MAX_TASK_EVIDENCE_FILES));
    if (accepted.length < incoming.length) toast.error('Puedes adjuntar hasta 10 archivos a la tarea.');
  };

  const handleCreateTask = async () => {
    if (!newTask.title.trim()) {
      toast.error('El título es requerido');
      return;
    }
    const uploadedTaskFiles: Array<{ url: string; name: string; size: number; type: string }> = [];
    let createdTask = false;
    try {
      setIsCreating(true);
      const uploadFolder = `task-creation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      for (const file of newTaskFiles) {
        const uploaded = await storageService.uploadFile('task-evidence', file, { folder: uploadFolder });
        uploadedTaskFiles.push({ url: uploaded.uri, name: file.name, size: file.size, type: file.type });
      }
      const created = await tasksService.create({
        title: newTask.title.trim(),
        description: newTask.description,
        dueDate: newTask.dueDate ? new Date(newTask.dueDate).toISOString() : new Date().toISOString(),
        priority: newTask.priority as any,
        assignedTo: newTask.assignedTo as any,
        categoryId: (newTask.categoryId === CATEGORY_NONE ? null : newTask.categoryId) as ActivityCategory | null,
        customFields: buildCustomFieldsPayload(newTask.customFields),
        files: uploadedTaskFiles,
      });
      createdTask = true;
      // Título + subpuntos: cada línea del campo «Subtareas» queda como una subtarea de la tarea recién creada.
      const subtaskTitles = newSubtasksText.split(String.fromCharCode(10)).map((line) => line.trim().replace(/^[-*• ]+/, '').trim()).filter(Boolean).slice(0, 30);
      let failedSubtasks = 0;
      for (const title of subtaskTitles) {
        try {
          await tasksService.addSubtask(String((created as any)?.id), { title: title.slice(0, 200) });
        } catch {
          failedSubtasks += 1;
        }
      }
      if (failedSubtasks > 0) toast.warning(`La tarea se creó, pero ${failedSubtasks} ${failedSubtasks === 1 ? 'subtarea no se pudo guardar' : 'subtareas no se pudieron guardar'}. Agrégalas desde el detalle.`);
      toast.success('Tarea creada exitosamente');
      onOpenChange(false);
      resetNewTaskForm();
      onCreated();
    } catch (e: any) {
      if (!createdTask && uploadedTaskFiles.length > 0) {
        await Promise.allSettled(uploadedTaskFiles.map((file) => storageService.deleteFile(file.url)));
      }
      toast.error(e?.response?.data?.message || e?.message || 'Error al crear tarea');
    } finally {
      setIsCreating(false);
    }
  };

  const toggleAssignee = (empId: string) => {
    setNewTask((prev) => {
      const isAssigned = prev.assignedTo.includes(empId);
      return {
        ...prev,
        assignedTo: isAssigned ? prev.assignedTo.filter((id) => id !== empId) : [...prev.assignedTo, empId],
      };
    });
  };

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[calc(100%-2rem)] max-h-[90vh] overflow-y-auto rounded-3xl border-border/60 bg-background/95 p-0 shadow-2xl sm:max-w-2xl">
          <DialogHeader className="border-b border-border/50 bg-gradient-to-br from-primary/10 via-background to-background px-6 py-5 sm:px-8">
            <div className="flex items-start gap-3 pr-6">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <ListTodo className="size-5" />
              </div>
              <div>
                <DialogTitle className="font-black tracking-tight sm:text-lg">Crear nueva tarea</DialogTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Define el objetivo, la prioridad y quién dará seguimiento.
                </p>
              </div>
            </div>
          </DialogHeader>
          <div className="grid gap-5 px-6 py-6 sm:px-8">
            <div className="space-y-2">
              <Label htmlFor="activities-task-title" required className="flex items-center gap-1 text-xs font-bold text-foreground">
                Título de la tarea <span className="text-destructive">*</span>
              </Label>
              <Input
                autoFocus
                id="activities-task-title"
                data-testid="activities-task-title"
                placeholder="Ej. Revisar inventario"
                required
                value={newTask.title}
                onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
                className="h-11 rounded-xl bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                <AlignLeft className="size-3.5 text-primary" />
                Descripción <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <Textarea
                data-testid="activities-task-description"
                placeholder="Agrega contexto, entregables o instrucciones..."
                value={newTask.description}
                onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                className="min-h-28 resize-y rounded-xl bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-xs font-bold text-foreground" htmlFor="activities-task-subtasks">
                <ListTodo className="size-3.5 text-primary" />
                Subtareas <span className="font-normal text-muted-foreground">(opcional, una por línea)</span>
              </Label>
              <Textarea
                id="activities-task-subtasks"
                data-testid="activities-task-subtasks"
                placeholder={['No cuadra el saldo de la cuenta', 'Falta cargar el cierre del mes'].join(String.fromCharCode(10))}
                value={newSubtasksText}
                onChange={(e) => setNewSubtasksText(e.target.value)}
                className="min-h-20 resize-y rounded-xl bg-background"
              />
              <p className="text-[11px] text-muted-foreground">Cada línea se guarda como un punto de la tarea y suma al avance.</p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <CalendarClock className="size-3.5 text-primary" />
                  Vencimiento
                </Label>
                <DateTimePickerField
                  value={newTask.dueDate}
                  onChange={(val) => setNewTask({ ...newTask, dueDate: val })}
                  placeholder="Seleccionar fecha y hora"
                  className="w-full"
                />
                <p className="text-[11px] text-muted-foreground">Si lo dejas vacío, se registra ahora.</p>
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <Flag className="size-3.5 text-primary" />
                  Prioridad
                </Label>
                <Select value={newTask.priority} onValueChange={(val) => setNewTask({ ...newTask, priority: val })}>
                  <SelectTrigger data-testid="activities-task-priority" className="h-11 w-full text-sm rounded-xl">
                    <SelectValue placeholder="Selecciona prioridad" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Baja</SelectItem>
                    <SelectItem value="MEDIUM">Media</SelectItem>
                    <SelectItem value="HIGH">Alta</SelectItem>
                    <SelectItem value="URGENT">Urgente</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <Tag className="size-3.5 text-primary" />
                  Categoría / Departamento
                </Label>
                <div className="flex min-w-0 items-center gap-2">
                  <Select value={newTask.categoryId} onValueChange={(val) => setNewTask({ ...newTask, categoryId: val })}>
                    <SelectTrigger
                      data-testid="activities-task-category"
                      className="h-11 w-full min-w-0 flex-1 text-sm rounded-xl"
                    >
                      <SelectValue placeholder="Selecciona categoría" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CATEGORY_NONE}>Sin categoría</SelectItem>
                      {categoriesApi.active.map((category) => (
                        <SelectItem key={category.key} value={category.key}>
                          {category.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {canCreateTaskCategory && (
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="size-10 shrink-0 rounded-xl"
                      title="Crear categoría"
                      aria-label="Crear categoría"
                      data-testid="activities-task-category-create"
                      onClick={() => { setNewCategoryName(''); setIsCreateCategoryOpen(true); }}
                    >
                      <Plus className="size-4" />
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">Agrupa la tarea para filtrar y reportar.</p>
              </div>
              <div className="min-w-0 space-y-2">
                <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <ListTodo className="size-3.5 text-primary" />
                  Campos personalizados <span className="font-normal text-muted-foreground">(opcional)</span>
                </Label>
                <div className="grid min-w-0 gap-2 rounded-xl border border-input bg-muted/[0.12] p-3">
                  {CUSTOM_FIELD_PRESETS.slice(0, MAX_CUSTOM_FIELDS).map((preset) => (
                    <div key={preset.key} className="min-w-0 space-y-1">
                      <Label className="text-[10px] font-bold text-muted-foreground" htmlFor={`custom-${preset.key}`}>
                        {preset.label}
                      </Label>
                      <Input
                        id={`custom-${preset.key}`}
                        data-testid={`activities-task-custom-${preset.key}`}
                        placeholder={preset.placeholder}
                        maxLength={MAX_CUSTOM_FIELD_LENGTH}
                        value={newTask.customFields[preset.key] || ''}
                        onChange={(e) => setCustomFieldValue(preset.key, e.target.value)}
                        className="h-9 min-w-0 rounded-lg bg-background text-xs"
                      />
                    </div>
                  ))}
                  <p className="text-[10px] text-muted-foreground">
                    Hasta {MAX_CUSTOM_FIELDS} campos, {MAX_CUSTOM_FIELD_LENGTH} caracteres por clave y valor.
                  </p>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-xs font-bold text-foreground">
                <UsersRound className="size-3.5 text-primary" />
                Asignar responsables <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-input bg-muted/[0.12] p-2">
                {usersQuery.isLoading ? (
                  <p className="text-xs text-muted-foreground">Cargando usuarios disponibles...</p>
                ) : usersQuery.isError ? (
                  <p className="text-xs text-destructive">No se pudieron cargar los usuarios disponibles.</p>
                ) : (
                  employees.length === 0 && (
                    <p className="text-xs text-muted-foreground">No hay usuarios disponibles</p>
                  )
                )}
                {employees.map((emp) => (
                  <label
                    key={emp.id}
                    htmlFor={`emp-${emp.id}`}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-background',
                      newTask.assignedTo.includes(emp.id) && 'bg-primary/10'
                    )}
                  >
                    <input
                      type="checkbox"
                      id={`emp-${emp.id}`}
                      checked={newTask.assignedTo.includes(emp.id)}
                      onChange={() => toggleAssignee(emp.id)}
                      className="size-4 rounded border-input accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{emp.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{emp.email}</span>
                    </span>
                    {newTask.assignedTo.includes(emp.id) && (
                      <CheckCircle2 className="ml-auto size-4 shrink-0 text-primary" />
                    )}
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Selecciona uno o varios usuarios para dar seguimiento.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="activities-task-files" className="flex items-center gap-2 text-xs font-bold text-foreground">
                <Paperclip className="size-3.5 text-primary" />
                Archivos adjuntos <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <Input
                id="activities-task-files"
                data-testid="activities-task-files"
                type="file"
                multiple
                disabled={isCreating}
                onChange={(event) => {
                  appendNewTaskFiles(Array.from(event.currentTarget.files || []));
                  event.currentTarget.value = '';
                }}
                className="h-10 rounded-xl bg-background text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-2 file:py-1 file:text-xs file:font-bold file:text-primary"
              />
              <p className="text-[10px] text-muted-foreground">Puedes adjuntar hasta {MAX_TASK_EVIDENCE_FILES} archivos. Se mostrarán en el detalle de la tarea.</p>
              {newTaskFiles.length > 0 && (
                <div aria-live="polite" className="space-y-1.5 rounded-xl border border-border/50 bg-muted/[0.12] p-2.5">
                  <p className="text-[10px] font-semibold text-muted-foreground">{newTaskFiles.length} de {MAX_TASK_EVIDENCE_FILES} archivos seleccionados</p>
                  <ul className="space-y-1">
                    {newTaskFiles.map((file, index) => (
                      <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`} className="flex min-w-0 items-center gap-2 rounded-lg bg-background/70 px-2 py-1.5">
                        <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 break-words text-[11px] font-medium [overflow-wrap:anywhere]" title={file.name}>{file.name}</span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</span>
                        <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Quitar ${file.name}`} disabled={isCreating} onClick={() => setNewTaskFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}>
                          <XCircle className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="border-t border-border/50 bg-muted/[0.12] px-6 py-4 sm:px-8">
            <Button variant="outline" className="rounded-xl" onClick={() => onOpenChange(false)} disabled={isCreating}>
              Cancelar
            </Button>
            <Button
              data-testid="activities-task-submit"
              onClick={handleCreateTask}
              disabled={isCreating || !newTask.title.trim()}
              className="rounded-xl px-5"
            >
              {isCreating ? 'Creando…' : <><Plus className="mr-2 size-4" />Crear tarea</>}
            </Button>
          </DialogFooter>
        </DialogContent>
        <Dialog open={isCreateCategoryOpen} onOpenChange={(open) => { if (!isCreatingCategory) setIsCreateCategoryOpen(open); }}>
          <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-3xl border-border/60 bg-background p-0 shadow-2xl">
            <DialogHeader className="px-6 pt-6 text-left">
              <DialogTitle className="flex items-center gap-2 font-black tracking-tight">
                <Tag className="size-5 text-primary" /> Nueva categoría
              </DialogTitle>
              <p className="text-sm text-muted-foreground">Crea una categoría y selecciónala para esta tarea.</p>
            </DialogHeader>
            <div className="px-6 pb-2 pt-3">
              <Label htmlFor="new-activity-category-name" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Nombre de la categoría
              </Label>
              <Input
                id="new-activity-category-name"
                data-testid="activities-task-category-name"
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleCreateCategory(); } }}
                maxLength={60}
                autoFocus
                placeholder="Ej. Marketing, Atención a clientes..."
                className="mt-2 h-10 rounded-xl"
              />
            </div>
            <DialogFooter className="px-6 pb-6 pt-3">
              <Button type="button" variant="outline" onClick={() => setIsCreateCategoryOpen(false)} disabled={isCreatingCategory}>
                Cancelar
              </Button>
              <Button type="button" onClick={() => void handleCreateCategory()} disabled={isCreatingCategory || !newCategoryName.trim()}>
                {isCreatingCategory ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}
                {isCreatingCategory ? 'Creando…' : 'Crear categoría'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Dialog>
  );
});
