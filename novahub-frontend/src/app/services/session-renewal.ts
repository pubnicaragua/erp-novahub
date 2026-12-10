import { api } from './api';
import { getAuthTokenExpiry, storeAuthToken } from './auth-token';

const RENEW_WHEN_LESS_THAN_MS = 5 * 24 * 60 * 60 * 1000; // el token dura 7 días: se renueva a partir del segundo día de uso
const MIN_CHECK_INTERVAL_MS = 60 * 60 * 1000;
let lastCheck = 0;
let inFlight = false;

/** Sesión deslizante: si la persona usa la app, su sesión se renueva sola y no vuelve a pedir contraseña. */
export async function renewSessionIfNeeded(): Promise<void> {
  if (typeof window === 'undefined' || inFlight || Date.now() - lastCheck < MIN_CHECK_INTERVAL_MS) return;
  const token = window.localStorage.getItem('nh-auth-token') || '';
  const expiresAt = token ? getAuthTokenExpiry(token) : null;
  if (!expiresAt || expiresAt - Date.now() > RENEW_WHEN_LESS_THAN_MS || expiresAt <= Date.now()) return;
  inFlight = true;
  lastCheck = Date.now();
  try {
    const response: any = await api.post('/auth/renew', {});
    const next = response?.access_token ?? response?.data?.access_token;
    // Si mientras tanto cambió o se cerró la sesión, no se pisa.
    if (next && window.localStorage.getItem('nh-auth-token') === token) storeAuthToken(next);
  } catch {
    // Sin conexión o sesión caducada: el flujo normal de la app se encarga.
  } finally {
    inFlight = false;
  }
}

export function startSessionRenewal(): void {
  void renewSessionIfNeeded();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void renewSessionIfNeeded(); });
}
