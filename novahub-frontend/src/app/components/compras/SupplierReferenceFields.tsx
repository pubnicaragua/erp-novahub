import { useRef, useState } from 'react';
import { Input } from '../ui/input';
import { NativeSelect } from '../organizacion/OrgBits';
import { toast } from '@/app/services/toast';
import { purchaseOrdersService } from '../../services/compras.service';

interface Props {
  /** null mientras la orden no se ha guardado. */
  orderId: string | null | undefined;
  invoiceNumber: string;
  origin: string;
  disabled?: boolean;
  onChange: (change: { supplierInvoiceNumber?: string; origin?: string }) => void;
  onSaved?: () => void;
}

/**
 * Factura que entrega el proveedor y punto de origen del combustible (Managua Rack o Corinto Rack).
 * En una orden ya guardada se guardan al salir del campo, sin reabrir la orden; el origen elige el precio semanal.
 */
export function SupplierReferenceFields({ orderId, invoiceNumber, origin, disabled, onChange, onSaved }: Props) {
  const saved = useRef({ invoice: invoiceNumber, origin });
  const [saving, setSaving] = useState(false);
  const persisted = Boolean(orderId) && !String(orderId).startsWith('local-') && orderId !== 'NEW';

  const save = async (change: { supplierInvoiceNumber?: string; origin?: string }) => {
    if (!persisted || disabled) return;
    setSaving(true);
    try {
      await purchaseOrdersService.setSupplierReference(String(orderId), change);
      if (change.supplierInvoiceNumber !== undefined) saved.current.invoice = change.supplierInvoiceNumber;
      if (change.origin !== undefined) saved.current.origin = change.origin;
      toast.success('Datos del proveedor guardados.');
      onSaved?.();
    } catch (error: any) {
      toast.error(error?.message || 'No se pudieron guardar los datos del proveedor.');
    } finally { setSaving(false); }
  };

  return (
    <>
      <div>
        <p className="mb-1 text-[10px] text-foreground">Factura del proveedor Nº</p>
        <Input value={invoiceNumber} maxLength={60} disabled={disabled || saving || !persisted} placeholder={persisted ? 'Número de factura que da el proveedor' : 'Se captura al guardar la orden'}
          onChange={(event) => onChange({ supplierInvoiceNumber: event.target.value })}
          onBlur={() => { const next = invoiceNumber.trim(); if (next !== saved.current.invoice.trim()) void save({ supplierInvoiceNumber: next }); }}
          className="h-8 text-xs font-bold" data-testid="purchase-order-supplier-invoice" />
      </div>
      <div>
        <p className="mb-1 text-[10px] text-foreground">Origen del combustible</p>
        <NativeSelect value={origin} disabled={disabled || saving || !persisted} className="h-8 text-xs" data-testid="purchase-order-origin"
          onChange={(event) => { onChange({ origin: event.target.value }); void save({ origin: event.target.value }); }}>
          <option value="">Sin origen</option><option value="MANAGUA_RACK">Managua Rack</option><option value="CORINTO_RACK">Corinto Rack</option>
        </NativeSelect>
      </div>
    </>
  );
}
