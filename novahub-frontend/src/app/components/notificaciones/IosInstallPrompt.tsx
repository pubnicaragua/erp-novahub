import { useEffect, useState } from 'react';
import { BellRing, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { Button } from '../ui/button';
import { isIosDevice, isStandalonePwa } from '../../utils/pushSubscription';

const SNOOZE_KEY = 'nh-ios-install-snoozed-until';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

const isSnoozed = () => {
  try { return Number(window.localStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch { return false; }
};

/** iPhone/iPad no ofrece botón de instalar: se explica cómo añadir la app a la pantalla de inicio (único modo de recibir avisos y mantener la sesión). */
export function IosInstallPrompt() {
  const [visible, setVisible] = useState(false);
  // Chrome/Firefox/Edge en iOS y los navegadores dentro de otras apps (WhatsApp, Facebook…) no instalan igual que Safari.
  const [needsSafari, setNeedsSafari] = useState(false);

  useEffect(() => {
    if (!isIosDevice() || isStandalonePwa() || isSnoozed()) return;
    const ua = navigator.userAgent || '';
    setNeedsSafari(/FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|\bGSA\b/i.test(ua));
    const timer = window.setTimeout(() => setVisible(true), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  const snooze = () => {
    setVisible(false);
    try { window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch { /* preferencia opcional */ }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-3 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="Instalar NovaHub en tu iPhone">
      <div className="w-full max-w-md rounded-3xl border border-primary/20 bg-background p-5 shadow-2xl" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="flex items-start gap-3">
          <img src="/apple-touch-icon.png" alt="" className="size-14 shrink-0 rounded-2xl border border-border/60" />
          <div className="min-w-0 flex-1">
            <p className="text-base font-black text-foreground">Instala NovaHub en tu iPhone</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">Se abre como una app, tu sesión queda iniciada y recibes los avisos de tareas, mensajes y alertas.</p>
          </div>
          <button type="button" className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" onClick={snooze} aria-label="Cerrar"><X className="size-4" /></button>
        </div>

        {needsSafari && (
          <p className="mt-4 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
            Este navegador no puede instalarla. Abre esta misma dirección en <b>Safari</b> y sigue los pasos.
          </p>
        )}

        <ol className="mt-4 space-y-3 text-sm">
          <li className="flex items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Share className="size-4" /></span><span>Toca el botón <b>Compartir</b> (el cuadro con la flecha hacia arriba) en la barra de Safari.</span></li>
          <li className="flex items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><PlusSquare className="size-4" /></span><span>Elige <b>Añadir a pantalla de inicio</b> y luego <b>Añadir</b>.</span></li>
          <li className="flex items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Smartphone className="size-4" /></span><span>Abre <b>NovaHub</b> desde el ícono nuevo e inicia sesión una vez.</span></li>
          <li className="flex items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><BellRing className="size-4" /></span><span>Cuando pregunte, toca <b>Permitir</b> para recibir las notificaciones.</span></li>
        </ol>

        <div className="mt-5 flex gap-2">
          <Button type="button" className="flex-1 rounded-xl" onClick={snooze}>Entendido</Button>
        </div>
        <p className="mt-2 text-center text-[11px] text-muted-foreground">Te lo recordaremos en unos días si aún no la instalas.</p>
      </div>
    </div>
  );
}
