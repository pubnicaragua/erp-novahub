import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Search, UsersRound } from 'lucide-react';
import type { ForceSalesPortfolio, PortfolioCustomer } from '../../services/force-sales-portfolios.service';
import { customerMatchesSearch, getCustomerDisplayName, getCustomerDisplaySubtitle } from '../../utils/customer-display';
import { normalizeSearchText } from '../../utils/searchText';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

type UnlocatedCustomerEntry = {
  portfolio: ForceSalesPortfolio;
  row: PortfolioCustomer;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portfolios: ForceSalesPortfolio[];
  canLocate: boolean;
  onLocate: (portfolio: ForceSalesPortfolio, row: PortfolioCustomer) => void;
};

export function ForceSalesUnlocatedCustomersDialog({ open, onOpenChange, portfolios, canLocate, onLocate }: Props) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const unlocatedCustomers = useMemo(() => {
    const seenCustomerIds = new Set<string>();
    const entries: UnlocatedCustomerEntry[] = [];

    for (const portfolio of portfolios) {
      for (const row of portfolio.customers) {
        if (row.assignmentStatus !== 'ACTIVE' || (row.hasMapLocation && row.mapPointId)) continue;
        const customerId = String(row.customer.id || '').trim();
        if (!customerId || seenCustomerIds.has(customerId)) continue;
        seenCustomerIds.add(customerId);
        entries.push({ portfolio, row });
      }
    }

    return entries;
  }, [portfolios]);

  const filteredCustomers = useMemo(() => {
    const query = normalizeSearchText(search);
    if (!query) return unlocatedCustomers;

    return unlocatedCustomers.filter(({ portfolio, row }) => (
      customerMatchesSearch(row.customer, query)
      || normalizeSearchText([
        row.customer.code,
        row.customer.address,
        row.customer.city,
        row.customer.department,
        row.customer.phone,
        portfolio.name,
        portfolio.assignedTo?.name,
      ].filter(Boolean).join(' ')).includes(query)
    ));
  }, [search, unlocatedCustomers]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleCustomers = filteredCustomers.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const firstCustomer = filteredCustomers.length ? (currentPage - 1) * pageSize + 1 : 0;
  const lastCustomer = Math.min(currentPage * pageSize, filteredCustomers.length);

  const changePage = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages) return;
    setPage(nextPage);
  };

  const changePageSize = (value: string) => {
    const nextSize = Number(value);
    if (![10, 20, 50].includes(nextSize)) return;
    setPageSize(nextSize);
    setPage(1);
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (nextOpen) { setSearch(''); setPage(1); } onOpenChange(nextOpen); }}>
      <DialogContent className="h-[min(90dvh,54rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-3xl gap-0 overflow-hidden rounded-2xl p-0 sm:w-[calc(100vw-2rem)]">
        <div className="sticky top-0 z-10 shrink-0 border-b border-border/70 bg-background/95 px-3 py-3 backdrop-blur sm:px-6 sm:py-5">
          <DialogHeader>
            <DialogTitle className="flex min-w-0 items-center gap-2 pr-8 text-left nh-module-title"><MapPin className="size-5 shrink-0 text-amber-600 dark:text-amber-300" /><span className="min-w-0 break-words">Clientes sin ubicar</span></DialogTitle>
            <DialogDescription className="text-left">Busca un cliente de las carteras activas y asígnale su punto en el mapa.</DialogDescription>
          </DialogHeader>
          <label className="relative mt-4 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input autoFocus type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="h-10 pl-9" placeholder="Buscar cliente, código, dirección o gestor…" aria-label="Buscar clientes sin ubicar" />
          </label>
          <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">{filteredCustomers.length} de {unlocatedCustomers.length} clientes sin ubicar</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-6 sm:py-5">
          {visibleCustomers.length > 0 ? (
            <ul className="space-y-2.5" aria-label="Clientes sin ubicar">
              {visibleCustomers.map(({ portfolio, row }) => {
                const customer = row.customer;
                const address = [customer.address, customer.city, customer.department].filter(Boolean).join(', ');
                return (
                  <li key={customer.id}>
                    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300"><UsersRound className="size-4" aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-bold text-foreground">{getCustomerDisplayName(customer)}</p>
                          {getCustomerDisplaySubtitle(customer) && <p className="mt-0.5 break-words text-xs text-muted-foreground">{getCustomerDisplaySubtitle(customer)}</p>}
                          <p className="mt-1 break-words text-xs text-muted-foreground">{customer.code || 'Sin código'}{address ? ` · ${address}` : ' · Sin dirección registrada'}{customer.phone ? ` · ${customer.phone}` : ''}</p>
                          <Badge variant="outline" className="mt-2 max-w-full whitespace-normal">{portfolio.name}{portfolio.assignedTo?.name ? ` · ${portfolio.assignedTo.name}` : ''}</Badge>
                        </div>
                      </div>
                      {canLocate && <Button type="button" size="sm" variant="outline" className="w-full shrink-0 sm:w-auto" onClick={() => onLocate(portfolio, row)}><MapPin className="mr-1.5 size-4" />Ubicar</Button>}
                    </article>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-border px-4 py-10 text-center">
              <UsersRound className="size-8 text-muted-foreground" aria-hidden="true" />
              <p className="mt-3 font-semibold text-foreground">{unlocatedCustomers.length ? 'No hay clientes que coincidan con la búsqueda.' : 'Todos los clientes activos tienen ubicación.'}</p>
              <p className="mt-1 text-sm text-muted-foreground">{unlocatedCustomers.length ? 'Prueba con otro nombre, código, dirección o gestor.' : 'Cuando una cartera tenga clientes pendientes, aparecerán aquí.'}</p>
            </div>
          )}
          {!canLocate && unlocatedCustomers.length > 0 && <p className="mt-3 rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">Tu rol puede consultar estos clientes, pero no tiene permiso para guardar ubicaciones.</p>}
        </div>

        <div className="sticky bottom-0 z-10 shrink-0 border-t border-border/70 bg-background/95 px-3 py-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground" aria-live="polite">Clientes {firstCustomer}–{lastCustomer} de {filteredCustomers.length}</p>
            <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-end">
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">Por página<select aria-label="Clientes por página" className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={pageSize} onChange={(event) => changePageSize(event.target.value)}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select></label>
              <div className="flex min-w-0 items-center gap-1.5">
                <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" onClick={() => changePage(currentPage - 1)} disabled={currentPage <= 1 || !filteredCustomers.length} aria-label="Página anterior"><ChevronLeft className="size-4" /></Button>
                <span className="min-w-[5rem] text-center text-xs font-semibold tabular-nums" aria-live="polite">{filteredCustomers.length ? `${currentPage} / ${totalPages}` : '0 páginas'}</span>
                <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" onClick={() => changePage(currentPage + 1)} disabled={currentPage >= totalPages || !filteredCustomers.length} aria-label="Página siguiente"><ChevronRight className="size-4" /></Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
