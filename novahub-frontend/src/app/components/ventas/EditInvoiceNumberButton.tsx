import { useState } from 'react';
import { Hash } from 'lucide-react';
import { api, getApiErrorMessage } from '../../services/api';
import { toast } from '@/app/services/toast';
import { useAuth } from '../../contexts/AuthContext';
import { useEnabledTenantFeatures } from '../../hooks/useEnabledTenantFeatures';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/input';

/** Ajuste temporal de arranque: el administrador o quien tenga «Cambiar número», con la numeración habilitada para la empresa. */
export function EditInvoiceNumberButton({ invoiceId, number, onSaved }: { invoiceId: string; number: string; onSaved: (number: string) => unknown }) {
  const { user, canPerform } = useAuth();
  const enabled = useEnabledTenantFeatures().has('SALES_EDIT_NEXT_INVOICE');
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(number);
  const [saving, setSaving] = useState(false);
  if (!enabled || !(user?.isTenantAdmin || canPerform('SALES_INVOICES', 'editNumber'))) return null;

  return <>
    <Button type="button" variant="outline" className="rounded-xl" onClick={() => { setValue(number); setOpen(true); }}>
      <Hash className="mr-2 size-4" />Editar número
    </Button>
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!saving) setOpen(next); }}
      title={`Cambiar el número de ${number}`}
      description="Escriba el número completo. No puede ser uno que ya tenga otra factura."
      confirmLabel="Guardar número"
      loading={saving}
      children={<Input value={value} maxLength={30} onChange={(event) => setValue(event.target.value)} aria-label="Nuevo número de factura" disabled={saving} />}
      onConfirm={async () => {
        if (!value.trim()) return false;
        setSaving(true);
        try {
          const result: any = await api.put(`/sales/invoices/${invoiceId}/number`, { number: value.trim() });
          toast.success(`La factura ahora es ${result.number}`);
          setOpen(false);
          await onSaved(result.number);
        } catch (error) {
          toast.error(getApiErrorMessage(error, 'No se pudo cambiar el número.'));
          return false;
        } finally {
          setSaving(false);
        }
      }}
    />
  </>;
}
