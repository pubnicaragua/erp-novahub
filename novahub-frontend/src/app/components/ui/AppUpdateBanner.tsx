import { useEffect, useState, useSyncExternalStore } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from './button';
import { clearClientCaches } from '../../utils/chunk-recovery';
import { getAvailableBuildId, startVersionWatcher, subscribeAvailableBuild } from '../../utils/app-version';

/**
 * Avisa cuando se publicó una versión nueva de NovaHub mientras esta pestaña seguía abierta.
 * Una pestaña con la versión anterior puede fallar al abrir pantallas que aún no había cargado (los módulos
 * viejos desaparecen con cada despliegue): actualizar a tiempo evita ese error.
 */
export function AppUpdateBanner() {
  const availableBuildId = useSyncExternalStore(subscribeAvailableBuild, getAvailableBuildId, () => null);
  const [updating, setUpdating] = useState(false);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);

  if (!availableBuildId || dismissedBuildId === availableBuildId) return null;

  const handleUpdate = async () => {
    setUpdating(true);
    // Se conserva el service worker (su suscripción push); solo se descarta lo que pudiera servir el documento viejo.
    await clearClientCaches({ unregisterWorkers: false });
    window.location.reload();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-10 w-full min-w-0 items-center gap-2 border-b border-primary/20 bg-primary/5 px-3 py-1.5 sm:gap-3 sm:px-4 lg:px-6"
    >
      <RefreshCw className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground sm:text-sm">
        Nueva versión disponible
      </p>
      <Button size="sm" className="h-8 shrink-0 px-3 text-xs" onClick={() => void handleUpdate()} disabled={updating}>
        {updating ? 'Actualizando…' : 'Actualizar'}
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-8 shrink-0 text-muted-foreground"
        aria-label="Cerrar aviso de actualización"
        onClick={() => setDismissedBuildId(availableBuildId)}
        disabled={updating}
      >
        <X className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function AppUpdateWatcher() {
  useEffect(() => startVersionWatcher(), []);
  return null;
}
