import { api } from '../../../services/api';

/**
 * Los ajustes de impresión viven en el servidor (por empresa) y en el navegador como copia.
 * Así no se pierden al cambiar de equipo, limpiar el navegador ni al publicar una versión nueva.
 */
const safeKey = (key: string) => key.replace(/[^A-Za-z0-9:_.\-]/g, '_').slice(0, 80);
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function saveRemoteSetting(rawKey: string, values: unknown) {
  const key = safeKey(rawKey);
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    void api.put(`/dinico-form-settings/${encodeURIComponent(key)}`, { values }).catch(() => undefined);
  }, 600));
}

export async function loadRemoteSetting<T = Record<string, unknown>>(rawKey: string): Promise<T | null> {
  const key = safeKey(rawKey);
  try {
    const result = await api.get<{ found: boolean; values: T | null }>(`/dinico-form-settings/${encodeURIComponent(key)}`);
    return result?.found ? result.values : null;
  } catch { return null; }
}
