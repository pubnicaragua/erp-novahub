import { useEffect, useState } from 'react';
import { Eye, EyeOff, Package, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { Checkbox } from '../../ui/checkbox';
import { Badge } from '../../ui/badge';
import { Skeleton } from '../../ui/skeleton';
import { ErrorState, NativeSelect } from '../../organizacion/OrgBits';
import { errorMessage } from '../../organizacion/organizacion.utils';
import { toast } from '@/app/services/toast';
import { useTenantQuery } from '../../../hooks/useTenantQuery';
import { digitalCatalogService, type CatalogProductRow } from '../../../services/digital-catalog.service';
import { formatPrice } from '../../public/catalog/storeUtils';

export function CatalogProductsTab({ currency, canEdit, onChanged }: { currency: string; canEdit: boolean; onChanged: () => void }) {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => { setTerm(search.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);
  const query = useTenantQuery(['digital-catalog', 'products', term, status, page], (signal) => digitalCatalogService.products({ search: term || undefined, status, page }, signal));
  const rows = query.data?.rows || [];
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(message);
      setSelected(new Set());
      await query.refetch();
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const publish = (ids: string[], published: boolean) => run(() => digitalCatalogService.publish(ids, published), published ? 'Publicado en tu catálogo.' : 'Quitado del catálogo. El producto sigue en tu inventario.');
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre o código" aria-label="Buscar productos" className="h-10 min-w-[220px] flex-1" />
        <NativeSelect value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filtrar" className="h-10 w-full sm:w-44">
          <option value="all">Todos</option><option value="published">Publicados</option><option value="unpublished">Sin publicar</option>
        </NativeSelect>
      </div>
      {canEdit && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 p-2">
          <label className="flex items-center gap-2 px-1 text-sm font-semibold">
            <Checkbox checked={allSelected} onCheckedChange={(checked) => setSelected(checked ? new Set(rows.map((row) => row.id)) : new Set())} />
            Elegir esta página
          </label>
          <span className="text-xs text-muted-foreground">{selected.size} elegidos</span>
          <div className="ml-auto flex gap-2">
            <Button type="button" size="sm" disabled={!selected.size || busy} onClick={() => void publish([...selected], true)}><Eye className="size-4" />Publicar</Button>
            <Button type="button" size="sm" variant="outline" disabled={!selected.size || busy} onClick={() => void publish([...selected], false)}><EyeOff className="size-4" />Quitar</Button>
          </div>
        </div>
      )}
      {query.isLoading && <Skeleton className="h-48 w-full" />}
      {query.error && <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />}
      {query.data && !rows.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No hay productos con ese filtro.</p>}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-border/60 p-2">
            <div className="flex flex-wrap items-center gap-3">
              {canEdit && <Checkbox aria-label={`Elegir ${row.name}`} checked={selected.has(row.id)} onCheckedChange={(checked) => setSelected((current) => { const next = new Set(current); if (checked) next.add(row.id); else next.delete(row.id); return next; })} />}
              <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                {row.image ? <img src={row.image} alt="" className="size-full object-cover" /> : <Package className="size-5 text-muted-foreground" aria-label="Sin foto" />}
              </div>
              <div className="min-w-[180px] flex-1">
                <p className="break-words text-sm font-bold">{row.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[row.code, row.category, row.variants ? `${row.variants} opciones` : null, row.available === null ? 'Sin control de existencia' : `${row.available.toLocaleString('es-NI')} disponibles`].filter(Boolean).join(' · ')}
                </p>
                {row.price <= 0 && <p className="text-xs font-semibold text-destructive">Sin precio: no se mostrará en la tienda.</p>}
                {!row.image && row.published && <p className="text-xs text-amber-600">Sin foto: agrégala en el producto para que se vea mejor.</p>}
              </div>
              <span className="text-sm font-black tabular-nums">{formatPrice(row.price, currency)}</span>
              {row.published ? <Badge>Publicado</Badge> : <Badge variant="outline">Sin publicar</Badge>}
              {canEdit && (row.published ? (
                <>
                  <Button type="button" size="icon" variant="ghost" disabled={busy} aria-pressed={row.featured} aria-label={row.featured ? 'Quitar de destacados' : 'Destacar'} title="Destacar en la portada" onClick={() => void run(() => digitalCatalogService.updateListing(row.id, { featured: !row.featured }), row.featured ? 'Ya no está destacado.' : 'Destacado en la portada.')}>
                    <Star className={`size-4 ${row.featured ? 'fill-amber-400 text-amber-500' : ''}`} />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" aria-label="Editar cómo se ve" onClick={() => setEditing(editing === row.id ? null : row.id)}><Pencil className="size-4" /></Button>
                </>
              ) : <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void publish([row.id], true)}>Publicar</Button>)}
            </div>
            {editing === row.id && <ListingEditor row={row} busy={busy} onSave={(body) => void run(() => digitalCatalogService.updateListing(row.id, body), 'Guardado.').then(() => setEditing(null))} />}
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span>Página {page} de {pages}</span>
          <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
        </div>
      )}
    </div>
  );
}

function ListingEditor({ row, busy, onSave }: { row: CatalogProductRow; busy: boolean; onSave: (body: { description: string; specs: Array<{ label: string; value: string }> }) => void }) {
  const [description, setDescription] = useState(row.description || '');
  const [specs, setSpecs] = useState(row.specs);
  const change = (index: number, key: 'label' | 'value', value: string) => setSpecs((current) => current.map((spec, i) => (i === index ? { ...spec, [key]: value } : spec)));
  return (
    <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
      <label className="block text-xs font-semibold">Descripción en la tienda
        <Textarea value={description} maxLength={2000} rows={3} onChange={(event) => setDescription(event.target.value)} placeholder={row.baseDescription || 'Si lo dejas vacío se usa la descripción del producto.'} className="mt-1" />
      </label>
      <div className="space-y-2">
        <p className="text-xs font-semibold">Características técnicas</p>
        {specs.map((spec, index) => (
          <div key={index} className="flex gap-2">
            <Input aria-label={`Característica ${index + 1}`} value={spec.label} maxLength={60} placeholder="Ej.: Material" onChange={(event) => change(index, 'label', event.target.value)} />
            <Input aria-label={`Valor ${index + 1}`} value={spec.value} maxLength={200} placeholder="Ej.: Acero inoxidable" onChange={(event) => change(index, 'value', event.target.value)} />
            <Button type="button" size="icon" variant="ghost" aria-label="Quitar característica" onClick={() => setSpecs((current) => current.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" disabled={specs.length >= 20} onClick={() => setSpecs((current) => [...current, { label: '', value: '' }])}><Plus className="size-4" />Agregar característica</Button>
      </div>
      <Button type="button" size="sm" disabled={busy} onClick={() => onSave({ description, specs })}>Guardar</Button>
    </div>
  );
}
