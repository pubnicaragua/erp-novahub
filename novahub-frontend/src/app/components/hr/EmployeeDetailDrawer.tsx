import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, Award, Banknote, BriefcaseBusiness, Building2, CalendarDays, CheckCircle2, CircleDollarSign, Clock3, CreditCard, FileText, History, Loader2, Mail, MapPin, Pencil, Phone, Send, ShieldCheck, User } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ScrollArea } from '../ui/scroll-area';
import { Skeleton } from '../ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '../ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { hrService } from '../../services/hr.service';
import { HRViewTutorial } from './HRViewTutorial';
import { GoogleMap, buildMapQuery } from '../ui/GoogleMap';
import { useAuth } from '../../contexts/AuthContext';
import { EmployeeSummaryPanel } from './employee/EmployeeSummaryPanel';
import { EmployeeScorecardPanel } from './employee/EmployeeScorecardPanel';
import { EmployeePaymentsPanel } from './employee/EmployeePaymentsPanel';
import { EmployeeBonusPanel } from './employee/EmployeeBonusPanel';
import { EmployeeContractPanel } from './employee/EmployeeContractPanel';
import { EmployeeAccessAssetsPanel } from './employee/EmployeeAccessAssetsPanel';
import { EmployeeDocumentsPanel } from './employee/EmployeeDocumentsPanel';
import { EmployeeCardDialog } from './employee/EmployeeCardDialog';
import { getCurrencyDecimalPlaces } from '../../utils/currency';
import { translateAuditDetailKey, translateAuditDetailValue } from '../ui/AuditHistoryModal';

type EmployeeDetailDrawerProps = {
  employeeId: string | null;
  employeeSnapshot?: any | null;
  onOpenChange: (open: boolean) => void;
  onEdit?: (employee: any) => void;
  onManageDepartments?: (employee: any) => void;
  extraActions?: ReactNode;
  canEdit?: boolean;
};

type DetailTab = 'general' | 'resumen' | 'nominas' | 'pagos' | 'bonos' | 'contrato' | 'accesos' | 'documentos' | 'historial';

const unwrapList = (response: any): any[] => {
  const value = response?.data?.data ?? response?.data ?? response;
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  return [];
};

const unwrapObject = (response: any): any => response?.data?.data ?? response?.data ?? response;

const formatDate = (value: any) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-NI', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
};

const formatAmount = (value: any, currency = 'NIO') => {
  const amount = Number(value || 0);
  try {
    return new Intl.NumberFormat('es-NI', { style: 'currency', currency: currency || 'NIO', maximumFractionDigits: getCurrencyDecimalPlaces() }).format(amount);
  } catch {
    return `${currency || 'NIO'} ${amount.toFixed(getCurrencyDecimalPlaces())}`;
  }
};

const statusLabel = (status?: string) => ({
  ACTIVE: 'Activo', INACTIVE: 'Inactivo', ON_LEAVE: 'En ausencia', TERMINATED: 'Terminado',
} as Record<string, string>)[String(status || '').toUpperCase()] || 'No especificado';

const approvalLabel = (status?: string) => ({
  APPROVED: 'Aprobado', PENDING_APPROVAL: 'Pendiente', REJECTED: 'Rechazado', DRAFT: 'Borrador',
} as Record<string, string>)[String(status || '').toUpperCase()] || 'No especificado';

const payrollStatusLabel = (status?: string) => ({
  DRAFT: 'Borrador', PROCESSING: 'En proceso', REVIEW: 'Por revisar', PENDING: 'Confirmada', REQUESTED: 'Solicitud enviada', PARTIAL: 'Pago parcial', APPROVED: 'Aprobada', PAID: 'Pagada',
} as Record<string, string>)[String(status || '').toUpperCase()] || 'No especificado';

const payFrequencyLabel = (frequency?: string) => ({
  WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal', MONTHLY: 'Mensual',
} as Record<string, string>)[String(frequency || '').toUpperCase()] || 'No especificada';

const payrollObligationConceptLabel: Record<string, string> = {
  NET_PAY: 'Neto del empleado', COMMISSIONS: 'Comisiones', INSS_LABORAL: 'INSS laboral', IR: 'IR',
  INSS_PATRONAL: 'INSS patronal', INATEC: 'INATEC', DEDUCTIONS: 'Deducciones a terceros',
  THIRTEENTH_MONTH: 'Décimo tercer mes', VACATION_PROVISION: 'Vacaciones', INDEMNITY: 'Indemnización',
};

const contractLabel = (value?: string) => ({
  FULL_TIME: 'Tiempo completo', PART_TIME: 'Medio tiempo', CONTRACTOR: 'Contratista', INTERN: 'Pasante', TEMPORARY: 'Temporal',
} as Record<string, string>)[String(value || '').toUpperCase()] || translateAuditDetailValue(value, 'contractType');

const fieldLabel = (value?: string) => ({
  salary: 'Salario', positionId: 'Puesto', departmentId: 'Departamento', managerId: 'Jefe directo', contractType: 'Tipo de contrato', isSeller: 'Vendedor',
  employmentStatus: 'Estado laboral', nationalId: 'Cédula', email: 'Correo', phone: 'Teléfono', hireDate: 'Fecha de contratación',
} as Record<string, string>)[String(value || '')] || translateAuditDetailKey(value || 'Campo');

const changeValueLabel = (field?: string, value?: string) => {
  if (!value || value === 'null' || value === '') return 'Vacío';
  if (field === 'employmentStatus') return statusLabel(value);
  if (field === 'approvalStatus') return approvalLabel(value);
  if (field === 'payFrequency') return payFrequencyLabel(value);
  if (field === 'contractType') return contractLabel(value);
  if (field === 'salary') {
    const amount = Number(value);
    if (!Number.isNaN(amount)) return `C$ ${amount.toLocaleString('es-NI', { maximumFractionDigits: getCurrencyDecimalPlaces() })}`;
  }
  if (field === 'isSeller') return value === 'true' ? 'Sí' : value === 'false' ? 'No' : value;
  return translateAuditDetailValue(value, field);
};

function InfoItem({ label, value, icon: Icon = FileText, mono = false }: { label: string; value?: any; icon?: any; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/40 bg-muted/[0.14] p-3">
      <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground"><Icon className="size-3.5 text-primary" /> {label}</p>
      <p className={`mt-1 break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere] ${mono ? 'font-mono' : ''}`}>{value || '—'}</p>
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-border/40 bg-muted/[0.14] p-3"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{label}</p><div className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">{value || '—'}</div></div>;
}

function EmptyState({ icon: Icon, title, description }: { icon: any; title: string; description: string }) {
  return <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-muted/[0.12] px-6 py-12 text-center"><Icon className="size-8 text-muted-foreground/50" /><p className="mt-3 text-sm font-bold">{title}</p><p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p></div>;
}

export function EmployeeDetailDrawer({ employeeId, employeeSnapshot, onOpenChange, onEdit, onManageDepartments, extraActions, canEdit = false }: EmployeeDetailDrawerProps) {
  const { canPerform } = useAuth();
  const [activeTab, setActiveTab] = useState<DetailTab>('general');
  const [cardOpen, setCardOpen] = useState(false);
  const cardIds = useMemo(() => (employeeId ? [employeeId] : []), [employeeId]);
  const [detail, setDetail] = useState<any | null>(employeeSnapshot || null);
  const [payrolls, setPayrolls] = useState<any[]>([]);
  const [selectedPayroll, setSelectedPayroll] = useState<any | null>(null);
  const [payrollObligation, setPayrollObligation] = useState<any | null>(null);
  const [changeLog, setChangeLog] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!employeeId) {
      setDetail(null);
      setPayrolls([]);
      setPayrollObligation(null);
      setChangeLog([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setDetail(employeeSnapshot || null);
    setPayrolls([]);
    setPayrollObligation(null);
    setChangeLog([]);
    setError(null);
    setActiveTab('general');
    setLoading(true);

    Promise.allSettled([
      hrService.getEmployee(employeeId),
      hrService.getPayrolls({ employeeId, page: 1, pageSize: 100 }),
      hrService.getEmployeeChangeLog(employeeId),
      canPerform('HR_PAYROLL', 'view') ? hrService.getEmployeePayrollObligation(employeeId) : Promise.resolve(null),
    ]).then(([employeeResult, payrollResult, historyResult, obligationResult]) => {
      if (cancelled) return;
      if (employeeResult.status === 'fulfilled') setDetail(unwrapObject(employeeResult.value) || employeeSnapshot || null);
      else setError('No se pudo cargar el expediente completo del empleado.');
      if (payrollResult.status === 'fulfilled') setPayrolls(unwrapList(payrollResult.value));
      else if (employeeResult.status === 'fulfilled') setPayrolls(unwrapObject(employeeResult.value)?.payrolls || []);
      if (historyResult.status === 'fulfilled') setChangeLog(unwrapList(historyResult.value));
      if (obligationResult.status === 'fulfilled') setPayrollObligation(unwrapObject(obligationResult.value));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [employeeId, employeeSnapshot]);

  const employee = detail || employeeSnapshot || null;
  const isOpen = Boolean(employeeId);
  const initials = `${employee?.firstName?.[0] || ''}${employee?.lastName?.[0] || ''}` || '?';
  const totalNet = useMemo(() => payrolls.reduce((sum, payroll) => sum + Number(payroll.netPay || 0), 0), [payrolls]);
  const pendingPayrollById = useMemo(() => new Map((payrollObligation?.pendingPayrolls || []).filter((item: any) => item.source === 'PAYROLL').map((item: any) => [item.id, item])), [payrollObligation]);
  const status = String(employee?.employmentStatus || '').toUpperCase();
  const statusClass = status === 'ACTIVE' ? 'border-success/20 bg-success/10 text-success' : status === 'INACTIVE' ? 'border-muted bg-muted text-muted-foreground' : 'border-warning/20 bg-warning/10 text-warning';

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="erp-detail-panel min-w-0 w-full max-w-full gap-0 overflow-hidden border-l border-border/50 bg-background p-0">
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as DetailTab)} className="flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col gap-0">
          <SheetHeader className="sticky top-0 z-10 min-w-0 space-y-3 border-b border-border/50 bg-background/95 px-4 py-4 backdrop-blur-md sm:px-6" data-tour="hr-employee-detail-title">
            <div className="flex min-w-0 items-start gap-3 pr-8">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-lg font-black text-primary shadow-inner">{initials.toUpperCase()}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle className="truncate text-lg font-black tracking-tight">{employee ? `${employee.firstName} ${employee.lastName}` : 'Cargando empleado…'}</SheetTitle>
                  {employee && <Badge variant="outline" className={`text-[9px] font-black uppercase tracking-wider ${statusClass}`}>{statusLabel(employee.employmentStatus)}</Badge>}
                </div>
                <SheetDescription className="mt-1 flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs"><span className="max-w-full break-words font-mono font-bold">{employee?.employeeNumber || '—'}</span><span aria-hidden="true">•</span><span className="max-w-full break-all">{employee?.email || 'Sin correo'}</span>{employee?.nationalId && <><span aria-hidden="true">•</span><span className="max-w-full break-words">Cédula {employee.nationalId}</span></>}{loading && <span role="status" className="inline-flex items-center gap-1 font-bold text-primary"><Loader2 className="size-3 animate-spin" /> Cargando detalle…</span>}</SheetDescription>
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap gap-2" data-tour="hr-employee-detail-actions">
              {canEdit && employee && <Button type="button" size="sm" variant="outline" className="h-8 rounded-xl text-xs" onClick={() => { onOpenChange(false); onEdit?.(employee); }}><Pencil className="size-3.5" /> Editar</Button>}
              {canEdit && employee && <Button type="button" size="sm" variant="outline" className="h-8 rounded-xl text-xs" onClick={() => { onOpenChange(false); onManageDepartments?.(employee); }}><Building2 className="size-3.5" /> Departamentos</Button>}
              {employee && <Button type="button" size="sm" variant="outline" className="h-8 rounded-xl text-xs" onClick={() => setCardOpen(true)}><CreditCard className="mr-1.5 size-3.5" /> Carnet</Button>}
              {extraActions}
              <HRViewTutorial label="Cómo consultar empleado" targetPrefix="hr-employee-detail" copy={{ data: { description: 'Revisa datos personales, laborales, actividad, nóminas y cambios del expediente.' }, actions: { description: 'Edita el empleado o administra sus departamentos si tienes permisos.' } }} />
            </div>
            <TabsList className="h-9 w-full min-w-0 max-w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border/40 bg-muted/40 p-1">
              <TabsTrigger value="general" className="shrink-0 rounded-lg px-3 text-xs font-bold"><User className="mr-1.5 size-3.5" /> General</TabsTrigger>
              <TabsTrigger value="resumen" className="shrink-0 rounded-lg px-3 text-xs font-bold"><Activity className="mr-1.5 size-3.5" /> Resumen laboral</TabsTrigger>
              <TabsTrigger value="nominas" className="shrink-0 rounded-lg px-3 text-xs font-bold"><Banknote className="mr-1.5 size-3.5" /> Nóminas ({payrolls.length})</TabsTrigger>
              {canPerform('HR_PAYROLL', 'view') && <TabsTrigger value="pagos" className="shrink-0 rounded-lg px-3 text-xs font-bold"><CreditCard className="mr-1.5 size-3.5" /> Pagos</TabsTrigger>}
              {canPerform('HR_PAYROLL', 'view') && <TabsTrigger value="bonos" className="shrink-0 rounded-lg px-3 text-xs font-bold"><Award className="mr-1.5 size-3.5" /> Bonos</TabsTrigger>}
              <TabsTrigger value="contrato" className="shrink-0 rounded-lg px-3 text-xs font-bold"><FileText className="mr-1.5 size-3.5" /> Contrato</TabsTrigger>
              <TabsTrigger value="accesos" className="shrink-0 rounded-lg px-3 text-xs font-bold"><ShieldCheck className="mr-1.5 size-3.5" /> Accesos y equipos</TabsTrigger>
              <TabsTrigger value="documentos" className="shrink-0 rounded-lg px-3 text-xs font-bold"><FileText className="mr-1.5 size-3.5" /> Documentos</TabsTrigger>
              <TabsTrigger value="historial" className="shrink-0 rounded-lg px-3 text-xs font-bold"><History className="mr-1.5 size-3.5" /> Cambios ({changeLog.length})</TabsTrigger>
            </TabsList>
          </SheetHeader>

          <ScrollArea className="min-h-0 min-w-0 max-w-full flex-1 overflow-hidden" data-tour="hr-employee-detail-data">
            <div className="min-w-0 max-w-full space-y-5 p-4 sm:p-6">
              {error && <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-xs font-bold text-destructive">{error}</div>}
              {loading && !employee ? <div className="space-y-4"><Skeleton className="h-24 w-full rounded-2xl" /><Skeleton className="h-40 w-full rounded-2xl" /><Skeleton className="h-40 w-full rounded-2xl" /></div> : (
                <>
                  <TabsContent value="general" className="mt-0 min-w-0 max-w-full space-y-5 outline-none">
                    <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
                      <InfoItem label="Puesto" value={employee?.position?.title} icon={BriefcaseBusiness} />
                      <InfoItem label="Departamento" value={employee?.department?.name} icon={Building2} />
                      <InfoItem label="Salario" value={formatAmount(employee?.salary, employee?.currency)} icon={Banknote} />
                      <InfoItem label="Autorización" value={approvalLabel(employee?.approvalStatus)} icon={ShieldCheck} />
                    </div>

                    <Card className="space-y-4 rounded-2xl border-border/60 bg-card p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><User className="size-4 text-primary" /> Datos personales y contacto</h3>
                      <div className="grid gap-3 sm:grid-cols-2"><InfoItem label="Correo electrónico" value={employee?.email} icon={Mail} /><InfoItem label="Teléfono" value={employee?.phone} icon={Phone} /><InfoItem label="Cédula" value={employee?.nationalId} icon={CreditCard} mono /><InfoItem label="Seguro social" value={employee?.socialSecurityNumber} icon={CreditCard} mono /><InfoItem label="Fecha de nacimiento" value={formatDate(employee?.dateOfBirth)} icon={CalendarDays} /><InfoItem label="Dirección" value={employee?.address} icon={MapPin} /><InfoItem label="Ciudad / Estado" value={[employee?.city, employee?.state].filter(Boolean).join(' · ')} icon={MapPin} /><InfoItem label="País / Código postal" value={[employee?.country, employee?.postalCode].filter(Boolean).join(' · ')} icon={MapPin} /></div>
                      <GoogleMap
                        query={buildMapQuery([employee?.address, employee?.city, employee?.state, employee?.country])}
                        label={`Ubicación de ${employee ? `${employee.firstName} ${employee.lastName}` : 'empleado'}`}
                        height={200}
                      />
                    </Card>

                    <Card className="space-y-4 rounded-2xl border-border/60 bg-card p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><Phone className="size-4 text-primary" /> Contactos de emergencia</h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <InfoItem label={`Contacto principal${employee?.emergencyRelation ? ` (${employee.emergencyRelation})` : ''}`} value={employee?.emergencyContact} icon={User} />
                        <InfoItem label="Teléfono del contacto principal" value={employee?.emergencyPhone} icon={Phone} />
                        <InfoItem label={`Segundo contacto${employee?.emergencyContact2Relation ? ` (${employee.emergencyContact2Relation})` : ''}`} value={employee?.emergencyContact2Name} icon={User} />
                        <InfoItem label="Teléfono del segundo contacto" value={employee?.emergencyContact2Phone} icon={Phone} />
                      </div>
                    </Card>

                    <Card className="space-y-4 rounded-2xl border-border/60 bg-card p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><BriefcaseBusiness className="size-4 text-primary" /> Información laboral</h3>
                      <div className="grid gap-3 sm:grid-cols-2"><InfoItem label="Número de empleado" value={employee?.employeeNumber} icon={FileText} mono /><InfoItem label="Fecha de contratación" value={formatDate(employee?.hireDate)} icon={CalendarDays} /><InfoItem label="Tipo de contrato" value={contractLabel(employee?.contractType)} icon={BriefcaseBusiness} /><InfoItem label="Frecuencia de pago" value={payFrequencyLabel(employee?.payFrequency)} icon={Clock3} /><InfoItem label="Fin de prueba" value={formatDate(employee?.probationEndDate)} icon={CalendarDays} /><InfoItem label="Jefe directo" value={employee?.manager ? `${employee.manager.firstName} ${employee.manager.lastName}` : 'Sin jefe directo'} icon={User} /><InfoItem label="Estado laboral" value={statusLabel(employee?.employmentStatus)} icon={CheckCircle2} /><InfoItem label="Elegibilidad de vendedor" value={employee?.department?.isSellerDepartment ? 'Por departamento vendedor' : 'No determinada por este departamento'} icon={Award} /></div>
                      {employee?.departmentMemberships?.length > 0 && <div className="border-t border-border/40 pt-4"><p className="mb-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Departamentos vinculados</p><div className="flex flex-wrap gap-2">{employee.departmentMemberships.map((membership: any) => <Badge key={membership.id || membership.department?.id} variant="outline" className="gap-1.5 rounded-lg text-xs"><Building2 className="size-3" /> {membership.department?.name || 'Departamento'}{membership.isPrimary && <span className="text-primary">· Principal</span>}</Badge>)}</div></div>}
                    </Card>

                    <Card className="space-y-4 rounded-2xl border-border/60 bg-card p-5 shadow-sm">
                      <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-muted-foreground"><Activity className="size-4 text-primary" /> Actividad de Recursos Humanos</h3>
                      <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4"><InfoItem label="Asistencias" value={employee?.attendances?.length || 0} icon={Clock3} /><InfoItem label="Ausencias" value={employee?.leaveRequests?.length || 0} icon={CalendarDays} /><InfoItem label="Evaluaciones" value={employee?.reviews?.length || 0} icon={Award} /><InfoItem label="Capacitaciones" value={employee?.trainings?.length || 0} icon={FileText} /></div>
                    </Card>
                    {employee?.notes && <Card className="rounded-2xl border-border/60 bg-card p-5 shadow-sm"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas del expediente</p><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{employee.notes}</p></Card>}
                  </TabsContent>

                  <TabsContent value="resumen" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <div className="min-w-0 max-w-full space-y-5"><EmployeeScorecardPanel employeeId={employeeId} canCreateReview={canPerform('HR_PERFORMANCE', 'create')} /><EmployeeSummaryPanel employeeId={employeeId} /></div>}</TabsContent>

                  <TabsContent value="pagos" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <EmployeePaymentsPanel employeeId={employeeId} employeeName={`${employee?.firstName ?? ''} ${employee?.lastName ?? ''}`.trim() || 'empleado'} preferredPaymentMethod={employee?.preferredPaymentMethod} preferredPaymentMethodOtherDetails={employee?.preferredPaymentMethodOtherDetails} canEditAccounts={canPerform('HR_EMPLOYEES', 'edit')} canRecordPayments={canPerform('HR_PAYROLL', 'process')} canSeePayments={canPerform('HR_PAYROLL', 'view')} />}</TabsContent>

                  <TabsContent value="bonos" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <EmployeeBonusPanel employeeId={employeeId} currency={employee?.currency || 'NIO'} canEdit={canPerform('HR_PAYROLL', 'edit')} />}</TabsContent>

                  <TabsContent value="accesos" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <EmployeeAccessAssetsPanel employeeId={employeeId} canEdit={canPerform('HR_EMPLOYEES', 'edit')} />}</TabsContent>

                  <TabsContent value="documentos" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <EmployeeDocumentsPanel employeeId={employeeId} canCreate={canPerform('HR_EMPLOYEES', 'create')} canDelete={canPerform('HR_EMPLOYEES', 'deleteEmployeeDocument')} />}</TabsContent>

                  <TabsContent value="contrato" className="mt-0 min-w-0 max-w-full outline-none">{employeeId && <EmployeeContractPanel employeeId={employeeId} canEdit={canPerform('HR_EMPLOYEES', 'edit')} />}</TabsContent>

                  <TabsContent value="nominas" className="mt-0 min-w-0 max-w-full space-y-4 outline-none">
                    <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4"><InfoItem label="Registros" value={payrolls.length} icon={FileText} /><InfoItem label="Neto histórico visible" value={formatAmount(totalNet, employee?.currency)} icon={Banknote} /><InfoItem label="Pendiente confirmado" value={formatAmount(payrollObligation?.confirmedUnpaidBase, payrollObligation?.baseCurrency || employee?.currency)} icon={Banknote} /><InfoItem label="Moneda base" value={payrollObligation?.baseCurrency || employee?.currency || 'NIO'} icon={CreditCard} /></div>
                    {canPerform('HR_PAYROLL', 'view') && <Card className="space-y-3 rounded-2xl border-primary/20 bg-primary/[0.03] p-4 shadow-sm">
                      <div><h3 className="text-sm font-black">Importes confirmados sin pagar</h3><p className="text-xs text-muted-foreground">Las nóminas Por revisar no se suman aquí. Los pagos parciales ya descontados se reflejan en el saldo.</p></div>
                      <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 xl:grid-cols-3"><InfoItem label="Total pendiente" value={formatAmount(payrollObligation?.confirmedUnpaidBase, payrollObligation?.baseCurrency || employee?.currency)} icon={Banknote} /><InfoItem label="En solicitudes activas" value={formatAmount(payrollObligation?.activeRequestBase, payrollObligation?.baseCurrency || employee?.currency)} icon={Send} /><InfoItem label="Disponible para solicitar" value={formatAmount(payrollObligation?.availableToRequestBase, payrollObligation?.baseCurrency || employee?.currency)} icon={CircleDollarSign} /></div>
                      {(payrollObligation?.pendingPayrolls || []).length > 0 ? <div className="min-w-0 space-y-2 border-t border-border/40 pt-3">{payrollObligation.pendingPayrolls.map((item: any) => <div key={item.id} className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-border/40 bg-card p-3 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)]"><div className="min-w-0"><p className="break-words font-bold">{item.source === 'OPENING_BALANCE' ? 'Saldo anterior' : `${payFrequencyLabel(item.frequency)} · ${formatDate(item.periodStart)} – ${formatDate(item.periodEnd)}`}</p><p className="mt-1 break-words text-muted-foreground [overflow-wrap:anywhere]">{Object.entries(item.concepts || {}).filter(([, amount]) => Number(amount) > 0).map(([key, amount]) => `${payrollObligationConceptLabel[key] || key} ${formatAmount(amount, payrollObligation?.baseCurrency)}`).join(' · ') || 'Sin detalle por concepto'}</p></div><div className="min-w-0 sm:text-right"><p className="break-words font-black">Pendiente {formatAmount(item.amountBase, payrollObligation?.baseCurrency)}</p><p className="mt-1 break-words text-muted-foreground">En solicitud {formatAmount(item.activeRequestBase, payrollObligation?.baseCurrency)} · Disponible {formatAmount(item.availableToRequestBase, payrollObligation?.baseCurrency)}</p></div></div>)}</div> : <p className="rounded-xl border border-dashed border-border/60 p-4 text-center text-xs text-muted-foreground">{payrollObligation ? 'No hay importes confirmados pendientes de pago.' : loading ? 'Cargando saldo confirmado…' : 'No se pudo cargar el saldo confirmado.'}</p>}
                    </Card>}
                    {payrolls.length === 0 ? <EmptyState icon={Banknote} title="Sin nóminas registradas" description="Este empleado todavía no tiene pagos de nómina registrados en el sistema." /> : (
                      <div className="min-w-0 space-y-2">
                        {payrolls.map((payroll: any) => {
                          const payrollState = String(payroll.status).toUpperCase() === 'REVIEW' ? 'REVIEW' : payroll.paymentStatus || payroll.status;
                          const pendingAmount = (pendingPayrollById.get(payroll.id) as any)?.amountBase || 0;
                          return <button key={payroll.id} type="button" onClick={() => setSelectedPayroll(payroll)} aria-label={`Ver detalle de nómina del ${formatDate(payroll.periodStart)} al ${formatDate(payroll.periodEnd)}`} className="w-full min-w-0 rounded-2xl border border-border/50 bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/30 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                            <span className="flex min-w-0 flex-wrap items-start justify-between gap-2"><span className="min-w-0"><span className="block break-words text-sm font-bold">{formatDate(payroll.periodStart)} – {formatDate(payroll.periodEnd)}</span><span className="mt-1 block break-words text-[11px] text-muted-foreground">{payFrequencyLabel(payroll.frequency || employee?.payFrequency)} · Pago: {formatDate(payroll.paymentDate)}</span></span><Badge variant="outline" className="max-w-full shrink-0 text-[9px] font-black uppercase">{payrollStatusLabel(payrollState)}</Badge></span>
                            <span className="mt-3 grid min-w-0 grid-cols-2 gap-2 border-t border-border/40 pt-3 sm:grid-cols-4"><span className="min-w-0"><span className="block text-[10px] text-muted-foreground">Base</span><span className="block break-words text-xs font-semibold">{formatAmount(payroll.baseSalary, payroll.currency || employee?.currency)}</span></span><span className="min-w-0"><span className="block text-[10px] text-muted-foreground">Bruto</span><span className="block break-words text-xs font-semibold">{formatAmount(payroll.grossPay, payroll.currency || employee?.currency)}</span></span><span className="min-w-0"><span className="block text-[10px] text-muted-foreground">Neto</span><span className="block break-words text-xs font-black text-primary">{formatAmount(payroll.netPay, payroll.currency || employee?.currency)}</span></span><span className="min-w-0"><span className="block text-[10px] text-muted-foreground">Pendiente</span><span className="block break-words text-xs font-bold">{formatAmount(pendingAmount, payrollObligation?.baseCurrency || employee?.currency)}</span></span></span>
                            <span className="mt-2 block text-[11px] font-semibold text-primary">Ver detalle de nómina</span>
                          </button>;
                        })}
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="historial" className="mt-0 min-w-0 max-w-full space-y-4 outline-none">
                    {changeLog.length === 0 ? <EmptyState icon={History} title="Sin cambios registrados" description="Todavía no hay modificaciones auditadas para este empleado." /> : <Card className="rounded-2xl border-border/60 bg-card p-5 shadow-sm"><div className="space-y-0 divide-y divide-border/40">{changeLog.map((change: any, index: number) => <div key={change.id || index} className="flex gap-3 py-4 first:pt-0 last:pb-0"><div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><History className="size-4" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">{fieldLabel(change.field)}</p><p className="text-[10px] text-muted-foreground">{formatDate(change.createdAt || change.effectiveDate)}</p></div><p className="mt-1 text-xs text-muted-foreground"><span className="rounded bg-muted px-1.5 py-0.5">{changeValueLabel(change.field, change.oldValue)}</span><span className="mx-2">→</span><span className="font-semibold text-foreground">{changeValueLabel(change.field, change.newValue)}</span></p></div></div>)}</div></Card>}
                  </TabsContent>
                </>
              )}
            </div>
          </ScrollArea>
        </Tabs>
        <SheetFooter className="flex-row flex-wrap justify-end border-t border-border/50 px-5 py-3 sm:px-6">
          <Button type="button" variant="outline" className="min-w-24 rounded-xl" onClick={() => onOpenChange(false)}>Cerrar</Button>
        </SheetFooter>
        <Dialog open={Boolean(selectedPayroll)} onOpenChange={(open) => { if (!open) setSelectedPayroll(null); }}>
          <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-2xl overflow-hidden p-0">
            <DialogHeader className="shrink-0 border-b border-border/50 p-4 pr-12 sm:p-6 sm:pr-14">
              <DialogTitle>Detalle de nómina</DialogTitle>
              <DialogDescription>{selectedPayroll ? `${employee ? `${employee.firstName} ${employee.lastName}` : 'Empleado'} · ${formatDate(selectedPayroll.periodStart)} – ${formatDate(selectedPayroll.periodEnd)}` : ''}</DialogDescription>
            </DialogHeader>
            {selectedPayroll && <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
              <div className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                <DetailItem label="Frecuencia" value={payFrequencyLabel(selectedPayroll.frequency || employee?.payFrequency)} />
                <DetailItem label="Estado" value={payrollStatusLabel(String(selectedPayroll.status).toUpperCase() === 'REVIEW' ? 'REVIEW' : selectedPayroll.paymentStatus || selectedPayroll.status)} />
                <DetailItem label="Fecha de pago" value={formatDate(selectedPayroll.paymentDate)} />
                <DetailItem label="Moneda" value={selectedPayroll.currency || employee?.currency || 'NIO'} />
                {[
                  ['Salario base', selectedPayroll.baseSalary], ['Bonos', selectedPayroll.bonuses], ['Horas extra', selectedPayroll.overtime],
                  ['Comisiones', selectedPayroll.commissionsSales], ['Salario bruto', selectedPayroll.grossPay], ['Deducciones a terceros', selectedPayroll.deductions],
                  ['INSS laboral', selectedPayroll.inssLaboral], ['IR', selectedPayroll.ir], ['Neto del período', selectedPayroll.netPay],
                  ['INSS patronal', selectedPayroll.inssPatronal], ['INATEC', selectedPayroll.inatec], ['Décimo tercer mes', selectedPayroll.trecenoMes],
                  ['Provisión de vacaciones', selectedPayroll.vacacionesProv], ['Indemnización', selectedPayroll.indemnizacion], ['Costo total empresa', selectedPayroll.costoTotalEmpresa],
                ].map(([label, amount]) => <DetailItem key={label} label={label} value={formatAmount(amount, selectedPayroll.currency || employee?.currency)} />)}
                <DetailItem label="Pendiente confirmado" value={formatAmount((pendingPayrollById.get(selectedPayroll.id) as any)?.amountBase || 0, payrollObligation?.baseCurrency || employee?.currency)} />
                <DetailItem label="Referencia" value={selectedPayroll.paymentReference || '—'} />
              </div>
              {selectedPayroll.notes && <DetailItem label="Notas" value={selectedPayroll.notes} />}
            </div>}
          </DialogContent>
        </Dialog>
        {cardOpen && cardIds.length > 0 && <EmployeeCardDialog employeeIds={cardIds} canEditDesign={canPerform('HR_EMPLOYEES', 'edit')} onClose={() => setCardOpen(false)} />}
      </SheetContent>
    </Sheet>
  );
}
