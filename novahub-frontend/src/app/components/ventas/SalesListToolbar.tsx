import { useState, type ReactNode } from 'react';
import { MoreHorizontal, Search, Settings2, SlidersHorizontal } from 'lucide-react';
import { useUserViewPreferences } from '../../hooks/useUserViewPreferences';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

interface SalesListColumnOption {
  key: string;
  label: string;
}

interface SalesColumnVisibilitySubmenuProps {
  preferenceKey: string;
  columns: SalesListColumnOption[];
}

function SalesColumnVisibilitySubmenu({ preferenceKey, columns }: SalesColumnVisibilitySubmenuProps) {
  const savedView = useUserViewPreferences(preferenceKey);
  const columnKeys = columns.map(({ key }) => key);
  const configuredKeys = Array.from(new Set([
    ...(columnKeys.length ? [columnKeys[0]] : []),
    ...(savedView.preferences.visibleColumnKeys?.filter((key) => columnKeys.includes(key)) ?? columnKeys),
  ]));

  const setColumnVisibility = (key: string, visible: boolean) => {
    const next = new Set(configuredKeys);
    if (visible) next.add(key);
    else next.delete(key);
    void savedView.save({ visibleColumnKeys: [...next] });
  };

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Settings2 className="size-4" /> Configurar columnas
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-[min(70vh,32rem)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto">
        <DropdownMenuLabel>Columnas visibles</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {columns.map(({ key, label }, index) => (
          <DropdownMenuCheckboxItem
            key={key}
            checked={configuredKeys.includes(key)}
            disabled={index === 0 || (!configuredKeys.includes(key) && configuredKeys.length === 1) || savedView.isLoading || Boolean(savedView.loadError)}
            onCheckedChange={(visible) => setColumnVisibility(key, visible)}
          >
            {label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={savedView.isLoading || Boolean(savedView.loadError)}
          onSelect={(event) => event.preventDefault()}
          onClick={() => void savedView.save({ visibleColumnKeys: columnKeys })}
          className="justify-center font-semibold text-primary"
        >
          Mostrar todas las columnas
        </DropdownMenuItem>
        {savedView.loadError && (
          <DropdownMenuItem onSelect={() => void savedView.retry()}>
            No se pudieron cargar las columnas · Reintentar
          </DropdownMenuItem>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export interface SalesListToolbarProps {
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  filters: ReactNode;
  filterActive?: boolean;
  moreLabel: string;
  moreOptions?: ReactNode;
  columnOptions?: SalesListColumnOption[];
  preferenceKey?: string;
  createAction?: ReactNode;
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
  columnOptions,
  preferenceKey,
  createAction,
}: SalesListToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);

  return (
    <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen} className="min-w-0 space-y-3">
      <div className="erp-list-toolbar flex min-w-0 flex-wrap items-center gap-2 py-2" data-tour="sales-list-actions">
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
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-start gap-2 sm:flex-none sm:justify-end">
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
                  <SalesColumnVisibilitySubmenu preferenceKey={preferenceKey} columns={columnOptions} />
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {createAction}
        </div>
      </div>
      <CollapsibleContent className="min-w-0 rounded-xl border border-border/50 bg-card/40 p-3 sm:p-4">
        <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {filters}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
