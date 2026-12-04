import { useState, type ReactNode } from 'react';
import { Card, CardContent } from '../ui/card';
import { AguinaldoPanel } from './AguinaldoPanel';
import { LiquidacionPanel } from './LiquidacionPanel';
import { PayrollProjectionPanel } from './PayrollProjectionPanel';

type PayrollScope = 'nominas' | 'proyeccion' | 'aguinaldo' | 'liquidacion';

const SCOPE_OPTIONS: Array<{ value: PayrollScope; label: string }> = [
  { value: 'nominas', label: 'Nóminas' },
  { value: 'proyeccion', label: 'Proyección de gastos' },
  { value: 'aguinaldo', label: 'Aguinaldo' },
  { value: 'liquidacion', label: 'Liquidación final (baja de empleado)' },
];

/**
 * Nóminas con un filtro «Mostrar»: nóminas normales (por defecto), aguinaldo o liquidación final.
 * Aguinaldo y liquidación ya no son pestañas aparte; son una vista más del mismo filtro.
 */
export function PrestacionesSection({ employees, renderNominas }: { employees: Array<{ id: string; firstName?: string; lastName?: string; employeeNumber?: string }>; renderNominas: (scopeControl: ReactNode) => ReactNode }) {
  const [scope, setScope] = useState<PayrollScope>('nominas');
  const scopeControl = (
    <div className="flex min-w-0 items-center gap-2">
      <label htmlFor="hr-payroll-scope" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Mostrar</label>
      <select
        id="hr-payroll-scope"
        value={scope}
        onChange={(event) => setScope(event.target.value as PayrollScope)}
        className="h-8 max-w-full rounded-md border border-input bg-background px-3 text-xs font-medium"
      >
        {SCOPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );
  return (
    <div data-testid="hr-prestaciones" className="min-w-0 space-y-3">
      {scope === 'nominas' ? renderNominas(scopeControl) : <>
        {scopeControl}
        {scope === 'proyeccion' && <Card className="rounded-2xl border-border/60 bg-card/80 shadow-sm"><CardContent className="p-3 sm:p-4"><PayrollProjectionPanel /></CardContent></Card>}
        {scope === 'aguinaldo' && <Card className="rounded-2xl border-border/60 bg-card/80 shadow-sm"><CardContent className="p-3 sm:p-4"><AguinaldoPanel embedded /></CardContent></Card>}
        {scope === 'liquidacion' && <Card className="rounded-2xl border-border/60 bg-card/80 shadow-sm"><CardContent className="p-3 sm:p-4"><LiquidacionPanel employees={employees} /></CardContent></Card>}
      </>}
    </div>
  );
}
