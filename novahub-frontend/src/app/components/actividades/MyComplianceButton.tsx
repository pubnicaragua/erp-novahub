import { Target } from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import { useTenantQuery } from '../../hooks/useTenantQuery';
import { performanceService, type ComplianceReport } from '../../services/performance.service';
import { REPORTS_MODE_KEY, pctLabel, pctTone, presetRange } from './complianceView';

const TONE = { good: 'text-emerald-700 dark:text-emerald-300', warn: 'text-amber-700 dark:text-amber-300', bad: 'text-rose-700 dark:text-rose-300', none: 'text-muted-foreground' };

/** Mi cumplimiento de este mes, a la vista en Tareas; al tocarlo se abre el detalle en Reportes. */
export function MyComplianceButton({ userId }: { userId: string | null }) {
  const range = presetRange('THIS_MONTH');
  const query = useTenantQuery<ComplianceReport>(
    ['performance', 'compliance', range.from, range.to, userId ?? ''],
    (signal) => performanceService.getCompliance({ from: range.from, to: range.to, userIds: userId ?? undefined }, signal),
    { enabled: Boolean(userId), staleTime: 5 * 60_000, retry: false },
  );
  const mine = query.data?.people.find((person) => person.userId === userId) ?? null;
  // Si no se puede calcular (por ejemplo, antes de publicar el servidor), el botón no estorba.
  if (!userId || query.isError) return null;

  const open = () => {
    try { window.sessionStorage.setItem(REPORTS_MODE_KEY, 'COMPLIANCE_MINE'); } catch { /* sin almacenamiento se abre Reportes normal */ }
    window.dispatchEvent(new CustomEvent('navigate-submodule', { detail: { subModule: 'reportes' } }));
  };

  return (
    <Button
      type="button"
      variant="outline"
      data-toolbar-role="filters"
      data-testid="activities-my-compliance"
      onClick={open}
      title={mine?.measured ? `Este mes: ${mine.measured} ${mine.measured === 1 ? 'tarea cuenta' : 'tareas cuentan'}` : 'Este mes todavía no hay tareas que cuenten'}
      className="h-10 shrink-0 gap-2 rounded-xl px-3 text-xs font-bold"
    >
      <Target className="size-3.5 text-primary" /> Mi cumplimiento
      <span className={cn('font-black tabular-nums', TONE[pctTone(mine?.compliancePct ?? null)])}>{query.isLoading ? '…' : pctLabel(mine?.compliancePct ?? null)}</span>
    </Button>
  );
}
