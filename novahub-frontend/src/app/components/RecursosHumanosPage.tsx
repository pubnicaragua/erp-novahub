import { useState, useMemo, useEffect, useRef } from 'react';
import * as Sentry from '@sentry/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from './ui/button';
import { Tabs, TabsContent } from './ui/tabs';
import { ModuleSubnavigation } from './ui/ModuleSubnavigation';
import { motion } from 'motion/react';
import {
  Users,
  DollarSign,
  Calendar,
  Award,
  GraduationCap,
  UserCheck,
  BarChart3,
  HandHeart,
  Settings2,
  Building2,
  BadgePercent,
  AlertTriangle,
  RefreshCw,
  ClipboardCheck,
} from 'lucide-react';
import { hrService } from '../services/hr.service';
import { useHrPaymentRequestIntegrationPolicy } from '../hooks/useHrPaymentRequestIntegrationPolicy';
import { useAuth } from '../contexts/AuthContext';
import { DashboardHRView } from './hr/DashboardHRView';
import { EmpleadosView } from './hr/EmpleadosView';
import { DepartamentosView } from './hr/DepartamentosView';
import { NominasView } from './hr/NominasView';
import { HRViewTutorial } from './hr/HRViewTutorial';
import { PrestacionesSection } from './hr/PrestacionesSection';
import { AsistenciaHub } from './hr/AsistenciaHub';
import { AusenciasHub } from './hr/AusenciasHub';
import { AusenciasConfigView } from './hr/AusenciasConfigView';
import { LeavePolicyCard } from './hr/LeavePolicyCard';
import { KpiView } from './hr/KpiView';
import { MetasBonosView } from './hr/MetasBonosView';
import { SeguimientoPanel } from './seguimiento/SeguimientoPanel';
import { EvaluacionesView } from './hr/EvaluacionesView';
import { CapacitacionesView } from './hr/CapacitacionesView';
import { BeneficiosView } from './hr/BeneficiosView';
import { SolicitudesPagoRRHHView } from './contabilidad/SolicitudesPagoRRHHView';
import { ConfigNominaView } from './hr/ConfigNominaView';
import { ComisionesView } from './hr/ComisionesView';
import { CurrencyValuationBanner } from './ui/CurrencyValuation';
import { ExportMenu } from './ui/ExportMenu';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { fetchAllReportPages } from '../hooks/useTenantQuery';
import { getNotificationDomainQueryKeys, type NotificationDomainRefreshDetail } from '../services/notification-domain-refresh';
import { generateConfiguredReportSectionsPDF } from '../utils/pdfGenerator';
import { createReportWorkbook } from '../utils/reportWorkbook';
import { buildDatedDownloadFileName } from '../utils/exportFileNames';
import type { PdfDownloadFormat } from '../utils/pdfDownloadFormats';
import { toast } from '../services/toast';

interface RecursosHumanosPageProps {
  activeSubModule?: string;
  isSidebarCollapsed?: boolean;
  onSubModuleChange?: (subModule?: string) => void;
}

const HR_EXPORT_TARGETS: Record<string, { targetKey: string; label: string; permission: string }> = {
  dashboard: { targetKey: 'recursos-humanos.dashboard', label: 'Dashboard de RR. HH.', permission: 'HR_DASHBOARD' },
  empleados: { targetKey: 'recursos-humanos.employees', label: 'Directorio de empleados', permission: 'HR_EMPLOYEES' },
  departamentos: { targetKey: 'recursos-humanos.departments', label: 'Departamentos y cargos', permission: 'HR_EMPLOYEES' },
  asistencia: { targetKey: 'recursos-humanos.attendance', label: 'Asistencia', permission: 'HR_ATTENDANCE' },
  ausencias: { targetKey: 'recursos-humanos.leave', label: 'Vacaciones y ausencias', permission: 'HR_LEAVES' },
  evaluaciones: { targetKey: 'recursos-humanos.performance', label: 'Evaluaciones de desempeño', permission: 'HR_PERFORMANCE' },
  kpi: { targetKey: 'recursos-humanos.kpi', label: 'Indicadores de RR. HH.', permission: 'HR_PERFORMANCE' },
  capacitaciones: { targetKey: 'recursos-humanos.training', label: 'Capacitaciones', permission: 'HR_TRAINING' },
  beneficios: { targetKey: 'recursos-humanos.benefits', label: 'Beneficios', permission: 'HR_BENEFITS' },
};

const exportDate = (value: unknown) => {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('es-NI');
};

const responseRows = (value: any): any[] => Array.isArray(value) ? value : Array.isArray(value?.data) ? value.data : [];

/** Pestañas que cargan sus propios datos: no esperan a la consulta general de Recursos Humanos. */
const SELF_LOADING_TABS = ['comisiones', 'config-nomina', 'ausencias-config', 'seguimiento', 'metas-bonos'];

export function RecursosHumanosPage({ activeSubModule, onSubModuleChange, isSidebarCollapsed}: RecursosHumanosPageProps) {
  const { user, canPerform } = useAuth();
  const canReadHr = canPerform('HR', 'view');
  const queryClient = useQueryClient();
  const hrPaymentRequestPolicy = useHrPaymentRequestIntegrationPolicy();
  const usesInternalHrPaymentWorkflow = hrPaymentRequestPolicy.data?.workflow === 'HR_INTERNAL';

  const hrTabs = useMemo(() => [
    { id: 'dashboard', submodule: 'dashboard-hr', label: 'Dashboard', icon: BarChart3, module: 'HR_DASHBOARD' },
    { id: 'empleados', submodule: 'empleados', label: 'Empleados', icon: Users, module: 'HR_EMPLOYEES' },
    { id: 'departamentos', submodule: 'departamentos', label: 'Departamentos', icon: Building2, module: 'HR_EMPLOYEES' },
    { id: 'nominas', submodule: 'nominas', label: 'Nóminas', icon: DollarSign, module: 'HR_PAYROLL' },
    { id: 'comisiones', submodule: 'comisiones', label: 'Comisiones', icon: BadgePercent, module: 'HR_PAYROLL' },
    { id: 'asistencia', submodule: 'asistencia', label: 'Asistencia', icon: UserCheck, module: 'HR_ATTENDANCE' },
    { id: 'ausencias', submodule: 'ausencias', label: 'Vacaciones', icon: Calendar, module: 'HR_LEAVES' },
    { id: 'ausencias-config', submodule: 'ausencias-config', label: 'Tipos Ausencia', icon: Calendar, module: 'HR_LEAVES' },
    { id: 'evaluaciones', submodule: 'evaluaciones', label: 'Desempeño', icon: Award, module: 'HR_PERFORMANCE' },
    { id: 'kpi', submodule: 'kpi', label: 'KPI', icon: BarChart3, module: 'HR_PERFORMANCE' },
    { id: 'seguimiento', submodule: 'seguimiento', label: 'Seguimiento', icon: Calendar, module: 'HR_PERFORMANCE' },
    { id: 'metas-bonos', submodule: 'metas-bonos', label: 'Metas y bonos', icon: Award, module: 'HR_PERFORMANCE' },
    { id: 'capacitaciones', submodule: 'capacitaciones', label: 'Formación', icon: GraduationCap, module: 'HR_TRAINING' },
    { id: 'beneficios', submodule: 'beneficios', label: 'Beneficios', icon: HandHeart, module: 'HR_BENEFITS' },
    { id: 'config-nomina', submodule: 'config-nomina', label: 'Config', icon: Settings2, module: 'HR_PAYROLL_CONFIG' },
    { id: 'solicitudes-pago-interno', submodule: 'solicitudes-pago-interno', label: 'Solicitudes de pago', icon: ClipboardCheck, module: 'HR_PAYROLL' },
  ], []);
  const visibleHrTabs = useMemo(() => hrTabs.filter((tab) => {
    const isPaymentRequestsTab = tab.id === 'solicitudes-pago-interno';
    const hasRequired = isPaymentRequestsTab
      ? user?.enabledModules?.some((module) => ['HR_PAYROLL', 'HR_TRAINING', 'HR_BENEFITS'].includes(module))
      : user?.enabledModules?.includes(tab.module);
    const hasFallback = user?.enabledModules?.includes('HR');
    const isCommissionsTab = tab.id === 'comisiones';
    const hasCommissionSubscription = !user?.enabledModules || user.enabledModules.some((module) => ['HR', 'HR_PAYROLL', 'HR_COMMISSIONS'].includes(module));
    const hasSubscriptionAccess = isCommissionsTab ? hasCommissionSubscription : (!user?.enabledModules || hasRequired || hasFallback);
    const hasPermission = isPaymentRequestsTab
      ? canPerform('HR_PAYROLL', 'view') || canPerform('HR_TRAINING', 'view') || canPerform('HR_BENEFITS', 'view')
      : isCommissionsTab
        ? canPerform('HR_COMMISSIONS', 'view') || canPerform('HR_COMMISSIONS_CONFIG', 'view')
        : canPerform(tab.module, 'view');
    return hasSubscriptionAccess && hasPermission && (!isPaymentRequestsTab || usesInternalHrPaymentWorkflow);
  }), [canPerform, hrTabs, usesInternalHrPaymentWorkflow, user]);
  
  // Map sidebar submodule IDs to tab values
  const subModuleToTab = useMemo<Record<string, string>>(() => ({
    'dashboard-hr': 'dashboard',
    'empleados': 'empleados',
    'departamentos': 'departamentos',
    'nominas': 'nominas',
    'comisiones': 'comisiones',
    'config-nomina': 'config-nomina',
    'asistencia': 'asistencia',
    'ausencias': 'ausencias',
    'ausencias-config': 'ausencias-config',
    'evaluaciones': 'evaluaciones',
    'kpi': 'kpi',
    'seguimiento': 'seguimiento',
    'metas-bonos': 'metas-bonos',
    'capacitaciones': 'capacitaciones',
    'beneficios': 'beneficios',
    'solicitudes-pago-interno': 'solicitudes-pago-interno',
  }), []);
  
  const [activeTab, setActiveTab] = useState(() => 
    activeSubModule ? (subModuleToTab[activeSubModule] || 'dashboard') : 'dashboard'
  );
  const requestedActiveTab = activeSubModule ? subModuleToTab[activeSubModule] : undefined;
  const requestedTabIsVisible = visibleHrTabs.some((tab) => tab.id === requestedActiveTab);
  const resolvedActiveTab = requestedTabIsVisible
    ? requestedActiveTab!
    : visibleHrTabs.some((tab) => tab.id === activeTab)
      ? activeTab
      : visibleHrTabs[0]?.id || 'dashboard';
  
  // Sync tab when activeSubModule changes from sidebar
  useEffect(() => {
    if (!activeSubModule || !requestedActiveTab || requestedTabIsVisible || hrPaymentRequestPolicy.isLoading) return;
    const fallbackTab = visibleHrTabs[0];
    if (fallbackTab && activeSubModule !== fallbackTab.submodule) onSubModuleChange?.(fallbackTab.submodule);
  }, [activeSubModule, activeTab, hrPaymentRequestPolicy.isLoading, onSubModuleChange, requestedActiveTab, requestedTabIsVisible, subModuleToTab, visibleHrTabs]);

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    
    // Find the reverse mapping to update sidebar
    const subModule = Object.keys(subModuleToTab).find(key => subModuleToTab[key] === value) || value;
    if (onSubModuleChange) {
      onSubModuleChange(subModule);
    }
  };

  const hrQuery = useQuery<Record<string, any>, Error>({
    queryKey: ['hr', resolvedActiveTab],
    queryFn: async ({ signal }): Promise<Record<string, any>> => {
      const reportFilters = { pageSize: 5000, report: true };
      switch (resolvedActiveTab) {
        case 'dashboard': {
          const [stats, departments] = await Promise.all([
            hrService.getDashboardStats(signal),
            hrService.getDepartments(signal),
          ]);
          return { stats, employees: [], departments, leaveRequests: stats.pendingLeavePreview || [], reviews: [] };
        }
        case 'empleados': {
          const [employees, departments, positions] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getEmployees(filters, signal), reportFilters, signal),
            hrService.getDepartments(signal),
            hrService.getPositions(undefined, signal),
          ]);
          return { employees, departments, positions };
        }
        case 'departamentos': {
          const [departments, employees, positions] = await Promise.all([
            hrService.getDepartments(signal),
            fetchAllReportPages((filters) => hrService.getEmployees(filters, signal), reportFilters, signal),
            hrService.getPositions(undefined, signal),
          ]);
          return { departments, employees, positions };
        }
        case 'nominas': {
          const [payrolls, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getPayrolls(filters, signal), reportFilters, signal),
            hrService.getEmployeeLookup(undefined, signal),
          ]);
          return { payrolls, employees };
        }
        case 'comisiones':
          return {};
        case 'asistencia': {
          const [attendance, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getAttendanceRecords(filters, signal), reportFilters, signal),
            fetchAllReportPages((filters) => hrService.getEmployees(filters, signal), reportFilters, signal),
          ]);
          return { attendance, employees };
        }
        case 'ausencias': {
          const [leaveRequests, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getLeaveRequests(filters, signal), reportFilters, signal),
            hrService.getEmployeeLookup(undefined, signal),
          ]);
          return { leaveRequests, employees };
        }
        case 'evaluaciones': {
          const [reviews, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getPerformanceReviews(undefined, signal, filters), reportFilters, signal),
            fetchAllReportPages((filters) => hrService.getEmployees(filters, signal), reportFilters, signal),
          ]);
          return { reviews, employees };
        }
        case 'capacitaciones': {
          const [trainings, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getTrainings(filters, signal), reportFilters, signal),
            hrService.getEmployeeLookup(undefined, signal),
          ]);
          return { trainings, employees };
        }
        case 'beneficios': {
          const [benefits, employees] = await Promise.all([
            fetchAllReportPages((filters) => hrService.getBenefits(filters, signal), reportFilters, signal),
            hrService.getEmployeeLookup(undefined, signal),
          ]);
          return { benefits, employees };
        }
        case 'kpi':
          {
            const [employees, departments] = await Promise.all([
              hrService.getKpiEmployeeLookup(signal),
              hrService.getDepartments(signal),
            ]);
            return { employees, departments };
          }
        default:
          return {};
      }
    },
    enabled: canReadHr && !SELF_LOADING_TABS.includes(resolvedActiveTab),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const list = (value: any) => Array.isArray(value) ? value : (value?.data || []);
  const data = useMemo(() => ({
    employees: list(hrQuery.data?.employees),
    departments: list(hrQuery.data?.departments),
    positions: list(hrQuery.data?.positions),
    payrolls: list(hrQuery.data?.payrolls),
    attendance: list(hrQuery.data?.attendance),
    leaveRequests: list(hrQuery.data?.leaveRequests),
    reviews: list(hrQuery.data?.reviews),
    trainings: list(hrQuery.data?.trainings),
    benefits: list(hrQuery.data?.benefits),
    stats: hrQuery.data?.stats || null,
  }), [hrQuery.data]);
  // Solo se bloquea la pantalla en la primera carga. Si se bloqueara también al refrescar,
  // los formularios abiertos (p. ej. un empleado a medio llenar) se desmontarían y perderían sus datos.
  const loading = !SELF_LOADING_TABS.includes(resolvedActiveTab) && hrQuery.isLoading;
  const queryError = hrQuery.error as any;
  const errorMessage = queryError?.response?.data?.message || queryError?.message || 'No se pudieron cargar los datos de Recursos Humanos.';
  const dashboardStartedAt = useRef<number | null>(null);
  const dashboardLoadSpan = useRef<ReturnType<typeof Sentry.startInactiveSpan> | null>(null);

  useEffect(() => {
    if (resolvedActiveTab !== 'dashboard') return undefined;
    dashboardStartedAt.current = performance.now();
    dashboardLoadSpan.current = Sentry.startInactiveSpan({ op: 'ui.load', name: 'HR dashboard usable' });
    return () => {
      dashboardStartedAt.current = null;
      dashboardLoadSpan.current?.end();
      dashboardLoadSpan.current = null;
    };
  }, [resolvedActiveTab]);

  useEffect(() => {
    if (resolvedActiveTab !== 'dashboard' || dashboardStartedAt.current === null) return;
    if (loading || (!hrQuery.isSuccess && !hrQuery.isError)) return;
    if (hrQuery.isSuccess) {
      performance.measure('novahub.hr.dashboard-ready', {
        start: dashboardStartedAt.current,
        end: performance.now(),
      });
    }
    dashboardLoadSpan.current?.end();
    dashboardLoadSpan.current = null;
    dashboardStartedAt.current = null;
  }, [resolvedActiveTab, loading, hrQuery.isSuccess, hrQuery.isError, hrQuery.dataUpdatedAt]);

  const activeExportTarget = HR_EXPORT_TARGETS[resolvedActiveTab];
  const canExportActiveHr = Boolean(activeExportTarget && canPerform(activeExportTarget.permission, 'export'));

  const loadHrExportData = async (tab: string) => {
    const reportFilters = { pageSize: 5000, report: true, export: true };
    switch (tab) {
      case 'dashboard': {
        const [stats, employees, departments, leaveRequests, reviews] = await Promise.all([
          hrService.getDashboardStats(),
          fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters),
          hrService.getDepartments(),
          fetchAllReportPages((filters) => hrService.getLeaveRequests({ ...filters, status: 'PENDING' }), reportFilters),
          fetchAllReportPages((filters) => hrService.getPerformanceReviews(undefined, undefined, filters), reportFilters),
        ]);
        return { stats, employees, departments, leaveRequests, reviews };
      }
      case 'empleados':
        return { employees: await fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters) };
      case 'departamentos': {
        const [departments, employees, positions] = await Promise.all([
          hrService.getDepartments(),
          fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters),
          hrService.getPositions(),
        ]);
        return { departments, employees, positions };
      }
      case 'asistencia': {
        const [attendance, employees] = await Promise.all([
          fetchAllReportPages((filters) => hrService.getAttendanceRecords(filters), reportFilters),
          fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters),
        ]);
        return { attendance, employees };
      }
      case 'ausencias': {
        const [leaveRequests, employees] = await Promise.all([
          fetchAllReportPages((filters) => hrService.getLeaveRequests(filters), reportFilters),
          hrService.getEmployeeLookup(),
        ]);
        return { leaveRequests, employees };
      }
      case 'evaluaciones': {
        const [reviews, employees] = await Promise.all([
          fetchAllReportPages((filters) => hrService.getPerformanceReviews(undefined, undefined, filters), reportFilters),
          fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters),
        ]);
        return { reviews, employees };
      }
      case 'kpi':
        return {
          employees: await fetchAllReportPages((filters) => hrService.getEmployees(filters), reportFilters),
          departments: await hrService.getDepartments(),
        };
      case 'capacitaciones': {
        const [trainings, employees] = await Promise.all([
          fetchAllReportPages((filters) => hrService.getTrainings(filters), reportFilters),
          hrService.getEmployeeLookup(),
        ]);
        return { trainings, employees };
      }
      case 'beneficios': {
        const [benefits, employees] = await Promise.all([
          fetchAllReportPages((filters) => hrService.getBenefits(filters), reportFilters),
          hrService.getEmployeeLookup(),
        ]);
        return { benefits, employees };
      }
      default:
        return {};
    }
  };

  const buildHrExport = (tab: string, payload: any) => {
    const employees = responseRows(payload.employees);
    const departments = responseRows(payload.departments);
    const positions = responseRows(payload.positions);
    const rowsByTab: Record<string, Array<Record<string, unknown>>> = {
      empleados: employees.map((employee) => ({
        Colaborador: [employee.firstName, employee.lastName].filter(Boolean).join(' ') || employee.name || '—',
        Identificación: employee.identification || employee.taxId || employee.documentNumber || '—',
        Cargo: employee.position?.name || employee.position || '—',
        Departamento: employee.department?.name || employee.department || '—',
        Estado: employee.status || '—',
        Ingreso: exportDate(employee.hireDate),
      })),
      departamentos: departments.map((department) => ({
        Departamento: department.name || department.label || '—',
        Responsable: department.manager?.name || department.managerName || '—',
        Colaboradores: Number((department.employeeCount ?? department._count?.employees ?? employees.filter((employee) => employee.departmentId === department.id).length) || 0),
        Cargos: positions.filter((position) => position.departmentId === department.id).length || '—',
        Estado: department.status || 'Activo',
      })),
      asistencia: responseRows(payload.attendance).map((record) => ({
        Fecha: exportDate(record.date || record.attendanceDate || record.createdAt),
        Colaborador: record.employee?.name || record.employeeName || '—',
        Entrada: record.checkIn || record.clockIn || '—',
        Salida: record.checkOut || record.clockOut || '—',
        Horas: record.hoursWorked ?? record.totalHours ?? '—',
        Estado: record.status || '—',
      })),
      ausencias: responseRows(payload.leaveRequests).map((request) => ({
        Colaborador: request.employee?.name || request.employeeName || '—',
        Tipo: request.leaveType || request.type || '—',
        Inicio: exportDate(request.startDate),
        Fin: exportDate(request.endDate),
        Días: request.days ?? request.totalDays ?? '—',
        Estado: request.status || '—',
      })),
      evaluaciones: responseRows(payload.reviews).map((review) => ({
        Colaborador: review.employee?.name || review.employeeName || '—',
        Período: review.period || exportDate(review.reviewDate || review.createdAt),
        Evaluador: review.reviewer?.name || review.reviewerName || '—',
        Puntuación: review.score ?? review.rating ?? '—',
        Estado: review.status || '—',
      })),
      kpi: employees.map((employee) => ({
        Indicador: 'Colaborador activo',
        Colaborador: [employee.firstName, employee.lastName].filter(Boolean).join(' ') || employee.name || '—',
        Meta: '—',
        Resultado: employee.status || 'Activo',
        Estado: employee.status || '—',
      })),
      capacitaciones: responseRows(payload.trainings).map((training) => ({
        Capacitación: training.name || training.title || '—',
        Colaborador: training.employee?.name || training.employeeName || '—',
        Inicio: exportDate(training.startDate),
        Fin: exportDate(training.endDate),
        Estado: training.status || '—',
        Resultado: training.result || training.score || '—',
      })),
      beneficios: responseRows(payload.benefits).map((benefit) => ({
        Beneficio: benefit.name || benefit.title || '—',
        Colaborador: benefit.employee?.name || benefit.employeeName || '—',
        Valor: benefit.amount ?? benefit.value ?? '—',
        Inicio: exportDate(benefit.startDate),
        Fin: exportDate(benefit.endDate),
        Estado: benefit.status || '—',
      })),
    };
    if (tab === 'dashboard') {
      const stats = payload.stats && typeof payload.stats === 'object' ? payload.stats : {};
      const dashboardRows = Object.entries(stats).map(([key, value]) => ({ Indicador: key, Valor: value as unknown, Detalle: 'Resumen del período' }));
      const employeeRows = rowsByTab.empleados || [];
      return {
        rows: dashboardRows,
        sections: [
          { id: 'hr-dashboard-kpis', title: 'Indicadores', headers: ['Indicador', 'Valor', 'Detalle'], rows: dashboardRows.map((row) => [row.Indicador, row.Valor as any, row.Detalle]) },
          { id: 'hr-dashboard-employees', title: 'Plantilla', headers: ['Colaborador', 'Cargo', 'Departamento', 'Estado'], rows: employeeRows.slice(0, 5000).map((row) => [row.Colaborador, row.Cargo, row.Departamento, row.Estado]) },
        ],
      };
    }
    const rows = rowsByTab[tab] || [];
    const headers = rows.length ? Object.keys(rows[0]) : ['Mensaje'];
    return { rows, sections: [{ id: `hr-${tab}`, title: HR_EXPORT_TARGETS[tab]?.label || 'Reporte de RR. HH.', headers, rows: rows.length ? rows.map((row) => headers.map((header) => row[header] as string | number)) : [['Sin registros para el alcance seleccionado']] }] };
  };

  const exportHr = async (format: 'pdf' | 'xlsx', paperFormat: PdfDownloadFormat = 'letter') => {
    if (!activeExportTarget || !canExportActiveHr) return;
    const toastId = toast.loading(`Preparando ${format === 'pdf' ? 'PDF' : 'Excel'} de ${activeExportTarget.label}…`);
    try {
      const payload = await loadHrExportData(resolvedActiveTab);
      const exportData = buildHrExport(resolvedActiveTab, payload);
      const fileStem = `reporte_rrhh_${resolvedActiveTab}`;
      if (format === 'xlsx') {
        createReportWorkbook({ fileName: buildDatedDownloadFileName([fileStem], 'xlsx'), sheets: [{ name: activeExportTarget.label, rows: exportData.rows }], filters: { Vista: activeExportTarget.label, Alcance: 'Todos los registros autorizados' } });
      } else {
        const stats = payload.stats && typeof payload.stats === 'object' ? payload.stats : {};
        await generateConfiguredReportSectionsPDF({
          targetKey: activeExportTarget.targetKey,
          title: activeExportTarget.label,
          tenantName: user?.tenantName || 'Mi Empresa',
          tenantLogo: user?.sessionBranding?.logo || null,
          sections: exportData.sections,
          format: paperFormat,
          kpis: resolvedActiveTab === 'dashboard' ? Object.entries(stats).slice(0, 6).map(([label, value]) => ({ label, value: String(value ?? '—'), detail: 'Resumen del período' })) : undefined,
          fileName: buildDatedDownloadFileName([fileStem], 'pdf'),
        });
      }
      toast.success(`${format === 'pdf' ? 'PDF' : 'Excel'} exportado correctamente`, { id: toastId });
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'No se pudo generar la exportación', { id: toastId });
    }
  };
  const refreshData = (detail?: NotificationDomainRefreshDetail) => {
    const navigation = detail?.navigation || { module: 'rh', subModule: resolvedActiveTab };
    const tenantKey = String(user?.clientTenantId || '');
    const queryKeys = getNotificationDomainQueryKeys(navigation, tenantKey);
    queryKeys.forEach((queryKey) => {
      void queryClient.invalidateQueries({ queryKey, refetchType: 'active' });
    });
  };

  return (
    <div className="hr-module mx-auto w-full max-w-[1700px] min-w-0 space-y-6 overflow-x-hidden p-4 pb-20 sm:p-6 md:px-10 md:pb-20 md:pt-4">

      <CurrencyValuationBanner />

      {/* Navegación principal compartida con el resto de módulos */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1" data-tour={resolvedActiveTab === 'nominas' ? 'hr-payroll-title' : undefined}>
          <h2 className="nh-module-title" data-tour="hr-page-title">{visibleHrTabs.find((tab) => tab.id === resolvedActiveTab)?.label || 'Recursos humanos'}</h2>
          {resolvedActiveTab === 'nominas' && <HRViewTutorial label="Cómo procesar nómina" targetPrefix="hr-payroll" stepKeys={['title', 'data', 'actions']} copy={{ data: { title: 'Listado de nóminas', description: 'Consulta empleados, períodos, montos, estados y el desglose de cada nómina.' }, actions: { description: 'Filtra, exporta, solicita pagos o genera nóminas de períodos cerrados.' } }} />}
        </div>
        {canExportActiveHr && (
            <ExportMenu
              onPdf={(paperFormat) => void exportHr('pdf', paperFormat)}
              onExcel={() => void exportHr('xlsx')}
              className="shrink-0"
              pdfDescription="Plantilla configurada para esta vista"
              excelDescription="Todos los registros autorizados"
            />
          )}
      </div>

      <Tabs value={resolvedActiveTab} className="w-full" onValueChange={handleTabChange}>
        <div className="mb-4 flex min-w-0 items-center gap-2">
          <ModuleSubnavigation
            items={visibleHrTabs.map((tab) => ({ id: tab.id, label: tab.label, icon: <tab.icon className="size-4" /> }))}
            value={resolvedActiveTab}
            onValueChange={handleTabChange}
            isSidebarCollapsed={isSidebarCollapsed}
            ariaLabel="Navegación de Recursos Humanos"
            className="mb-0 min-w-0 flex-1"
          />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="mt-0 min-h-[600px]"
        >
          {loading ? (
            <div className="flex items-center justify-center h-96">
              <div className="flex flex-col items-center gap-4">
                <div className="relative">
                  <div className="absolute inset-0 bg-gradient-to-r from-primary to-accent blur-xl opacity-50 rounded-full" />
                  <div className="relative size-16 border-4 border-muted border-t-indigo-500 border-r-purple-600 rounded-full animate-spin" />
                </div>
                <p className="text-sm font-bold text-muted-foreground tracking-wide">Cargando datos de RH...</p>
              </div>
            </div>
          ) : hrQuery.isError ? (
            <div className="mx-auto flex min-h-[380px] max-w-2xl items-center justify-center px-4">
              <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
                <AlertTriangle className="size-4" />
                <AlertTitle>No se pudo cargar Recursos Humanos</AlertTitle>
                <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <span>{Array.isArray(errorMessage) ? errorMessage[0] : errorMessage}</span>
                  <Button variant="outline" size="sm" onClick={() => hrQuery.refetch()} className="gap-2">
                    <RefreshCw className="size-3.5" /> Reintentar
                  </Button>
                </AlertDescription>
              </Alert>
            </div>
          ) : (
            <>
              <TabsContent value="dashboard" className="m-0">
                <DashboardHRView
                  stats={data.stats}
                  employees={data.employees}
                  departments={data.departments}
                  leaveRequests={data.leaveRequests}
                  reviews={data.reviews}
                />
              </TabsContent>

              <TabsContent value="empleados" className="m-0">
                <EmpleadosView
                  employees={data.employees}
                  departments={data.departments}
                  positions={data.positions}
                  onRefresh={refreshData}
                  isSidebarCollapsed={isSidebarCollapsed}
                />
              </TabsContent>

              <TabsContent value="departamentos" className="m-0">
                <DepartamentosView
                  departments={data.departments}
                  employees={data.employees}
                  positions={data.positions}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="nominas" className="m-0">
                <PrestacionesSection
                  employees={responseRows(data.employees)}
                  renderNominas={(scopeControl) => (
                    <NominasView
                      payrolls={data.payrolls}
                      employees={data.employees}
                      onRefresh={refreshData}
                      scopeControl={scopeControl}
                    />
                  )}
                />
              </TabsContent>

              <TabsContent value="asistencia" className="m-0">
                <AsistenciaHub
                  attendance={data.attendance}
                  employees={data.employees}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="ausencias" className="m-0">
                <AusenciasHub
                  leaveRequests={data.leaveRequests}
                  employees={data.employees}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="ausencias-config" className="m-0">
                <LeavePolicyCard />
                <AusenciasConfigView onRefresh={refreshData} />
              </TabsContent>

              <TabsContent value="evaluaciones" className="m-0">
                <EvaluacionesView
                  reviews={data.reviews}
                  employees={data.employees}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="kpi" className="m-0">
                <KpiView
                  employees={data.employees}
                  departments={data.departments}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="seguimiento" className="m-0">
                <SeguimientoPanel mode="hr" />
              </TabsContent>

              <TabsContent value="metas-bonos" className="m-0">
                <MetasBonosView />
              </TabsContent>

              <TabsContent value="capacitaciones" className="m-0">
                <CapacitacionesView
                  trainings={data.trainings}
                  employees={data.employees}
                  onRefresh={refreshData}
                />
              </TabsContent>

              <TabsContent value="beneficios" className="m-0">
                <BeneficiosView benefits={data.benefits} employees={data.employees} onRefresh={refreshData} />
              </TabsContent>

              <TabsContent value="solicitudes-pago-interno" className="m-0">
                {usesInternalHrPaymentWorkflow && <SolicitudesPagoRRHHView workflow="HR_INTERNAL" />}
              </TabsContent>

              <TabsContent value="comisiones" className="m-0">
                <ComisionesView />
              </TabsContent>

              <TabsContent value="config-nomina" className="m-0">
                <ConfigNominaView />
              </TabsContent>
            </>
          )}
        </motion.div>
      </Tabs>
    </div>
  );
}
