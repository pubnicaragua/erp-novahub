import { Table } from "@/app/components/ui/table";
import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { priceListCustomersService, type PriceList, type PriceListItem, type PriceListMatrixProduct } from '../../services/price-lists.service';
import { formatCurrencyAmount, formatQuantityNumber } from '../../utils/currency';
import { getCustomerDisplayName, getCustomerDisplaySubtitle } from '../../utils/customer-display';

const ALL = 'all';
const NONE = 'none';
const PAGE_SIZE = 50;
const MAX_COLUMNS = 8;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: PriceList[];
  initialListId?: string;
  products: PriceListMatrixProduct[];
  items: PriceListItem[];
}

/** Precios de cada cliente en una sola tabla (cliente × producto), según la lista que tiene asignada. */
export function PriceListCustomersDialog({ open, onOpenChange, lists, initialListId, products, items }: Props) {
  const [search, setSearch] = useState('');
  const [listId, setListId] = useState(initialListId || ALL);
  const [page, setPage] = useState(1);
  const [productSearch, setProductSearch] = useState('');
  const debounced = useDebouncedValue(search, 300);


  const query = useTenantQuery(
    ['sales', 'price-lists', 'customers', debounced, listId, page],
    (signal) => priceListCustomersService.search({ search: debounced, priceListId: listId === ALL ? '' : listId, page, pageSize: PAGE_SIZE }, signal),
    { enabled: open, placeholderData: keepPreviousData },
  );
  const result = query.data;
  const totalPages = Math.max(1, Math.ceil((result?.total || 0) / PAGE_SIZE));
  const countOf = (id: string | null) => result?.counts.find((row) => row.priceListId === id)?.count ?? 0;

  // Columnas: productos que tienen precio en alguna lista. El precio del producto manda sobre el de una variante.
  const priced = new Map<string, PriceListItem>();
  items.forEach((item) => {
    const key = `${item.priceListId}:${item.productId}`;
    if (!item.variantId || !priced.has(key)) priced.set(key, item);
  });
  const withPrice = new Set(items.map((item) => item.productId));
  const term = productSearch.trim().toLowerCase();
  const matching = products.filter((product) => withPrice.has(product.id)
    && (!term || `${product.name} ${product.code}`.toLowerCase().includes(term)));
  const columns = matching.slice(0, MAX_COLUMNS);
  const priceOf = (priceListId: string | undefined, productId: string) => {
    const item = priceListId ? priced.get(`${priceListId}:${productId}`) : undefined;
    return item ? formatCurrencyAmount(item.price, item.currency || 'NIO') : '—';
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-6xl sm:max-w-6xl overflow-hidden p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle>Precios por cliente</DialogTitle>
        <DialogDescription>Cada fila es un cliente y cada columna un producto, con el precio de su lista asignada.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-11 pl-9" placeholder="Buscar cliente por nombre o código" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </div>
        <Input className="h-11 sm:w-56" placeholder="Filtrar productos" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} />
        <Select value={listId} onValueChange={(value) => { setListId(value); setPage(1); }}>
          <SelectTrigger className="h-11 sm:w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las listas</SelectItem>
            {lists.map((list) => <SelectItem key={list.id} value={list.id}>{list.name} ({countOf(list.id)})</SelectItem>)}
            <SelectItem value={NONE}>Sin lista asignada ({countOf(null)})</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="max-h-[55vh] min-h-32 overflow-auto rounded-xl border">
        {query.isLoading ? <p className="p-6 text-center text-sm text-muted-foreground">Cargando clientes…</p>
          : query.isError ? <p className="p-6 text-center text-sm text-destructive">No se pudieron cargar los clientes. Intenta de nuevo.</p>
          : !result?.data.length ? <p className="p-6 text-center text-sm text-muted-foreground">No hay clientes con ese filtro.</p>
          : <Table bare responsiveCards={false} copyableCells={false} className="w-full min-w-max border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th className="sticky left-0 bg-muted px-3 py-2 text-left font-bold">Cliente</th>
                {columns.map((product) => <th key={product.id} className="border-l px-3 py-2 text-right font-bold">{product.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {result.data.map((customer) => <tr key={customer.id} className="border-t">
                <td className="sticky left-0 max-w-[18rem] bg-background px-3 py-1.5">
                  <p className="truncate font-medium">{getCustomerDisplayName(customer)}</p>
                  {getCustomerDisplaySubtitle(customer) && <p className="truncate text-xs text-muted-foreground">{getCustomerDisplaySubtitle(customer)}</p>}
                  <p className="truncate text-xs text-muted-foreground">{customer.priceList ? customer.priceList.name : 'Sin lista asignada'}</p>
                </td>
                {columns.map((product) => <td key={product.id} className="whitespace-nowrap border-l px-3 py-1.5 text-right tabular-nums">{priceOf(customer.priceList?.id, product.id)}</td>)}
              </tr>)}
            </tbody>
          </Table>}
      </div>
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{formatQuantityNumber(result?.total ?? 0)} clientes{matching.length > columns.length ? ` · ${formatQuantityNumber(columns.length)} de ${formatQuantityNumber(matching.length)} productos (use el filtro)` : ''}</span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Página anterior" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft className="size-4" /></Button>
          <span>Página {page} de {totalPages}</span>
          <Button type="button" variant="outline" size="icon" aria-label="Página siguiente" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}><ChevronRight className="size-4" /></Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}
