import { useState, useEffect, useCallback } from 'react';
import {
  Ship,
  PackageCheck,
  Plus,
  RefreshCw,
  Calendar,
  Trash2,
  Truck,
  Landmark,
  Ban,
} from 'lucide-react';
import { toast } from '@/app/services/toast';
import { getApiErrorMessage } from '@/app/services/api';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { RequiredReasonField } from '../ui/RequiredReasonField';
import {
  intlImportsService,
  INTL_CONTAINER_STATUS_LABELS,
  type IntlImportContainer,
  type IntlImportContainerStatus,
  type IntlImportConfig,
} from '../../services/intl-imports.service';
import { NewContainerModal } from './modals/NewContainerModal';
import { AssignPackagesModal } from './modals/AssignPackagesModal';
import { IntlContainerDetailSheet } from './modals/IntlContainerDetailSheet';
import { formatCurrencyAmount, formatQuantityNumber } from '../../utils/currency';

interface ContainersTabProps {
  canCreate?: boolean;
  canDelete?: boolean;
  canAssignPackages?: boolean;
  canUnassignPackages?: boolean;
  canMovePackages?: boolean;
  canConsolidate?: boolean;
  canDispatch?: boolean;
  canSendToCustoms?: boolean;
  canCancel?: boolean;
}

const containerBadgeVariant = (status: IntlImportContainerStatus) => {
  switch (status) {
    case 'OPEN':
      return 'secondary';
    case 'CONSOLIDATED':
      return 'outline';
    case 'IN_TRANSIT':
      return 'default';
    case 'CUSTOMS_CLEARANCE':
      return 'secondary';
    case 'COMPLETED':
      return 'default';
    case 'CANCELLED':
      return 'destructive';
    default:
      return 'secondary';
  }
};

export function ContainersTab({
  canCreate = false,
  canDelete = false,
  canAssignPackages = false,
  canUnassignPackages = false,
  canMovePackages = false,
  canConsolidate = false,
  canDispatch = false,
  canSendToCustoms = false,
  canCancel = false,
}: ContainersTabProps) {
  const canDeleteContainer = canDelete && canUnassignPackages;
  const [containers, setContainers] = useState<IntlImportContainer[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [config, setConfig] = useState<IntlImportConfig | null>(null);

  // Modals & Actions
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [assignContainer, setAssignContainer] = useState<IntlImportContainer | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [containerToDelete, setContainerToDelete] = useState<IntlImportContainer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [containerToCancel, setContainerToCancel] = useState<IntlImportContainer | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonAttempted, setCancelReasonAttempted] = useState(false);
  const [statusUpdatingContainerId, setStatusUpdatingContainerId] = useState<string | null>(null);

  // Detail sheet
  const [detailContainer, setDetailContainer] = useState<IntlImportContainer | null>(null);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);

  useEffect(() => {
    intlImportsService.getConfig().then(setConfig).catch(() => undefined);
  }, []);

  const fetchContainers = useCallback(async () => {
    try {
      setLoading(true);
      const data = await intlImportsService.listContainers({
        status: (statusFilter as IntlImportContainerStatus) || undefined,
      });
      setContainers(data || []);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Error al cargar contenedores'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const updateContainerStatus = async (
    container: IntlImportContainer,
    status: IntlImportContainerStatus,
    allowed: boolean,
    reason?: string,
  ): Promise<boolean> => {
    if (!allowed || container.isClosed || statusUpdatingContainerId) return false;
    try {
      setStatusUpdatingContainerId(container.id);
      await intlImportsService.updateContainer(container.id, { status, ...(status === 'CANCELLED' ? { reason: reason?.trim() } : {}) });
      toast.success(`Contenedor ${container.containerNumber}: ${INTL_CONTAINER_STATUS_LABELS[status]}`);
      await fetchContainers();
      return true;
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'No se pudo cambiar el estado del contenedor'));
      return false;
    } finally {
      setStatusUpdatingContainerId(null);
    }
  };

  const handleCancelContainer = async () => {
    if (!canCancel || !containerToCancel) return;
    if (!cancelReason.trim()) { setCancelReasonAttempted(true); return false; }
    const cancelled = await updateContainerStatus(containerToCancel, 'CANCELLED', canCancel, cancelReason.trim());
    if (cancelled) {
      setContainerToCancel(null);
      setCancelReason('');
      setCancelReasonAttempted(false);
    }
    return cancelled;
  };

  useEffect(() => {
    let isMounted = true;
    intlImportsService
      .listContainers({
        status: (statusFilter as IntlImportContainerStatus) || undefined,
      })
      .then((data) => {
        if (isMounted) {
          setContainers(data || []);
          setLoading(false);
        }
      })
      .catch((error) => {
        if (isMounted) {
          toast.error(getApiErrorMessage(error, 'Error al cargar contenedores'));
          setLoading(false);
        }
      });
    return () => {
      isMounted = false;
    };
  }, [statusFilter]);

  const handleDeleteContainer = async () => {
    if (!canDeleteContainer || !containerToDelete) return;
    try {
      setDeleting(true);
      await intlImportsService.deleteContainer(containerToDelete.id);
      toast.success(`Contenedor ${containerToDelete.containerNumber} eliminado exitosamente`);
      setContainerToDelete(null);
      await fetchContainers();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Error al eliminar el contenedor'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Barra de Acciones y Filtros */}
      <Card className="p-3.5 sm:p-4 border-border/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground">
            <Ship className="size-5 text-primary shrink-0" />
            <span>Contenedores Marítimos</span>
          </div>

          <select
            className="text-xs rounded-md border border-border bg-background px-2.5 py-2 h-9 w-full sm:w-auto"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Todos los Estados</option>
            {Object.entries(INTL_CONTAINER_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto sm:justify-end">
          <Button variant="outline" size="sm" onClick={fetchContainers} disabled={loading} className="w-full sm:w-auto">
            <RefreshCw className={`size-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </Button>

          {canCreate && (
            <Button size="sm" onClick={() => setNewModalOpen(true)} className="w-full sm:w-auto shrink-0">
              <Plus className="size-4 mr-1.5" />
              Nuevo Contenedor
            </Button>
          )}
        </div>
      </Card>

      {/* Grid de Contenedores */}
      {loading ? (
        <div className="text-center py-12 text-muted-foreground text-xs">Cargando lotes de contenedores...</div>
      ) : containers.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground text-xs border-dashed">
          No hay contenedores registrados. Haz clic en "Nuevo Contenedor" para iniciar la consolidación.
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
          {containers.map((c) => {
            // La capacidad se mide en CBM facturables: el backend ya devuelve el
            // total calculado, el fallback solo cubre respuestas sin el campo.
            const usedCbm =
              c.totalBillableCbm ??
              (c.packages || []).reduce((sum, p) => sum + (Number(p.billableCbm) || 0), 0);
            const maxCbm = c.capacityCbm || c.maxCapacityCbm || 20;
            const cbmPercent = maxCbm > 0 ? Math.min(100, Math.round((usedCbm / maxCbm) * 100)) : 0;
            const isCbmBillable = c.totalBillableCbm != null && c.totalBillableCbm !== c.totalVolumeCbm;

            const usedWeight = c.totalActualWeightKg ?? (c.packages || []).reduce((sum, p) => sum + (Number(p.actualWeightKg) || 0), 0);
            const maxWeight = c.maxWeightKg || 5000;
            const weightPercent = maxWeight > 0 ? Math.min(100, Math.round((usedWeight / maxWeight) * 100)) : 0;

            const totalExpenses = c.totalExpensesUsd ?? (c.expenses || []).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

            const isCbmFull = cbmPercent >= 85;
            const isWeightFull = weightPercent >= 85;

            return (
              <Card key={c.id} className="p-4 sm:p-5 border-border/80 flex flex-col justify-between space-y-4 hover:shadow-md transition-shadow min-w-0">
                <div>
                  {/* Card Header */}
                  <div
                    className="flex flex-wrap items-start justify-between gap-2 mb-2 cursor-pointer group/header"
                    onClick={() => {
                      setDetailContainer(c);
                      setDetailSheetOpen(true);
                    }}
                    title="Ver detalle del contenedor"
                  >
                    <div className="min-w-0">
                      <h3 className="font-mono font-bold text-base text-foreground flex items-center gap-2 group-hover/header:text-primary transition-colors break-all">
                        {c.containerNumber}
                      </h3>
                      {c.sealNumber && (
                        <span className="text-[11px] text-muted-foreground block font-mono truncate">Sello: {c.sealNumber}</span>
                      )}
                    </div>
                    <Badge variant={containerBadgeVariant(c.status)} className="shrink-0">
                      {INTL_CONTAINER_STATUS_LABELS[c.status] || c.status}
                    </Badge>
                  </div>

                  {/* Indicador de Factor Límite de Llenado y Progreso Dual (CBM + kg) */}
                  <div className="space-y-2.5 my-3 bg-muted/30 p-2.5 rounded-lg border border-border/40">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="text-muted-foreground font-medium">Factor Límite de Carga:</span>
                      <Badge variant="outline" className="font-mono text-[10px] py-0.5 px-2 bg-background font-medium border-border/70 text-foreground">
                        {weightPercent > cbmPercent
                          ? 'Llenado por Peso (kg)'
                          : cbmPercent > weightPercent
                          ? 'Llenado por Volumen (CBM)'
                          : 'Carga Equilibrada'}
                      </Badge>
                    </div>

                    {/* Capacidad CBM Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between gap-2 text-xs font-semibold">
                        <span className="text-muted-foreground">Ocupación Volumétrica:</span>
                        <span className={`font-mono text-right ${isCbmFull ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-foreground'}`}>
                          {formatQuantityNumber(usedCbm, true, 2)} / {formatQuantityNumber(maxCbm, true, 2)} CBM ({cbmPercent}%)
                        </span>
                      </div>
                      {isCbmBillable && (
                        <div className="text-[10px] text-muted-foreground">
                          CBM facturables · volumen físico {formatQuantityNumber(c.totalVolumeCbm ?? 0, true, 2)}
                        </div>
                      )}
                      <div className="w-full bg-border/60 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            isCbmFull ? 'bg-amber-500' : 'bg-primary'
                          }`}
                          style={{ width: `${cbmPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Capacidad Peso (kg) Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between gap-2 text-xs font-semibold">
                        <span className="text-muted-foreground">Ocupación por Peso:</span>
                        <span className={`font-mono text-right ${isWeightFull ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-foreground'}`}>
                          {formatQuantityNumber(usedWeight, true, 2)} / {formatQuantityNumber(maxWeight, true, 2)} kg ({weightPercent}%)
                        </span>
                      </div>
                      <div className="w-full bg-border/60 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            isWeightFull ? 'bg-amber-500' : 'bg-primary/80'
                          }`}
                          style={{ width: `${weightPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Detalles y Métricas */}
                  <div className="grid grid-cols-2 gap-2 text-xs py-1">
                    <div className="bg-background p-2 rounded border border-border/50 min-w-0">
                      <span className="text-muted-foreground text-[11px] block">Paquetes:</span>
                      <span className="font-bold text-foreground font-mono">{c.packagesCount || c.packages?.length || 0} unid.</span>
                    </div>

                    <div className="bg-background p-2 rounded border border-border/50 min-w-0">
                      <span className="text-muted-foreground text-[11px] block">Peso Real:</span>
                      <span className="font-bold text-foreground font-mono truncate block">{formatQuantityNumber(usedWeight, true, 1)} / {formatQuantityNumber(maxWeight, true, 1)} kg</span>
                    </div>

                    <div className="bg-background p-2 rounded border border-border/50 col-span-2 flex justify-between items-center gap-2">
                      <span className="text-muted-foreground text-[11px]">Gastos Acumulados:</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                        {formatCurrencyAmount(totalExpenses, 'USD')}
                      </span>
                    </div>
                  </div>

                  {/* Fechas Marítimas */}
                  {(c.estimatedDeparture || c.estimatedArrival) && (
                    <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground pt-2 border-t border-border/40">
                      <Calendar className="size-3.5 text-muted-foreground shrink-0" />
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {c.estimatedDeparture && <span>ETD: {new Date(c.estimatedDeparture).toLocaleDateString('es-NI')}</span>}
                        {c.estimatedDeparture && c.estimatedArrival && <span>•</span>}
                        {c.estimatedArrival && <span>ETA: {new Date(c.estimatedArrival).toLocaleDateString('es-NI')}</span>}
                      </div>
                    </div>
                  )}
                </div>

                {/* Acciones */}
                <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2">
                  {!c.isClosed && canDeleteContainer ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive px-2 shrink-0"
                      title="Eliminar contenedor"
                      aria-label={`Eliminar contenedor ${c.containerNumber}`}
                      onClick={() => setContainerToDelete(c)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  ) : <div />}

                  <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end">
                    {c.status === 'OPEN' && canConsolidate && (c.packagesCount || c.packages?.length || 0) > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={Boolean(statusUpdatingContainerId)}
                        onClick={() => void updateContainerStatus(c, 'CONSOLIDATED', canConsolidate)}
                        aria-label={`Consolidar contenedor ${c.containerNumber}`}
                      >
                        <PackageCheck className="size-4 mr-1.5 text-primary" /> Consolidar
                      </Button>
                    )}
                    {c.status === 'CONSOLIDATED' && canDispatch && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={Boolean(statusUpdatingContainerId)}
                        onClick={() => void updateContainerStatus(c, 'IN_TRANSIT', canDispatch)}
                        aria-label={`Despachar contenedor ${c.containerNumber}`}
                      >
                        <Truck className="size-4 mr-1.5 text-primary" /> Despachar
                      </Button>
                    )}
                    {c.status === 'IN_TRANSIT' && canSendToCustoms && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={Boolean(statusUpdatingContainerId)}
                        onClick={() => void updateContainerStatus(c, 'CUSTOMS_CLEARANCE', canSendToCustoms)}
                        aria-label={`Enviar a aduana el contenedor ${c.containerNumber}`}
                      >
                        <Landmark className="size-4 mr-1.5 text-primary" /> Enviar a aduana
                      </Button>
                    )}
                    {!c.isClosed && c.status !== 'CANCELLED' && canCancel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={Boolean(statusUpdatingContainerId)}
                        onClick={() => setContainerToCancel(c)}
                        aria-label={`Cancelar contenedor ${c.containerNumber}`}
                      >
                        <Ban className="size-4 mr-1.5" /> Cancelar
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDetailContainer(c);
                        setDetailSheetOpen(true);
                      }}
                    >
                      Ver Detalle
                    </Button>

                    {c.status === 'OPEN' && canAssignPackages && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAssignContainer(c);
                          setAssignModalOpen(true);
                        }}
                      >
                        <PackageCheck className="size-4 mr-1.5 text-primary" />
                        Asignar Paquetes
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modales */}
      <NewContainerModal
        open={newModalOpen}
        onOpenChange={setNewModalOpen}
        onSuccess={() => fetchContainers()}
        defaultCbm={config?.defaultContainerCbm}
        defaultMaxKg={config?.defaultContainerMaxKg}
        canCreate={canCreate}
      />

      <AssignPackagesModal
        container={assignContainer}
        open={assignModalOpen}
        onOpenChange={setAssignModalOpen}
        onSuccess={() => fetchContainers()}
        canAssign={canAssignPackages}
      />

      <ConfirmDialog
        open={canDeleteContainer && Boolean(containerToDelete)}
        onOpenChange={(open) => !open && setContainerToDelete(null)}
        title={`¿Eliminar contenedor ${containerToDelete?.containerNumber}?`}
        description="Esta acción eliminará el contenedor y desasignará sus paquetes, devolviéndolos al estado en Bodega Origen. Los gastos asociados también serán removidos."
        confirmLabel="Eliminar contenedor"
        variant="destructive"
        loading={deleting}
        onConfirm={handleDeleteContainer}
      />

      <ConfirmDialog
        open={canCancel && Boolean(containerToCancel)}
        onOpenChange={(open) => { if (!open && statusUpdatingContainerId !== containerToCancel?.id) { setContainerToCancel(null); setCancelReason(''); setCancelReasonAttempted(false); } }}
        title={`¿Cancelar contenedor ${containerToCancel?.containerNumber}?`}
        description="El contenedor pasará a estado cancelado y los paquetes asociados también quedarán cancelados, conservando su historial de trazabilidad."
        confirmLabel="Cancelar contenedor"
        variant="destructive"
        loading={statusUpdatingContainerId === containerToCancel?.id}
        children={<RequiredReasonField id="intl-container-cancel-reason" label="Motivo de cancelación" value={cancelReason} onChange={setCancelReason} attempted={cancelReasonAttempted} disabled={statusUpdatingContainerId === containerToCancel?.id} />}
        onConfirm={handleCancelContainer}
      />

      <IntlContainerDetailSheet
        container={detailContainer}
        open={detailSheetOpen}
        onOpenChange={setDetailSheetOpen}
        onRefresh={fetchContainers}
        canMovePackages={canMovePackages}
        canUnassignPackages={canUnassignPackages}
      />
    </div>
  );
}
