import { useEffect, useState } from 'react';
import { History, RotateCcw, Star } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { toast } from '@/app/services/toast';
import { loadRemoteSetting, saveRemoteSetting } from './formSettingsStore';
import type { FormSettings } from './officialForms';

/**
 * Historial de la configuración de impresión (factura, recibo, notas): cada cambio queda como una versión
 * con fecha. Las versiones que la persona marca como «funcionó perfecto» no se descartan nunca.
 * Vive en el navegador y en el servidor de la empresa, igual que los ajustes.
 */
export const CONCEPT_TEMPLATE_KEY = 'nh-dinico-receipt-concept-template';
const MAX_AUTOMATIC = 40;

/** Configuración favorita por forma de pago (efectivo, transferencia, tarjeta, cheque): se aplica sola al abrir un recibo de ese método. */
export const FAVORITE_METHODS: Array<{ key: string; label: string }> = [
  { key: 'CASH', label: 'Efectivo' }, { key: 'TRANSFER', label: 'Transferencia' }, { key: 'CARD', label: 'Tarjeta' }, { key: 'CHECK', label: 'Cheque' },
];
const favoriteKey = (kind: string, group: string) => `nh-dinico-fav:${kind}:${group}`;
export function readFavorite(kind: string, group: string): Partial<FormSettings> | null {
  try { const saved = localStorage.getItem(favoriteKey(kind, group)); return saved ? JSON.parse(saved) : null; } catch { return null; }
}
export function saveFavorite(kind: string, group: string, settings: unknown) {
  try { localStorage.setItem(favoriteKey(kind, group), JSON.stringify(settings)); } catch { /* sin almacenamiento */ }
  saveRemoteSetting(`fav:${kind}:${group}`, { settings });
}
export function clearFavorite(kind: string, group: string) {
  try { localStorage.removeItem(favoriteKey(kind, group)); } catch { /* sin almacenamiento */ }
  saveRemoteSetting(`fav:${kind}:${group}`, { settings: null });
}
/** Trae del servidor el favorito de un método cuando este equipo todavía no lo tiene. */
export async function loadRemoteFavorite(kind: string, group: string): Promise<Partial<FormSettings> | null> {
  const remote = await loadRemoteSetting<{ settings?: Partial<FormSettings> | null }>(`fav:${kind}:${group}`);
  if (remote?.settings) { try { localStorage.setItem(favoriteKey(kind, group), JSON.stringify(remote.settings)); } catch { /* sin almacenamiento */ } return remote.settings; }
  return null;
}

/** Barra de favoritos por método de pago: guarda la configuración actual como favorita de cada uno. */
export function FavoriteSettingsBar({ kind, currentGroup, currentSettings, onApply }: {
  kind: string; currentGroup: string; currentSettings: unknown; onApply: (settings: Partial<FormSettings>) => void;
}) {
  const [, refresh] = useState(0);
  return (
    <div className="rounded-xl border p-3" data-testid="favorite-settings">
      <p className="flex items-center gap-2 text-xs font-bold"><Star className="size-4" /> Configuración favorita por forma de pago</p>
      <p className="mt-1 text-xs text-muted-foreground">Deja guardada la configuración actual como favorita de un método: al imprimir un recibo de ese método se aplica sola.</p>
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {FAVORITE_METHODS.map((method) => {
          const saved = readFavorite(kind, method.key);
          return (
            <div key={method.key} className={`flex flex-wrap items-center justify-between gap-1.5 rounded-lg border p-2 text-xs ${method.key === currentGroup ? 'border-primary/50 bg-primary/5' : ''}`}>
              <span className="font-semibold">{saved ? '★ ' : ''}{method.label}{method.key === currentGroup ? ' · este recibo' : ''}</span>
              <span className="flex gap-1">
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { saveFavorite(kind, method.key, currentSettings); refresh((n) => n + 1); toast.success(`Favorita de ${method.label} guardada.`); }}>{saved ? 'Actualizar' : 'Guardar actual'}</Button>
                {saved && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => onApply(saved)}>Aplicar</Button>}
                {saved && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-muted-foreground" onClick={() => { clearFavorite(kind, method.key); refresh((n) => n + 1); }}>Quitar</Button>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
const historyKey = (kind: string) => `nh-dinico-history:${kind}`;

export type ConfigVersion = {
  id: string;
  savedAt: string;
  settings: Partial<FormSettings>;
  conceptTemplate?: string;
  /** Marcada por la persona como buena: se conserva siempre. */
  name?: string;
};

function readLocal(kind: string): ConfigVersion[] {
  try { return JSON.parse(localStorage.getItem(historyKey(kind)) || '[]'); } catch { return []; }
}
function writeAll(kind: string, versions: ConfigVersion[]) {
  // Se conservan todas las marcadas y las últimas automáticas.
  const named = versions.filter((version) => version.name);
  const automatic = versions.filter((version) => !version.name).slice(0, MAX_AUTOMATIC);
  const kept = [...named, ...automatic].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  try { localStorage.setItem(historyKey(kind), JSON.stringify(kept)); } catch { /* sin almacenamiento */ }
  saveRemoteSetting(`history:${kind}`, { versions: kept });
  return kept;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Guarda una versión cuando la configuración deja de cambiar (4 s sin tocar) y es distinta a la última. */
export function recordConfigSnapshot(kind: string, settings: unknown) {
  clearTimeout(timers.get(kind));
  timers.set(kind, setTimeout(() => {
    timers.delete(kind);
    let conceptTemplate = '';
    try { conceptTemplate = localStorage.getItem(CONCEPT_TEMPLATE_KEY) || ''; } catch { /* sin almacenamiento */ }
    const current = readLocal(kind);
    const sameAsLast = current[0] && JSON.stringify(current[0].settings) === JSON.stringify(settings) && (current[0].conceptTemplate || '') === conceptTemplate;
    if (sameAsLast) return;
    writeAll(kind, [{ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: new Date().toISOString(), settings: settings as Partial<FormSettings>, conceptTemplate }, ...current]);
  }, 4000));
}

function summary(version: ConfigVersion) {
  const s = version.settings || {};
  const parts = [
    s.widthMm && s.heightMm ? `Papel ${s.widthMm}×${s.heightMm} mm` : '',
    typeof s.offsetXMm === 'number' || typeof s.offsetYMm === 'number' ? `Mover ${s.offsetXMm ?? 0} / ${s.offsetYMm ?? 0} mm` : '',
    s.mode === 'FULL' ? 'Formulario completo' : s.mode ? 'Solo datos' : '',
    version.conceptTemplate ? `Concepto: ${version.conceptTemplate.replace('{factura}', 'XXXX')}` : '',
  ].filter(Boolean);
  return parts.join(' · ') || 'Configuración';
}

export function FormSettingsHistory({ kind, currentSettings, onRestore }: {
  kind: string;
  currentSettings: unknown;
  onRestore: (settings: Partial<FormSettings>, conceptTemplate: string) => void;
}) {
  const [versions, setVersions] = useState<ConfigVersion[]>(() => readLocal(kind));
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState('');

  useEffect(() => {
    let live = true;
    void loadRemoteSetting<{ versions?: ConfigVersion[] }>(`history:${kind}`).then((remote) => {
      if (!live || !remote?.versions?.length) return;
      // Se juntan las del servidor y las de este equipo sin repetir.
      const byId = new Map<string, ConfigVersion>();
      for (const version of [...remote.versions, ...readLocal(kind)]) byId.set(version.id, { ...byId.get(version.id), ...version });
      setVersions(writeAll(kind, [...byId.values()]));
    });
    return () => { live = false; };
  }, [kind]);

  const mark = (id: string) => {
    const label = name.trim();
    if (label.length < 2) return;
    setVersions(writeAll(kind, versions.map((version) => version.id === id ? { ...version, name: label } : version)));
    setNaming(null); setName('');
    toast.success('Versión marcada: no se descartará nunca.');
  };
  const unmark = (id: string) => setVersions(writeAll(kind, versions.map((version) => version.id === id ? { ...version, name: undefined } : version)));
  const restore = (version: ConfigVersion) => {
    // Antes de restaurar, lo que hay ahora queda guardado como versión para poder volver.
    let conceptTemplate = '';
    try { conceptTemplate = localStorage.getItem(CONCEPT_TEMPLATE_KEY) || ''; } catch { /* sin almacenamiento */ }
    const stamp = { id: `${Date.now().toString(36)}pre`, savedAt: new Date().toISOString(), settings: currentSettings as Partial<FormSettings>, conceptTemplate };
    setVersions(writeAll(kind, [stamp, ...versions]));
    onRestore(version.settings, version.conceptTemplate || '');
    toast.success('Configuración restaurada. Haz una hoja de prueba para confirmar.');
  };

  return (
    <details className="rounded-xl border p-3" data-testid="config-history">
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold"><History className="size-4" /> Historial de la configuración ({versions.length})</summary>
      <p className="mt-2 text-xs text-muted-foreground">Cada cambio queda guardado. Marca con la estrella la que funcionó perfecto y esa no se descarta nunca; para volver a ella, pulsa Restaurar.</p>
      <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
        {versions.length === 0 && <li className="text-xs text-muted-foreground">Aún no hay versiones: aparecerán al cambiar la configuración.</li>}
        {versions.map((version) => (
          <li key={version.id} className={`rounded-lg border p-2 text-xs ${version.name ? 'border-amber-400/60 bg-amber-50/60' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{version.name ? `★ ${version.name}` : new Date(version.savedAt).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <span className="flex gap-1">
                {version.name
                  ? <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => unmark(version.id)}>Quitar estrella</Button>
                  : <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => { setNaming(version.id); setName(''); }}><Star className="mr-1 size-3" />Funcionó perfecto</Button>}
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => restore(version)}><RotateCcw className="mr-1 size-3" />Restaurar</Button>
              </span>
            </div>
            {version.name && <p className="text-[11px] text-muted-foreground">{new Date(version.savedAt).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
            <p className="mt-0.5 text-[11px] text-muted-foreground">{summary(version)}</p>
            {naming === version.id && (
              <div className="mt-2 flex gap-2">
                <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nombre, por ejemplo: Recibo bien alineado" className="h-8" autoFocus />
                <Button type="button" size="sm" className="h-8" onClick={() => mark(version.id)} disabled={name.trim().length < 2}>Guardar</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
