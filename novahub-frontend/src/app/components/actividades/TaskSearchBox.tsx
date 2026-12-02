import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '../ui/input';

/** Espera esto después de la última letra antes de filtrar la lista (así escribir no se siente pegado). */
export const SEARCH_DELAY_MS = 250;

interface TaskSearchBoxProps {
  /** Texto con el que está filtrada la lista ahora. */
  value: string;
  onCommit: (value: string) => void;
}

/**
 * Buscador de tareas. Lo que se escribe se ve al instante; la lista se filtra cuando la persona hace una pausa. El texto
 * vive aquí y no en la lista de tareas, para que cada letra no vuelva a pintar cientos de filas.
 */
export function TaskSearchBox({ value, onCommit }: TaskSearchBoxProps) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  // «Limpiar filtros» o una vista guardada cambian el texto desde afuera: el buscador lo copia en el mismo pintado.
  if (value !== seen) { setSeen(value); setText(value); }

  useEffect(() => {
    if (text === value) return undefined;
    const timer = window.setTimeout(() => onCommit(text), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
    // `value` se compara en cada cambio de `text`; confirmar de nuevo el mismo valor no hace nada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <div className="relative min-w-0 flex-1 basis-[16rem]">
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/40" />
      <Input
        data-testid="activities-task-search"
        placeholder="Buscar por título..."
        className="h-10 w-full rounded-xl border-border/50 bg-background/50 pl-9 text-xs"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  );
}
