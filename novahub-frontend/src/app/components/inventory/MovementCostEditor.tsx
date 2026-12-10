import { useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { api } from '../../services/api';
import { toast } from '@/app/services/toast';
import { useAuth } from '../../contexts/AuthContext';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';

/** Corrección del costo de un movimiento por quien puede crear asientos contables. */
export function MovementCostEditor({ movement, onSaved }: { movement: any; onSaved: () => void }) {
  const { canPerform } = useAuth();
  const enabled = useEnabledTenantFeatures().has('INVENTORY_KARDEX_COST_EDIT');
  const current = Number(movement.unitCost || 0);
  const [cost, setCost] = useState(current > 0 ? String(current) : '');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const reference = String(movement.reference || '');
  const adjustable = (movement.type === 'IN' && (reference.startsWith('PURCHASE_RECEIPT:') || reference === 'Stock inicial'))
    || (movement.type === 'OUT' && reference.startsWith('Factura '));
  if (!enabled || !adjustable || !canPerform('ACCOUNTING_JOURNAL', 'create')) return null;

  const save = async () => {
    const unitCost = Number(cost);
    if (!(unitCost > 0)) { toast.error('Escribe un costo mayor que cero'); return; }
    if (!reason.trim()) { toast.error('Escribe el motivo'); return; }
    setSaving(true);
    try {
      const result: any = await api.post(`/accounting/kardex/${movement.id}/cost`, { unitCost, reason: reason.trim() });
      toast.success(result?.journalNumber ? `Costo corregido. Asiento ${result.journalNumber}` : 'Costo corregido en el kárdex');
      onSaved();
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo corregir el costo');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs">
      <p className="text-[10px] font-black uppercase tracking-wider text-primary">Corregir costo</p>
      <label className="block font-semibold">Costo unitario sin IVA (C$)
        <Input type="number" min={0} step="any" value={cost} onChange={(event) => setCost(event.target.value)} className="mt-1 h-9" disabled={saving}  currencyPrecision/>
      </label>
      <label className="block font-semibold">Motivo
        <Input value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} className="mt-1 h-9" disabled={saving} placeholder="Ej.: factura del proveedor" />
      </label>
      <Button type="button" size="sm" className="w-full" onClick={() => void save()} disabled={saving}>{saving ? 'Guardando…' : 'Guardar costo'}</Button>
    </div>
  );
}
