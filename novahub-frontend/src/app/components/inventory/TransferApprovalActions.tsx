import { useState } from 'react';
import { Ban, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '@/app/services/toast';
import { api } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';

const OPEN_STATUSES = ['PENDING', 'IN_TRANSIT'];

export function transferStatusTone(status: unknown) {
  switch (String(status || '').toUpperCase()) {
    case 'PENDING': return 'bg-amber-500/10 text-amber-700 dark:text-amber-400';
    case 'IN_TRANSIT': return 'bg-info/10 text-info';
    case 'CANCELLED':
    case 'CANCELED': return 'bg-destructive/10 text-destructive';
    default: return 'bg-success/10 text-success';
  }
}

/** Aprobar o rechazar una transferencia pendiente. Solo quien tiene «Aprobar» en Transferencias. */
export function TransferApprovalActions({ transfer, onResolved }: { transfer: any; onResolved: (status: string) => void }) {
  const { canPerform } = useAuth();
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const status = String(transfer?.status || '').toUpperCase();
  if (!OPEN_STATUSES.includes(status)) return null;
  const canApprove = canPerform('INVENTORY_TRANSFERS', 'approve');

  if (!canApprove) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs" role="status">
        <Clock className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
        Pendiente de aprobación. La aprueba quien tenga el permiso «Aprobar» de Transferencias en su rol.
      </p>
    );
  }

  const resolve = async (next: 'COMPLETED' | 'CANCELLED') => {
    if (next === 'CANCELLED' && !reason.trim()) { toast.error('Escribe el motivo del rechazo.'); return; }
    setSaving(true);
    try {
      await api.patch(`/inventory/transfers/${transfer.id}/status`, next === 'CANCELLED' ? { status: next, reason: reason.trim() } : { status: next });
      toast.success(next === 'COMPLETED' ? `Transferencia ${transfer.number} aprobada: la existencia ya se movió.` : `Transferencia ${transfer.number} rechazada.`);
      setDialog(null);
      setReason('');
      onResolved(next);
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo actualizar la transferencia.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3" data-no-action-lock>
      <p className="flex items-center gap-2 text-xs font-semibold"><Clock className="size-4 text-amber-600" aria-hidden="true" />Pendiente de tu aprobación</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => setDialog('approve')}><CheckCircle2 className="mr-1 size-4" aria-hidden="true" />Aprobar</Button>
        <Button type="button" size="sm" variant="outline" className="text-amber-700" onClick={() => setDialog('reject')}><Ban className="mr-1 size-4" aria-hidden="true" />Rechazar</Button>
      </div>
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !saving) setDialog(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md" data-no-action-lock>
          <DialogHeader>
            <DialogTitle>{dialog === 'reject' ? 'Rechazar' : 'Aprobar'} {transfer.number}</DialogTitle>
            <DialogDescription>
              {dialog === 'reject'
                ? 'La transferencia queda cancelada con tu motivo. No se mueve existencia y el registro se conserva.'
                : `Se descontará de ${transfer.from?.name || 'la bodega de origen'} y se sumará a ${transfer.to?.name || 'la bodega de destino'}. No se puede devolver a pendiente.`}
            </DialogDescription>
          </DialogHeader>
          {dialog === 'reject' && <Textarea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motivo del rechazo" aria-label="Motivo del rechazo" />}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setDialog(null)}>Volver</Button>
            <Button type="button" disabled={saving || (dialog === 'reject' && !reason.trim())} onClick={() => void resolve(dialog === 'reject' ? 'CANCELLED' : 'COMPLETED')}>
              {saving && <Loader2 className="mr-1 size-4 animate-spin" aria-hidden="true" />}{dialog === 'reject' ? 'Rechazar transferencia' : 'Aprobar transferencia'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
