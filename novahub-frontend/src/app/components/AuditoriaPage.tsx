import { Table } from "@/app/components/ui/table";
import { formatQuantityNumber } from '../utils/currency';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronRight, Eye, History, RefreshCw, Search, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTenantQuery } from '../hooks/useTenantQuery';
import { auditService, type AuditFilterOptions, type AuditLog, type AuditLogQuery } from '../services/audit.service';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Combobox } from './ui/Combobox';
import { toast } from '@/app/services/toast';
import { cn } from './ui/utils';
import { ExportMenu } from './ui/ExportMenu';
import { generateFastGlobalReportPDF, getPdfDesignSettings } from '../utils/pdfGenerator';
import { createReportWorkbook } from '../utils/reportWorkbook';
import type { PdfDownloadFormat } from '../utils/pdfDownloadFormats';
import { addCivilDays, formatInstant, todayIso } from '../utils/dateFormat';
import { FAILURE_RESULTS, auditActorName, auditChanges, auditDocumentLabel, auditFailureReason, auditMaskSecrets, auditNote, auditNoun, auditOutcome, auditSentence, auditWhat, type AuditHumanInput } from '../utils/auditHumanize';
import { auditOperationMethodLabel, getAuditOperationMethod } from './ui/audit-operation-method';

const EMPTY_FILTERS: AuditLogQuery = { page: 1, pageSize: 25 };
const MODULE_LABELS: Record<string, string> = {
  AUTH: 'Seguridad', SALES: 'Ventas', PURCHASES: 'Compras', INVENTORY: 'Inventario de Mercancías',
  CONFIGURATION: 'Configuración', HR: 'Recursos Humanos', ACTIVITIES: 'Actividades', PROJECTS: 'Proyectos',
  RESTAURANT: 'Restaurante POS', SUPPORT_TECH: 'Soporte técnico', TRACKING: 'Tracking de Importaciones',
  ACCOUNTING: 'Contabilidad', FINANCIALS: 'Finanzas', FINANCIAL: 'Finanzas', FORCE_SALES: 'Fuerza Comercial',
  REPORTS: 'Reportes', DOCUMENTS: 'Nova Cloud', NOTIFICATIONS: 'Notificaciones', NOVACHAT: 'Nova Suite',
  LEGAL: 'Asesoría legal', FINANCING: 'Financiamiento PYME', HR_TRAINING: 'Centro de capacitación',
  TICKETS: 'Gestión de tickets', SUPPORT: 'Soporte técnico', TOOLS: 'Soporte técnico',
  ENTERPRISE_GROUPS: 'Grupos y cotizaciones', FINANCIAL_ACCOUNTS: 'Finanzas', FINANCIAL_INCOMES: 'Finanzas',
  FINANCIAL_EXPENSES: 'Finanzas', REPORTS_FINANCIAL: 'Reportes',
  // Eventos emitidos por rutas antiguas o por el interceptor HTTP.
  STORAGE: 'Nova Cloud', TENANTS: 'Mi Sucursal', ROLES: 'Mi Sucursal', AUDIT: 'Configuración',
  ENTERPRISE_GROUP: 'Grupos y cotizaciones', LOGISTICS: 'Tracking de Importaciones', FIXED_ASSETS: 'Contabilidad',
  CAJA: 'Ventas', POS: 'Ventas', USERS: 'Mi Sucursal', SUBSCRIPTIONS: 'Mi Sucursal',
  BRANDING: 'Configuración', PDF_DOCUMENT_DESIGNS: 'Configuración', PDF_PREVIEWS: 'Configuración',
  COUNTRY_CONFIG: 'Configuración', MODULE_PRICING: 'Grupos y cotizaciones',
  MASTER_CONSOLE: 'Master Console', PLATFORM: 'Master Console', QA_CONSOLE: 'Validador ERP (QA)',
  SYSTEM: 'Sistema',
};

const CONTEXTUAL_MODULE_LABELS: Record<string, { branch: string; platform: string }> = {
  TENANTS: { branch: 'Mi Sucursal', platform: 'Grupos y cotizaciones' },
  ROLES: { branch: 'Mi Sucursal', platform: 'Grupos y cotizaciones' },
  USERS: { branch: 'Mi Sucursal', platform: 'Grupos y cotizaciones' },
  SUBSCRIPTIONS: { branch: 'Mi Sucursal', platform: 'Grupos y cotizaciones' },
  AUDIT: { branch: 'Configuración', platform: 'Logs y auditoría' },
};

const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Creación', UPDATE: 'Edición', DELETE: 'Eliminación', ARCHIVE: 'Archivado', PAYMENT: 'Pago', STATUS_CHANGE: 'Cambio de estado',
  INVENTORY_AUDIT: 'Auditoría de inventario', LOGIN: 'Inicio de sesión', LOGOUT: 'Cierre de sesión',
  LOGIN_FAILED: 'Inicio de sesión fallido', ACCESS_DENIED: 'Acceso denegado', EXPORT: 'Exportación', IMPORT: 'Importación',
  APPROVE: 'Aprobación', REJECT: 'Rechazo', SESSION_TAKEOVER: 'Cambio de sesión', IMPERSONATE_ENTER: 'Ingreso a sucursal',
  DUPLICATE_OVERRIDE: 'Confirmación de duplicado', AUDIT: 'Auditoría', SENT_TO_CORRECT: 'Enviado a corregir',
  CANCELLED: 'Anulación', REISSUED: 'Reemisión', REISSUE: 'Reemisión', TICKET_CREATED: 'Ticket creado',
  MANAGER_UPDATE_USER: 'Usuario actualizado', MANAGER_DEACTIVATE_USER: 'Usuario inhabilitado',
  STATUS_CHANGED: 'Estado actualizado', PRIORITY_CHANGED: 'Prioridad actualizada', ASSIGNED_CHANGED: 'Asignación actualizada',
  CUSTOMER_CHANGED: 'Cliente actualizado', CATEGORY_CHANGED: 'Categoría actualizada', RELATION_UPDATED: 'Relación actualizada',
  SUBJECT_UPDATED: 'Asunto actualizado', DESCRIPTION_UPDATED: 'Descripción actualizada', SLA_UPDATED: 'SLA actualizado',
  TICKET_REOPENED: 'Ticket reabierto', COMMENT_ADDED: 'Comentario agregado', ATTACHMENT_ADDED: 'Archivo adjunto agregado',
  ATTACHMENT_REMOVED: 'Archivo adjunto retirado', SLA_BREACHED: 'SLA incumplido', SLA_REMINDER_SENT: 'Recordatorio de SLA enviado',
  CREATED: 'Creación', UPDATED: 'Edición', DELETED: 'Eliminación', ARCHIVED: 'Archivado', DEACTIVATED: 'Desactivación',
  APPROVED: 'Aprobación', REJECTED: 'Rechazo', VOIDED: 'Anulación', CANCEL: 'Anulación', IMPORTED: 'Importación',
  POSTED: 'Contabilización', REVERSED: 'Reverso', CONFIRM: 'Confirmación', COMPLETED: 'Completado', REOPENED: 'Reapertura',
  REOPEN: 'Reapertura', CLOSE: 'Cierre', CLOSE_EXCEPTION: 'Cierre con excepción', MOVE: 'Movimiento', STATUS: 'Cambio de estado',
  SUBMITTED: 'Envío', VIEW: 'Consulta', SYNC: 'Sincronización', RECALCULATED: 'Recálculo', RESET: 'Restablecimiento',
};

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrador', EMPLOYEE: 'Empleado', MANAGER: 'Supervisor', PARTNER: 'Administrador de plataforma', SUPERADMIN: 'Superadministrador',
  OWNER: 'Propietario', ACCOUNTANT: 'Contador', USER: 'Usuario', SYSTEM: 'Sistema',
};

function labelFrom(value: string | null | undefined, labels: Record<string, string>, fallback: string) {
  const raw = String(value || '').trim();
  if (!raw) return '—';
  return labels[raw.toUpperCase()] || fallback;
}

export function auditModuleLabel(value?: string | null, platformScope = false) {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '—';
  return CONTEXTUAL_MODULE_LABELS[key]?.[platformScope ? 'platform' : 'branch'] || MODULE_LABELS[key] || 'Sistema';
}
export function auditActionLabel(value?: string | null) { return labelFrom(value, ACTION_LABELS, 'Actividad registrada'); }
export function auditRoleLabel(value?: string | null) { return labelFrom(value, ROLE_LABELS, 'Usuario'); }

function formatDate(value?: string | null, timeZone?: string) {
  return value ? formatInstant(value, timeZone || 'UTC') : '—';
}

function scopeDisplay(value: string | null | undefined, fallback: string) {
  return value?.trim() || fallback;
}

export type AuditDescriptionInput = AuditHumanInput;

export function auditDescriptionLabel(log: AuditDescriptionInput) {
  return auditNote(log) || auditSentence(log, auditModuleLabel(log.module));
}

function recordTitle(log: AuditLog) {
  const noun = auditNoun(log)[0];
  const title = noun.charAt(0).toUpperCase() + noun.slice(1);
  const label = auditDocumentLabel(log);
  return label ? `${title} · ${label}` : title;
}

function ResultBadge({ value }: { value?: string | null }) {
  const outcome = auditOutcome(value);
  return (
    <Badge variant="outline" className={cn('shrink-0 font-bold', outcome === 'success' ? 'border-emerald-500/40 text-emerald-600' : outcome === 'failure' ? 'border-destructive/40 text-destructive' : 'border-amber-500/40 text-amber-600')}>
      {outcome === 'success' ? 'Correcto' : outcome === 'failure' ? 'Fallido' : 'Revisar'}
    </Badge>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function SelectField({ label, value, onChange, options, placeholder = 'Todos', disabled = false }: { label: string; value?: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string; disabled?: boolean }) {
  return (
    <Field label={label}>
      <select value={value || ''} onChange={(event) => onChange(event.target.value)} disabled={disabled} className="h-10 w-full max-w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50">
        <option value="">{placeholder}</option>
        {options.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
    </Field>
  );
}

/** Agrupa códigos distintos que se leen igual (CREATE y CREATED) en una sola opción. */
function groupOptions(values: string[], toLabel: (value: string) => string) {
  const grouped = new Map<string, string[]>();
  for (const raw of values) {
    const value = String(raw || '').trim();
    if (!value) continue;
    const label = toLabel(value);
    grouped.set(label, [...(grouped.get(label) || []), value]);
  }
  return [...grouped.entries()]
    .map(([label, codes]) => ({ label, value: codes.join(',') }))
    .sort((left, right) => left.label.localeCompare(right.label, 'es'));
}

function AuditDetail({ log, platformScope, showTechnicalDetails }: { log: AuditLog; platformScope: boolean; showTechnicalDetails: boolean }) {
  const moduleLabel = auditModuleLabel(log.module, platformScope);
  const changes = auditChanges(log);
  const note = auditNote(log);
  const reason = auditFailureReason(log);
  const values: Array<[string, string]> = [
    ['Cuándo', formatDate(log.createdAt, log.timeZone)],
    ['Quién', `${auditActorName(log)} (${auditRoleLabel(log.actorRole || log.user?.role)})`],
    ['Documento', recordTitle(log)],
    ['Módulo', moduleLabel],
    ['Acción', auditActionLabel(log.action)],
    ['Vía de registro', auditOperationMethodLabel(getAuditOperationMethod(log))],
    ...(platformScope ? [
      ['Grupo empresarial', scopeDisplay(log.companyName, 'Sin grupo asociado')] as [string, string],
      ['Rubro', scopeDisplay(log.businessUnitName, 'No aplica')] as [string, string],
      ['Sucursal', scopeDisplay(log.branchName, 'No aplica')] as [string, string],
    ] : []),
  ];

  return (
    <div className="min-w-0 space-y-5 px-1 pb-2">
      <div className={cn('rounded-xl border p-4', auditOutcome(log.result) === 'failure' ? 'border-destructive/40 bg-destructive/5' : 'border-border/60 bg-muted/20')}>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <p className="min-w-0 break-words text-base font-semibold text-foreground">{auditSentence(log, moduleLabel)}</p>
          <ResultBadge value={log.result} />
        </div>
        {note && <p className="mt-2 break-words text-sm text-muted-foreground">{note}</p>}
        {reason && <p className="mt-2 text-sm text-destructive">Motivo: {reason}.</p>}
      </div>

      <dl className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {values.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-border/50 bg-card/60 p-3">
            <dt className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</dt>
            <dd className="mt-1 break-words text-sm font-semibold text-foreground">{value || '—'}</dd>
          </div>
        ))}
      </dl>

      <section className="min-w-0 space-y-2">
        <h3 className="text-sm font-black uppercase tracking-tight">{changes.title}</h3>
        {changes.note && <p className="text-sm text-muted-foreground">{changes.note}</p>}
        {changes.rows.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border/60">
            <Table bare responsiveCards={false} copyableCells={false} className="w-full text-left text-sm">
              <thead className="bg-muted/30 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-2.5">Campo</th>
                  {changes.mode === 'compare' && <th className="p-2.5">Antes</th>}
                  <th className="p-2.5">{changes.mode === 'compare' ? 'Después' : 'Valor'}</th>
                </tr>
              </thead>
              <tbody>
                {changes.rows.map((row) => (
                  <tr key={row.key} className="border-t border-border/50 align-top">
                    <th scope="row" className="p-2.5 font-semibold">{row.label}</th>
                    {changes.mode === 'compare' && <td className="max-w-[320px] whitespace-pre-line break-words p-2.5 text-muted-foreground">{row.before}</td>}
                    <td className="max-w-[320px] whitespace-pre-line break-words p-2.5">{row.after}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </section>

      {showTechnicalDetails && (
        <details className="rounded-lg border border-border/60 bg-muted/10 p-3">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-muted-foreground">Detalle técnico · solo SuperAdmin</summary>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background p-3 text-xs text-muted-foreground">
            {JSON.stringify(auditMaskSecrets({ description: log.description, endpoint: log.endpoint, entity: log.entity, entityId: log.entityId, beforeData: log.beforeData, afterData: log.afterData, changedFields: log.changedFields, metadata: log.metadata }), null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}

type Period = 'all' | 'today' | 'week' | 'range';
const PERIODS: Array<[Period, string]> = [['all', 'Todo'], ['today', 'Hoy'], ['week', 'Últimos 7 días'], ['range', 'Elegir fechas']];

export function AuditoriaPage() {
  const { user } = useAuth();
  const platformScope = Boolean(user?.isPlatformAdmin);
  const canView = Boolean(user);
  const canExport = Boolean(user?.isPlatformAdmin || user?.isTenantAdmin || user?.managerMode || user?.permissions?.some((permission) => permission.module.toUpperCase() === 'AUDIT_LOGS' && permission.canExport));
  const [filters, setFilters] = useState<AuditLogQuery>(EMPTY_FILTERS);
  const [searchDraft, setSearchDraft] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('all');
  const [documentFilter, setDocumentFilter] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((current) => {
      const search = searchDraft.trim() || undefined;
      return search === current.search ? current : { ...current, search, page: 1 };
    }), 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const logsQuery = useTenantQuery(['audit-logs', platformScope, filters], (signal) => auditService.list(filters, signal), { enabled: canView, staleTime: 15_000 });
  // Conteo de fallidos con los mismos filtros, no solo de la página visible.
  const failureFilters: AuditLogQuery = { ...filters, result: FAILURE_RESULTS, page: 1, pageSize: 1 };
  const failuresQuery = useTenantQuery(['audit-logs-failures', platformScope, failureFilters], (signal) => auditService.list(failureFilters, signal), { enabled: canView, staleTime: 15_000 });
  const optionsQuery = useTenantQuery<AuditFilterOptions>(['audit-filter-options', platformScope], (signal) => auditService.filterOptions(signal), { enabled: canView, staleTime: 5 * 60_000 });
  const detailQuery = useTenantQuery<AuditLog>(['audit-log-detail', selectedId], (signal) => auditService.get(selectedId!, signal), { enabled: Boolean(selectedId) });
  const data = logsQuery.data;
  const rows = data?.items || [];
  const options = optionsQuery.data;
  const detail = detailQuery.data;
  const onlyFailures = filters.result === FAILURE_RESULTS;
  const failureTotal = failuresQuery.data?.total ?? 0;
  const moduleOptions = useMemo(() => groupOptions(options?.modules || [], (value) => auditModuleLabel(value, platformScope)), [options?.modules, platformScope]);
  const actionOptions = useMemo(() => groupOptions(options?.actions || [], auditActionLabel), [options?.actions]);
  const selectedEnterpriseGroupId = filters.enterpriseGroupId || '';
  const visibleBusinessUnits = useMemo(() => (options?.businessUnits || []).filter((businessUnit) => businessUnit.enterpriseGroupId === selectedEnterpriseGroupId), [options?.businessUnits, selectedEnterpriseGroupId]);
  const visibleBranches = useMemo(() => (options?.branches || []).filter((branch) => branch.companyId === selectedEnterpriseGroupId && (!filters.businessUnitId || branch.businessUnitId === filters.businessUnitId)), [options?.branches, filters.businessUnitId, selectedEnterpriseGroupId]);

  const setFilter = (key: keyof AuditLogQuery, value: string | number | undefined) => setFilters((current) => ({ ...current, [key]: value || undefined, page: 1 }));
  const setEnterpriseGroup = (value: string) => setFilters((current) => ({ ...current, enterpriseGroupId: value || undefined, businessUnitId: undefined, branchId: undefined, page: 1 }));
  const setBusinessUnit = (value: string) => setFilters((current) => ({ ...current, businessUnitId: value || undefined, branchId: undefined, page: 1 }));
  const choosePeriod = (next: Period) => {
    setPeriod(next);
    if (next === 'range') return;
    const today = todayIso((!platformScope && options?.branches?.[0]?.timeZone) || 'America/Managua');
    const dateFrom = next === 'today' ? today : next === 'week' ? addCivilDays(today, -6) : undefined;
    setFilters((current) => ({ ...current, dateFrom, dateTo: next === 'all' ? undefined : today, page: 1 }));
  };
  const clearFilters = () => { setSearchDraft(''); setPeriod('all'); setDocumentFilter(''); setFilters(EMPTY_FILTERS); };
  const showDocumentHistory = (log: AuditLog) => {
    setSearchDraft('');
    setPeriod('all');
    setDocumentFilter(recordTitle(log));
    setFilters({ ...EMPTY_FILTERS, identifier: log.entityId });
    setSelectedId(null);
  };
  const removeDocumentFilter = () => { setDocumentFilter(''); setFilter('identifier', undefined); };
  const hasDocumentHistory = Boolean(detail && detail.entity !== 'SYSTEM' && /^([0-9a-f]{8}-|c[a-z0-9]{20,}$)/i.test(detail.entityId || ''));

  const exportLogs = async (format: 'pdf' | 'xlsx', paperFormat: PdfDownloadFormat = 'letter') => {
    if (!canExport) return;
    try {
      const response = await auditService.export(filters);
      const exportRows = response.items.map((row) => {
        const moduleLabel = auditModuleLabel(row.module, platformScope);
        const outcome = auditOutcome(row.result);
        return {
          fecha: formatDate(row.createdAt, row.timeZone),
          autor: auditActorName(row),
          rol: auditRoleLabel(row.actorRole),
          queHizo: auditSentence(row, moduleLabel),
          grupo: scopeDisplay(row.companyName, 'Sin grupo asociado'),
          rubro: scopeDisplay(row.businessUnitName, 'No aplica'),
          sucursal: scopeDisplay(row.branchName, 'No aplica'),
          modulo: moduleLabel,
          accion: auditActionLabel(row.action),
          registro: recordTitle(row),
          resultado: outcome === 'success' ? 'Correcto' : outcome === 'failure' ? 'Fallido' : 'Revisar',
          via: auditOperationMethodLabel(getAuditOperationMethod(row)),
          descripcion: auditDescriptionLabel(row),
        };
      });
      const fileName = `novahub-auditoria-${new Date().toISOString().slice(0, 10)}`;
      if (format === 'xlsx') {
        createReportWorkbook({ fileName: `${fileName}.xlsx`, sheets: [{ name: 'Auditoría', rows: exportRows }], filters: { ...filters, alcance: platformScope ? 'Plataforma' : 'Sucursal' }, singleSheet: !platformScope });
      } else {
        const pdfSettings = await getPdfDesignSettings('auditoria.logs');
        await generateFastGlobalReportPDF({
          targetKey: 'auditoria.logs',
          title: 'Bitácora de auditoría',
          format: paperFormat,
          tenantName: user?.tenantName || 'Mi Empresa',
          settings: pdfSettings,
          rows: exportRows,
          columns: [
            { header: 'Fecha', value: row => row.fecha || '—' },
            { header: 'Autor', value: row => row.autor },
            { header: 'Módulo', value: row => row.modulo },
            { header: 'Acción', value: row => row.accion },
            { header: 'Registro', value: row => row.registro },
            { header: 'Resultado', value: row => row.resultado },
          ],
          fileName: `${fileName}.pdf`,
        });
      }
      toast.success(response.total > response.items.length ? `Se exportaron los primeros ${response.items.length} registros del filtro.` : `Auditoría exportada en ${format === 'xlsx' ? 'Excel' : 'PDF'}.`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'No se pudo exportar la auditoría.');
    }
  };

  return (
    <div className="min-w-0 max-w-full overflow-x-hidden p-4 sm:p-6 md:p-10">
      <div className="mx-auto min-w-0 max-w-[1700px] space-y-6">
        <header className="flex min-w-0 flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="mt-1 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><History className="size-6" /></div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Control y trazabilidad</p>
              <h1 className="nh-module-title break-words text-foreground">Logs y auditoría</h1>
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{platformScope ? 'Quién hizo qué y cuándo, por grupo empresarial, rubro y sucursal.' : 'Quién hizo qué y cuándo en esta sucursal. Toca un registro para ver el detalle.'}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button variant="outline" onClick={() => { void logsQuery.refetch(); void failuresQuery.refetch(); }} disabled={logsQuery.isFetching} aria-label="Actualizar logs">
              <RefreshCw className={cn('size-4', logsQuery.isFetching && 'animate-spin')} />Actualizar
            </Button>
            {canExport && <ExportMenu onPdf={(paperFormat) => void exportLogs('pdf', paperFormat)} onExcel={() => void exportLogs('xlsx')} />}
          </div>
        </header>

        <Card>
          <CardContent className="space-y-4 p-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {PERIODS.map(([value, label]) => (
                <Button key={value} size="sm" variant={period === value ? 'default' : 'outline'} aria-pressed={period === value} onClick={() => choosePeriod(value)}>{label}</Button>
              ))}
              <Button size="sm" variant={onlyFailures ? 'destructive' : 'outline'} aria-pressed={onlyFailures} onClick={() => setFilter('result', onlyFailures ? undefined : FAILURE_RESULTS)}>
                <AlertTriangle className="size-4" />Solo fallidos{failureTotal > 0 ? ` (${failureTotal})` : ''}
              </Button>
              <Button variant="ghost" size="sm" onClick={clearFilters}><X className="size-4" />Limpiar</Button>
            </div>
            <div className={cn('grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2', platformScope ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
              <Field label="Buscar documento o texto">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input className="pl-9" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Número de factura, cliente, persona..." />
                </div>
              </Field>
              {period === 'range' && <>
                <Field label="Desde"><Input type="date" value={filters.dateFrom || ''} onChange={(event) => setFilter('dateFrom', event.target.value)} /></Field>
                <Field label="Hasta"><Input type="date" value={filters.dateTo || ''} onChange={(event) => setFilter('dateTo', event.target.value)} /></Field>
              </>}
              {!platformScope && <SelectField label="Usuario" value={filters.userId} onChange={(value) => setFilter('userId', value)} options={(options?.users || []).map((item) => ({ value: item.id, label: item.name || item.email || 'Usuario' }))} placeholder="Todos los usuarios" />}
              <SelectField label="Módulo" value={filters.module} onChange={(value) => setFilter('module', value)} options={moduleOptions} placeholder="Todos los módulos" />
              <SelectField label="Acción" value={filters.action} onChange={(value) => setFilter('action', value)} options={actionOptions} placeholder="Todas las acciones" />
              {platformScope && <>
                <Field label="Grupo empresarial">
                  <Combobox value={selectedEnterpriseGroupId} onChange={setEnterpriseGroup} options={(options?.companies || []).map((item) => ({ value: item.id, label: item.name }))} placeholder="Todos los grupos" searchPlaceholder="Buscar grupo empresarial..." emptyMessage="No se encontraron grupos empresariales." maxVisibleOptions={200} />
                </Field>
                <SelectField label="Rubro" value={filters.businessUnitId} onChange={setBusinessUnit} options={visibleBusinessUnits.map((item) => ({ value: item.id, label: item.name }))} placeholder={selectedEnterpriseGroupId ? 'Todos los rubros' : 'Selecciona un grupo'} disabled={!selectedEnterpriseGroupId} />
                <SelectField label="Sucursal" value={filters.branchId} onChange={(value) => setFilter('branchId', value)} options={visibleBranches.map((item) => ({ value: item.id, label: item.name }))} placeholder={filters.businessUnitId ? 'Todas las sucursales' : 'Selecciona un rubro'} disabled={!filters.businessUnitId} />
              </>}
            </div>
            {filters.identifier && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-words">Mostrando el historial de: <strong>{documentFilter}</strong></span>
                <Button variant="outline" size="sm" onClick={removeDocumentFilter}><X className="size-4" />Quitar</Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle className="text-lg font-black">Actividad registrada</CardTitle>
            <CardDescription>{data ? `${formatQuantityNumber(data.total)} registro(s)${failureTotal > 0 && !onlyFailures ? ` · ${formatQuantityNumber(failureTotal)} fallido(s)` : ''}` : 'Cargando registros...'}</CardDescription>
          </CardHeader>
          <CardContent className="min-w-0 p-0">
            <ul className="divide-y divide-border/50 border-t border-border/60">
              {rows.map((row) => {
                const moduleLabel = auditModuleLabel(row.module, platformScope);
                const reason = auditFailureReason(row);
                return (
                  <li key={row.id}>
                    <button type="button" onClick={() => setSelectedId(row.id)} className={cn('flex w-full min-w-0 items-start gap-3 p-3 text-left outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4', auditOutcome(row.result) === 'failure' && 'bg-destructive/5')}>
                      <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-start md:gap-4">
                        <span className="shrink-0 text-xs text-muted-foreground md:w-44 md:pt-0.5">{formatDate(row.createdAt, row.timeZone)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm text-foreground"><strong>{auditActorName(row)}</strong> {auditWhat(row, moduleLabel)}</span>
                          {reason && <span className="block text-xs text-destructive">No se pudo: {reason}.</span>}
                          <span className="block break-words text-xs text-muted-foreground">
                            {[moduleLabel, auditRoleLabel(row.actorRole), ...(platformScope ? [scopeDisplay(row.companyName, 'Sin grupo asociado'), row.branchName?.trim()] : [])].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </span>
                      <ResultBadge value={row.result} />
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            {logsQuery.isLoading && <div className="p-10 text-center text-sm text-muted-foreground">Cargando registros...</div>}
            {logsQuery.error && <div className="m-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">No se pudieron cargar los registros: {logsQuery.error.message}</div>}
            {!logsQuery.isLoading && !logsQuery.error && !rows.length && <div className="p-10 text-center text-sm text-muted-foreground">No hay registros para los filtros elegidos.</div>}
            <div className="flex flex-col gap-3 border-t border-border/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">Los registros son de solo lectura: no se editan ni eliminan desde NovaHub.</p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={(data?.page || 1) <= 1 || logsQuery.isFetching} onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, (current.page || 1) - 1) }))}>Anterior</Button>
                <span className="min-w-[100px] text-center text-xs font-semibold">{data ? `${data.page} / ${data.totalPages}` : '—'}</span>
                <Button variant="outline" size="sm" disabled={!data || data.page >= data.totalPages || logsQuery.isFetching} onClick={() => setFilters((current) => ({ ...current, page: (current.page || 1) + 1 }))}>Siguiente</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Dialog open={Boolean(selectedId)} onOpenChange={(open) => { if (!open) setSelectedId(null); }}>
          <DialogContent className="flex max-h-[min(92dvh,900px)] w-[calc(100%-1rem)] max-w-5xl flex-col overflow-hidden p-0">
            <DialogHeader className="shrink-0 border-b border-border/60 px-5 py-4 pr-12">
              <DialogTitle className="flex items-center gap-2 text-lg font-black"><Eye className="size-5 text-primary" />Detalle de actividad</DialogTitle>
              <DialogDescription>{detail ? `${auditActionLabel(detail.action)} · ${formatDate(detail.createdAt, detail.timeZone)}` : 'Cargando detalle...'}</DialogDescription>
            </DialogHeader>
            {detailQuery.isLoading && <div className="p-10 text-center text-sm text-muted-foreground">Cargando detalle...</div>}
            {detailQuery.error && <div className="p-6 text-sm text-destructive">No se pudo cargar el detalle: {detailQuery.error.message}</div>}
            {detail && <div className="min-h-0 flex-1 overflow-y-auto p-5"><AuditDetail log={detail} platformScope={platformScope} showTechnicalDetails={user?.role === 'superadmin'} /></div>}
            <DialogFooter className="shrink-0 border-t border-border/60 px-5 py-3">
              {detail && hasDocumentHistory && <Button variant="outline" onClick={() => showDocumentHistory(detail)}><History className="size-4" />Ver todo lo de este documento</Button>}
              <Button variant="outline" onClick={() => setSelectedId(null)}>Cerrar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
