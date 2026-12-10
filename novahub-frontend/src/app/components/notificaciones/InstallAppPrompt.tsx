import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { Button } from '../ui/button';
import { isIosDevice, isStandalonePwa } from '../../utils/pushSubscription';

const SNOOZE_KEY = 'nh-install-app-snoozed-until';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

const isSnoozed = () => {
  try { return Number(window.localStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch { return false; }
};

/**
 * Botón «Instalar» que aparece al entrar. Android/Chrome/Edge instalan directo; iPhone y iPad no permiten
 * instalar desde un botón (Apple solo lo deja desde Safari), así que el botón abre el menú Compartir del
 * teléfono, donde está «Añadir a pantalla de inicio».
 */
export function InstallAppPrompt() {
  const [visible, setVisible] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const ios = isIosDevice();
  // Los navegadores dentro de otras apps (WhatsApp, Facebook…) y Chrome/Firefox en iOS no instalan como Safari.
  const notSafari = ios && /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|\bGSA\b|CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent || '');

  useEffect(() => {
    if (isStandalonePwa() || isSnoozed()) return;
    if (ios) { setVisible(true); return; }
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallEvent); setVisible(true); };
    const onInstalled = () => setVisible(false);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, [ios]);

  if (!visible) return null;

  const snooze = () => {
    setVisible(false);
    try { window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch { /* preferencia opcional */ }
  };

  const install = async () => {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') setVisible(false); else snooze();
      return;
    }
    // iOS: abre el menú Compartir; ahí se elige «Añadir a pantalla de inicio».
    setShowSteps(true);
    if (!notSafari && typeof navigator.share === 'function') {
      try { await navigator.share({ title: 'NovaHub ERP', url: window.location.origin }); } catch { /* cerró el menú */ }
    }
  };

  return (
    <div className="fixed inset-x-3 z-[80] mx-auto max-w-md rounded-2xl border border-primary/25 bg-background/95 p-3 shadow-2xl backdrop-blur-xl" style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }} role="dialog" aria-label="Instalar NovaHub como app">
      <div className="flex items-center gap-3">
        <img src="/apple-touch-icon.png" alt="" className="size-11 shrink-0 rounded-xl border border-border/60" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-foreground">Instala NovaHub como app</p>
          <p className="text-[11px] leading-4 text-muted-foreground">Sesión siempre iniciada y avisos de tareas y mensajes.</p>
        </div>
        <Button type="button" size="sm" className="shrink-0 gap-1.5 rounded-xl" onClick={() => void install()}><Download className="size-4" /> Instalar</Button>
        <button type="button" className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" onClick={snooze} aria-label="Ahora no"><X className="size-4" /></button>
      </div>
      {showSteps && (
        <div className="mt-3 space-y-2 border-t border-border/50 pt-3 text-xs">
          {notSafari && <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 font-semibold text-amber-700 dark:text-amber-300">Abre esta misma dirección en <b>Safari</b> para poder instalarla.</p>}
          <p className="flex items-center gap-2"><Share className="size-4 shrink-0 text-primary" /><span>En el menú que se abrió (o con el botón <b>Compartir</b> de Safari) busca…</span></p>
          <p className="flex items-center gap-2"><PlusSquare className="size-4 shrink-0 text-primary" /><span><b>Añadir a pantalla de inicio</b> → <b>Añadir</b>. Luego abre NovaHub desde su ícono y toca <b>Permitir</b> en las notificaciones.</span></p>
        </div>
      )}
    </div>
  );
}
