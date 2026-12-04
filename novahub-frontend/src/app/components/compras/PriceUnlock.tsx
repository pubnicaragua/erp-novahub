import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { api, getApiErrorMessage } from '../../services/api';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';

/** Vuelve a pedir la contraseña antes de mostrar precios y costos. */
export function PriceUnlockForm({ onUnlock }: { onUnlock: () => void }) {
  const [password, setPassword] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) return;
    setChecking(true);
    setError('');
    try {
      await api.post('/auth/verify-password', { password });
      setPassword('');
      onUnlock();
    } catch (failure) {
      setError(getApiErrorMessage(failure, 'No se pudo comprobar la contraseña.'));
    } finally {
      setChecking(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4 shrink-0" /> Escriba su contraseña para ver precios y costos.</p>
      <div className="flex flex-wrap gap-2">
        <Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-label="Contraseña" className="min-w-0 flex-1" />
        <Button type="submit" disabled={checking || !password}>{checking ? 'Comprobando…' : 'Ver precios'}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

export function PriceUnlockDialog({ open, onUnlock, onClose }: { open: boolean; onUnlock: () => void; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Orden de compra protegida</DialogTitle><DialogDescription>Los montos de esta orden están ocultos.</DialogDescription></DialogHeader>
        <PriceUnlockForm onUnlock={onUnlock} />
      </DialogContent>
    </Dialog>
  );
}
