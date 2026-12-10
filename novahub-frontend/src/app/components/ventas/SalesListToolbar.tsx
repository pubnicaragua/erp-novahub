import { useState, type ReactNode } from 'react';
import { Check, MoreHorizontal, Search, Settings2, SlidersHorizontal } from 'lucide-react';
import { useUserViewPreferences } from '../../hooks/useUserViewPreferences';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface SalesListColumnOption {
  key: string;
  label: string;
}

export interface SalesListToolbarProps {
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  filters: ReactNode;
  filterActive?: boolean;
  moreLabel: string;
  moreOptions?: ReactNode;
  notificationAction?: ReactNode;
  columnOptions?: SalesListColumnOption[];
  preferenceKey?: string;
  createAction?: ReactNode;
  dataTourId?: string;
}

/** Barra común para listados de Ventas: búsqueda, filtros, opciones y creación. */
export function SalesListToolbar({
  searchPlaceholder,
  searchValue,
  onSearchChange,
  filters,
  filterActive = false,
  moreLabel,
  moreOptions,
  notificationAction,
  columnOptions,
  preferenceKey,
  createAction,
  dataTourId = 'sales-list-actions',
}: SalesListToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [columnConfigOpen, setColumnConfigOpen] = useState(false);
  const savedView = useUserViewPreferences(preferenceKey);
  const columnKeys = columnOptions?.map(({ key }) => key) || [];
  const storedColumnKeys = savedView.preferences.visibleColumnKeys?.filter((key) => columnKeys.includes(key));
  const visibleColumnKeys = storedColumnKeys?.length ? storedColumnKeys : columnKeys;

  const toggleColumn = (key: string) => {
    const active = visibleColumnKeys.includes(key);
    const next = active
      ? visibleColumnKeys.length > 1 ? visibleColumnKeys.filter((columnKey) => columnKey !== key) : visibleColumnKeys
      : [...visibleColumnKeys, key];
    void savedView.save({ visibleColumnKeys: next });
  };

  return (
    <>
      <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen} className="min-w-0 space-y-3">
        <div className="erp-list-toolbar flex min-w-0 flex-wrap items-center gap-2 py-2" data-tour={dataTourId}>
        <div className="relative min-w-0 w-full flex-1 sm:min-w-[16rem] sm:max-w-[22rem]">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/50" />
          <Input
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            className="h-10 w-full rounded-xl border-border/50 bg-background/50 pl-9 text-xs font-bold tracking-wide"
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant={filterActive ? 'secondary' : 'outline'}
              aria-label={`Mostrar filtros: ${moreLabel}`}
              className="h-10 shrink-0 gap-2 rounded-xl border-border/50 px-3 text-[10px] font-black uppercase tracking-widest"
            >
              <SlidersHorizontal className="size-4" /> Filtros
            </Button>
          </CollapsibleTrigger>
          {notificationAction}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                aria-label={`Más opciones: ${moreLabel}`}
                title={`Más opciones: ${moreLabel}`}
                className="h-10 shrink-0 gap-1.5 rounded-xl border-border/50 px-3 text-[10px] font-black uppercase tracking-widest"
              >
                <MoreHorizontal className="size-4" /> Más
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
              <DropdownMenuLabel className="px-3 text-[10px] uppercase tracking-widest text-muted-foreground">
                Opciones de {moreLabel.toLowerCase()}
              </DropdownMenuLabel>
              {moreOptions}
              {columnOptions && preferenceKey && (
                <>
                  {moreOptions && <DropdownMenuSeparator />}
                  <DropdownMenuItem onSelect={() => setColumnConfigOpen(true)}>
                    <Settings2 className="size-4" /> Configurar columnas
                    <span className="ml-auto text-[10px] text-muted-foreground">{visibleColumnKeys.length}</span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {createAction && <div className="ml-auto flex shrink-0">{createAction}</div>}
        </div>
        </div>
        <CollapsibleContent className="min-w-0 rounded-xl border border-border/50 bg-card/40 p-3 sm:p-4">
          <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {filters}
          </div>
        </CollapsibleContent>
      </Collapsible>
      {columnOptions && preferenceKey && (
        <Dialog open={columnConfigOpen} onOpenChange={setColumnConfigOpen}>
          <DialogContent className="w-[calc(100%-2rem)] !max-w-2xl rounded-3xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Settings2 className="size-5 text-primary" /> Configurar columnas</DialogTitle>
              <DialogDescription>Elige qué información quieres ver. La tabla se ajustará automáticamente y reflejará los cambios al instante.</DialogDescription>
            </DialogHeader>
            <div className="grid max-h-[55vh] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {columnOptions.map(({ key, label }) => {
                const active = visibleColumnKeys.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    disabled={savedView.isLoading || Boolean(savedView.loadError)}
                    onClick={() => toggleColumn(key)}
                    className={`flex min-h-11 items-center justify-between rounded-xl border px-3 text-left text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'border-primary bg-primary/10 text-foreground' : 'border-border/60 bg-muted/10 text-muted-foreground hover:border-primary/50'}`}
                  >
                    <span>{label}</span>
                    {active && <Check className="size-4 text-primary" />}
                  </button>
                );
              })}
            </div>
            {savedView.loadError && <p role="alert" className="text-xs text-destructive">No se pudieron cargar las preferencias. <button type="button" className="underline" onClick={() => void savedView.retry()}>Reintentar</button></p>}
            <DialogFooter className="flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={savedView.isLoading || Boolean(savedView.loadError)} onClick={() => void savedView.save({ visibleColumnKeys: columnKeys })}>Mostrar todas</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
