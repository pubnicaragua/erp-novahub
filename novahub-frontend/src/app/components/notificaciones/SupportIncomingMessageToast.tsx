import { ArrowUpRight, MessageSquareText, ShieldCheck } from 'lucide-react';

interface SupportIncomingMessageToastProps {
  title: string;
  preview: string;
  onOpen: () => void;
}

export function SupportIncomingMessageToast({ title, preview, onOpen }: SupportIncomingMessageToastProps) {
  return (
    <div role="status" aria-live="polite" className="w-full max-w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-emerald-500/45 bg-card text-card-foreground shadow-2xl">
      <div className="flex items-center gap-2 bg-emerald-700 px-4 py-2.5 pr-12 text-[10px] font-black uppercase tracking-[0.12em] text-white">
        <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
        <span>Mensaje oficial de soporte</span>
      </div>
      <div className="flex min-w-0 items-start gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <MessageSquareText className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Nuevo mensaje</p>
          <p className="mt-1 break-words text-sm font-black leading-5">{title}</p>
          <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground">{preview || 'Abre la conversación para revisar el mensaje.'}</p>
          <button type="button" onClick={onOpen} className="mt-3 inline-flex items-center gap-1 rounded-md text-xs font-black text-emerald-700 outline-none transition-colors hover:text-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-emerald-300 dark:hover:text-emerald-200">
            Abrir conversación <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
