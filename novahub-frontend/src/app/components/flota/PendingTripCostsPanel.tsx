import { useState } from 'react';
import { ChevronDown, Truck } from 'lucide-react';
import { Button } from '../ui/button';
import { useAuth } from '../../contexts/AuthContext';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { flotaService } from '../../services/flota.service';
import { formatQuantityNumber } from '../../utils/currency';

/** Aviso en Facturas: qué facturas esperan el costo del viaje. Solo para quien puede ver ese costo. */
export function PendingTripCostsPanel({ onOpenInvoice }: { onOpenInvoice: (invoiceId: string) => void }) {
  const { canPerform } = useAuth();
  const enabled = useEnabledTenantFeatures().has('FLEET_TRIP_COSTS') && canPerform('FLEET_COSTS', 'view');
  return enabled ? <PendingList onOpenInvoice={onOpenInvoice} /> : null;
}

function PendingList({ onOpenInvoice }: { onOpenInvoice: (invoiceId: string) => void }) {
  const [open, setOpen] = useState(false);
  const query = useTenantQuery(['fleet', 'pending-trip-costs'], (signal) => flotaService.pendingTripCosts(signal), { retry: false });
  const data = query.data;
  if (!data?.total) return null;

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.05]" data-testid="pending-trip-costs">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
          <Truck className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
          {data.total === 1 ? '1 factura sin costo del viaje' : `${formatQuantityNumber(data.total)} facturas sin costo del viaje`}
          <span className="truncate text-xs font-normal text-muted-foreground">Últimos {data.days} días, de la más antigua a la más nueva</span>
        </span>
        <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul className="max-h-72 divide-y divide-border/50 overflow-y-auto border-t border-amber-500/20">
          {data.rows.map((row) => (
            <li key={row.invoiceId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs">
              <span className="min-w-0 break-words">
                <strong>{row.invoiceNumber}</strong> · {String(row.date).slice(0, 10).split('-').reverse().join('/')} · {row.customer || 'Sin cliente'}
                {row.remisionNumber ? ` · Remisión ${row.remisionNumber}` : ''}{row.driver ? ` · ${row.driver}` : ''}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => onOpenInvoice(row.invoiceId)}>Llenar costo</Button>
            </li>
          ))}
          {data.total > data.rows.length && <li className="px-4 py-2 text-xs text-muted-foreground">Se muestran {formatQuantityNumber(data.rows.length)} de {formatQuantityNumber(data.total)}.</li>}
        </ul>
      )}
    </section>
  );
}
