import { api, apiRequest } from './api';
import type { SalesSellerCommissionDetails, SalesSellerPayout, SalesSellerSale } from './sales-sellers.service';

type HrGetOptions = { params?: Record<string, any>; signal?: AbortSignal };
const withSignal = (params?: Record<string, any>, signal?: AbortSignal): HrGetOptions => ({ params, signal });

export const hrService = {
  // ===== DEPARTMENTS =====
  getDepartments: (signal?: AbortSignal, type?: 'HR' | 'ACCESS') => api.get('/hr/departments', withSignal(type ? { type } : undefined, signal)),
  getDepartmentLookup: (signal?: AbortSignal, type?: 'HR' | 'ACCESS') => api.get('/hr/lookups/departments', withSignal(type ? { type } : undefined, signal)),
  getDepartmentHeadCandidates: (signal?: AbortSignal) => api.get('/hr/department-head-candidates', withSignal(undefined, signal)),
  getDepartment: (id: string, signal?: AbortSignal) => api.get(`/hr/departments/${id}`, withSignal(undefined, signal)),
  getCommissionConfiguration: (signal?: AbortSignal) => api.get('/hr/commissions/configuration', withSignal(undefined, signal)),
  getCommissionSellerLookup: (signal?: AbortSignal) => api.get<Array<{ id: string; employeeNumber: string; name: string; firstName: string; lastName: string; salesIncentiveMode?: 'BOTH' | 'COMMISSIONS_ONLY' | 'BONUSES_ONLY' }>>('/hr/commissions/incentives/employees', withSignal(undefined, signal)),
  setEmployeeSalesIncentiveMode: (employeeId: string, incentiveMode: 'BOTH' | 'COMMISSIONS_ONLY' | 'BONUSES_ONLY') => api.patch(`/hr/commissions/incentives/employees/${employeeId}/mode`, { incentiveMode }),
  getEmployeeSellerSales: (employeeId: string, from?: string, to?: string, signal?: AbortSignal) => api.get<SalesSellerSale[]>(`/hr/commissions/incentives/employees/${employeeId}/sales`, withSignal({ from, to }, signal)),
  getCommissionPayoutIntegrationPolicy: (signal?: AbortSignal) => api.get<{ financeEnabled: boolean; accountingEnabled: boolean }>('/hr/commissions/incentives/payment-policy', withSignal(undefined, signal)),
  getEmployeeSellerGoals: (employeeId?: string, signal?: AbortSignal) => api.get<any[]>('/hr/commissions/incentives/goals', withSignal(employeeId ? { employeeId } : undefined, signal)),
  createEmployeeSellerGoal: (data: Record<string, unknown>) => api.post('/hr/commissions/incentives/goals', data),
  evaluateEmployeeSellerGoals: () => api.post<{ evaluated: number; awardsCreated: number }>('/hr/commissions/incentives/goals/evaluate', {}),
  approveEmployeeSellerGoalAward: (id: string, approve: boolean) => api.post(`/hr/commissions/incentives/goals/awards/${id}/approve`, { approve }),
  setEmployeeSellerGoalAwardPayroll: (id: string, payrollRequested: boolean) => api.patch(`/hr/commissions/incentives/goals/awards/${id}/payroll`, { payrollRequested }),
  getEmployeeSellerPayable: (employeeId?: string, signal?: AbortSignal) => api.get<{ commissions: any[]; awards: any[]; adjustments?: any[] }>('/hr/commissions/incentives/payable', withSignal(employeeId ? { employeeId } : undefined, signal)),
  getEmployeeSellerPayouts: (employeeId?: string, signal?: AbortSignal) => api.get<SalesSellerPayout[]>('/hr/commissions/incentives/payouts', withSignal(employeeId ? { employeeId } : undefined, signal)),
  getEmployeeSellerCommissions: (employeeId?: string, signal?: AbortSignal) => api.get<any[]>('/hr/commissions/incentives/commissions', withSignal(employeeId ? { employeeId } : undefined, signal)),
  getEmployeeSellerCommissionDetails: (commissionId: string, signal?: AbortSignal) => api.get<SalesSellerCommissionDetails>(`/hr/commissions/incentives/commissions/${commissionId}/details`, withSignal(undefined, signal)),
  payEmployeeSellerIncentives: (data: { sellerEmployeeId: string; commissionIds: string[]; awardIds: string[]; currency: string; method: string; reference?: string; paidAt?: string; bankAccountId?: string; exchangeRate?: number }) => api.post('/hr/commissions/incentives/payouts', data),
  reverseEmployeeSellerPayout: (id: string, reason: string) => api.post(`/hr/commissions/incentives/payouts/${id}/reverse`, { reason }),
  saveCommissionConfiguration: (data: { scope: 'GLOBAL' | 'SELLER'; sellerEmployeeId?: string | null; currency: 'NIO' | 'USD'; calculationBasis?: 'PER_SALE' | 'MONTHLY_TOTAL'; rules: Array<{ minAmount: number; maxAmount: number | null; rate: number }> }) =>
    api.put('/hr/commissions/configuration', data),
  resetCommissionConfiguration: (data: { scope: 'GLOBAL' | 'SELLER'; sellerEmployeeId?: string | null }) =>
    api.post('/hr/commissions/configuration/reset', data),
  createDepartment: (data: any) => api.post('/hr/departments', data),
  updateDepartment: (id: string, data: any) => api.patch(`/hr/departments/${id}`, data),
  deactivateDepartment: (id: string) => api.delete(`/hr/departments/${id}`),
  deleteDepartment: (id: string) => api.delete(`/hr/departments/${id}`),

  // ===== POSITIONS =====
  getPositions: (departmentId?: string, signal?: AbortSignal) => api.get('/hr/positions', withSignal({ departmentId }, signal)),
  getPositionLookup: (departmentId?: string, signal?: AbortSignal) => api.get('/hr/lookups/positions', withSignal({ departmentId }, signal)),
  getPosition: (id: string, signal?: AbortSignal) => api.get(`/hr/positions/${id}`, withSignal(undefined, signal)),
  createPosition: (data: any) => api.post('/hr/positions', data),
  updatePosition: (id: string, data: any) => api.patch(`/hr/positions/${id}`, data),
  deactivatePosition: (id: string) => api.delete(`/hr/positions/${id}`),
  deletePosition: (id: string) => api.delete(`/hr/positions/${id}`),

  // ===== EMPLOYEES =====
  getEmployees: (filters?: any, signal?: AbortSignal) => api.get('/hr/employees', withSignal(filters, signal)),
  getEmployeeLookup: (search?: string, signal?: AbortSignal) => api.get<Array<{
    id: string;
    firstName: string;
    lastName: string;
    payFrequency?: string;
    email?: string;
    phone?: string;
    employeeNumber?: string;
    department?: { id: string; name: string };
    position?: { id: string; title: string };
    user?: { id: string };
  }>>('/hr/lookups/employees', withSignal(search ? { search } : undefined, signal)),
  getEmployee: (id: string, signal?: AbortSignal) => api.get(`/hr/employees/${id}`, withSignal(undefined, signal)),
  getEmployeeHistory: (id: string, signal?: AbortSignal) => api.get(`/hr/employees/${id}/history`, withSignal(undefined, signal)),
  createEmployee: (data: any) => api.post('/hr/employees', data),
  updateEmployee: (id: string, data: any) => api.patch(`/hr/employees/${id}`, data),
  updateEmployeeDepartments: (id: string, departmentIds: string[], primaryDepartmentId?: string | null) =>
    api.put(`/hr/employees/${id}/departments`, { departmentIds, primaryDepartmentId }),
  deleteEmployee: (id: string) => api.delete(`/hr/employees/${id}`),
  bulkImportEmployees: (employees: any[]) => api.post('/hr/employees/bulk-import', { employees }),
  exportEmployees: (signal?: AbortSignal) => api.get('/hr/employees/export', withSignal(undefined, signal)),

  // ===== PAYROLL =====
  getPayrolls: (filters?: any, signal?: AbortSignal) => api.get('/hr/payroll', withSignal(filters, signal)),
  getPayrollPaymentDetails: (id: string, signal?: AbortSignal) => api.get(`/hr/payroll/${id}/payment-details`, withSignal(undefined, signal)),
  createPayroll: (data: any) => api.post('/hr/payroll', data),
  updatePayroll: (id: string, data: any) => api.patch(`/hr/payroll/${id}`, data),
  recalculatePayroll: (id: string, data?: { includeCommissions?: boolean }) => api.post(`/hr/payroll/${id}/recalculate`, data || {}),
  confirmPayroll: (id: string, data: { conceptsToPay: string[]; includeCommissions: boolean }) => api.post(`/hr/payroll/${id}/confirm`, data),
  reopenPayroll: (id: string) => api.post(`/hr/payroll/${id}/reopen`, {}),
  bulkProcessPayroll: (data: any) => api.post('/hr/payroll/bulk-process', data),
  registerHistoricalPayrolls: (data: { from: string; to: string; employeeIds?: string[]; paymentReference?: string; paymentDate?: string; periodSalary?: number }) => api.post('/hr/payroll/historical', data),
  updateHistoricalPayrollPayment: (id: string, data: { paymentReference?: string; paymentDate?: string }) => api.patch(`/hr/payroll/${id}/historical-payment`, data),
  calculatePayroll: (data: any) => api.post('/hr/payroll/calculate', data),
  getPendingPayrollPeriods: (from: string, to: string, signal?: AbortSignal) => api.get('/hr/payroll/pending-periods', withSignal({ from, to }, signal)),
  getEmployeePayrollObligation: (employeeId: string, signal?: AbortSignal) => api.get(`/hr/employees/${employeeId}/payroll-obligation`, withSignal(undefined, signal)),
  getPayrollPeriods: (signal?: AbortSignal) => api.get('/hr/payroll/periods', withSignal(undefined, signal)),
  getPayrollObligationSummary: (signal?: AbortSignal) => api.get('/hr/payroll/concept-balances/summary', withSignal(undefined, signal)),
  createPayrollOpeningBalances: (data: any) => api.post('/hr/payroll/concept-balances/opening', data),
  getPayrollReports: (period?: string, signal?: AbortSignal) => api.get('/hr/payroll/reports', withSignal({ period }, signal)),
  getCommissionReport: (filters?: any, signal?: AbortSignal) => api.get('/hr/reports/commissions', withSignal(filters, signal)),
  updatePayrollStatus: (id: string, status: string) => api.patch(`/hr/payroll/${id}/status`, { status }),
  deletePayroll: (id: string) => api.delete(`/hr/payroll/${id}`),
  bulkDeletePayroll: (ids: string[]) => apiRequest('/hr/payroll/bulk-delete', { method: 'DELETE', body: { ids } }),

  // ===== SOLICITUDES DE PAGO RR. HH. / CONTABILIDAD =====
  getPaymentRequestIntegrationPolicy: () => api.get<{ accountingEnabled: boolean; workflow: 'ACCOUNTING' | 'HR_INTERNAL'; routes: Record<string, any> }>('/hr/integration-policy'),
  getPaymentRequests: (filters?: any, signal?: AbortSignal) => api.get('/hr/payment-requests', withSignal(filters, signal)),
  getInternalPaymentRequests: (filters?: any, signal?: AbortSignal) => api.get('/hr/payment-requests/internal', withSignal(filters, signal)),
  createPaymentRequest: (data: any) => api.post('/hr/payment-requests', data),
  approvePaymentRequest: (id: string) => api.post(`/hr/payment-requests/${id}/approve`, {}),
  rejectPaymentRequest: (id: string, reason?: string) => api.post(`/hr/payment-requests/${id}/reject`, { reason }),
  payPaymentRequest: (id: string, payments: any[], currency?: string, conceptAllocations?: Array<{ allocationId: string; amountBase: number }>) => api.post(`/hr/payment-requests/${id}/pay`, { payments, ...(currency ? { currency } : {}), ...(conceptAllocations ? { conceptAllocations } : {}) }),
  approveInternalPaymentRequest: (id: string) => api.post(`/hr/payment-requests/${id}/internal/approve`, {}),
  rejectInternalPaymentRequest: (id: string, reason?: string) => api.post(`/hr/payment-requests/${id}/internal/reject`, { reason }),
  payInternalPaymentRequest: (id: string, payments: any[], currency?: string, conceptAllocations?: Array<{ allocationId: string; amountBase: number }>) => api.post(`/hr/payment-requests/${id}/internal/pay`, { payments, ...(currency ? { currency } : {}), ...(conceptAllocations ? { conceptAllocations } : {}) }),

  // ===== ATTENDANCE =====
  clockIn: (data: any) => api.post('/hr/attendance/clock-in', data),
  clockOut: (data: any) => api.post('/hr/attendance/clock-out', data),
  createAttendance: (data: any) => api.post('/hr/attendance', data),
  bulkCreateAttendance: (data: any[]) => api.post('/hr/attendance/bulk-import', data),
  getAttendanceRecords: (filters?: any, signal?: AbortSignal) => api.get('/hr/attendance/records', withSignal(filters, signal)),
  getAttendanceReports: (month?: string, signal?: AbortSignal) => api.get('/hr/attendance/reports', withSignal({ month }, signal)),

  // ===== LEAVE REQUESTS =====
  getLeaveRequests: (filters?: any, signal?: AbortSignal) => api.get('/hr/leave/requests', withSignal(filters, signal)),
  createLeaveRequest: (data: any) => api.post('/hr/leave/requests', data),
  updateLeaveRequest: (id: string, data: any) => api.patch(`/hr/leave/requests/${id}`, data),
  deleteLeaveRequest: (id: string) => api.delete(`/hr/leave/requests/${id}`),
  approveLeaveRequest: (id: string, approvedBy: string) => api.put(`/hr/leave/requests/${id}/approve`, { approvedBy }),
  rejectLeaveRequest: (id: string, rejectionReason: string) => api.put(`/hr/leave/requests/${id}/reject`, { rejectionReason }),

  // ===== PERFORMANCE REVIEWS =====
  getPerformanceReviews: (employeeId?: string, signal?: AbortSignal, filters?: any) => api.get('/hr/performance/reviews', withSignal({ employeeId, ...filters }, signal)),
  getPerformanceReview: (id: string, signal?: AbortSignal) => api.get(`/hr/performance/reviews/${id}`, withSignal(undefined, signal)),
  createPerformanceReview: (data: any) => api.post('/hr/performance/reviews', data),
  updatePerformanceReview: (id: string, data: any) => api.patch(`/hr/performance/reviews/${id}`, data),
  getPerformanceMetrics: (signal?: AbortSignal) => api.get('/hr/performance/metrics', withSignal(undefined, signal)),
  checkPerformanceAbsence: (employeeId: string, start: string, end: string, signal?: AbortSignal) =>
    api.get('/hr/performance/absence-check', withSignal({ employeeId, start, end }, signal)),

  // ===== TRAINING =====
  getTrainings: (statusOrFilters?: string | any, signal?: AbortSignal) => api.get('/hr/training', withSignal(typeof statusOrFilters === 'object' ? statusOrFilters : { status: statusOrFilters }, signal)),
  getTraining: (id: string, signal?: AbortSignal) => api.get(`/hr/training/${id}`, withSignal(undefined, signal)),
  createTraining: (data: any) => api.idempotentPost('/hr/training', data),
  updateTraining: (id: string, data: any) => api.patch(`/hr/training/${id}`, data),
  enrollEmployee: (data: any) => api.post('/hr/training/enroll', data),
  completeTraining: (trainingId: string, employeeId: string, data: any) => 
    api.put(`/hr/training/${trainingId}/complete/${employeeId}`, data),

  // ===== BENEFITS =====
  getBenefits: (filters?: any, signal?: AbortSignal) => api.get('/hr/benefits', withSignal(filters, signal)),
  createBenefit: (data: any) => api.idempotentPost('/hr/benefits', data),
  updateBenefit: (id: string, data: any) => api.idempotentPatch(`/hr/benefits/${id}`, data),
  deactivateBenefit: (id: string) => api.delete(`/hr/benefits/${id}`),
  deleteBenefit: (id: string) => api.delete(`/hr/benefits/${id}`),
  assignBenefit: (data: any) => api.post('/hr/benefits/assign', data),

  // ===== DOCUMENTS =====
  getDocuments: (employeeId?: string, signal?: AbortSignal, filters?: any) => api.get('/hr/documents', withSignal({ employeeId, ...filters }, signal)),
  createDocument: (data: any) => api.post('/hr/documents', data),
  deleteDocument: (id: string) => api.delete(`/hr/documents/${id}`),

  // ===== ANALYTICS =====
  getDashboardStats: (signal?: AbortSignal) => api.get('/hr/dashboard/stats', withSignal(undefined, signal)),
  getHeadcountAnalytics: (signal?: AbortSignal) => api.get('/hr/analytics/headcount', withSignal(undefined, signal)),
  getTurnoverRate: (signal?: AbortSignal) => api.get('/hr/analytics/turnover', withSignal(undefined, signal)),

  // ===== PAYROLL CONFIG =====
  getPayrollConfigs: (signal?: AbortSignal) => api.get('/hr/payroll-config', withSignal(undefined, signal)),
  getActivePayrollConfig: (signal?: AbortSignal) => api.get('/hr/payroll-config/active', withSignal(undefined, signal)),
  resetPayrollConfig: () => api.post('/hr/payroll-config/reset', {}),
  createPayrollConfig: (data: any) => api.post('/hr/payroll-config', data),
  updatePayrollConfig: (id: string, data: any) => api.patch(`/hr/payroll-config/${id}`, data),

  // ─── EMPLOYEE AUTHORIZATION ──────────────────────────────────────────
  submitEmployee: (id: string) => api.post(`/hr/employees/${id}/submit`, {}),
  approveEmployee: (id: string) => api.post(`/hr/employees/${id}/approve`, {}),
  rejectEmployee: (id: string, reason: string) => api.post(`/hr/employees/${id}/reject`, { reason }),
  getEmployeeChangeLog: (id: string, signal?: AbortSignal) => api.get(`/hr/employees/${id}/changelog`, withSignal(undefined, signal)),

  // ─── AGUINALDO ───────────────────────────────────────────────────────
  getAguinaldo: (asOf?: string, signal?: AbortSignal) => api.get('/hr/aguinaldo', withSignal({ asOf }, signal)),
  getAguinaldoSchedule: (year: number, signal?: AbortSignal) => api.get('/hr/aguinaldo/schedule', withSignal({ year }, signal)),
  saveAguinaldoSchedule: (data: { year: number; payDate: string; notes?: string | null }) => api.put('/hr/aguinaldo/schedule', data),
  getPayrollProjection: (params: { months: number; from?: string }, signal?: AbortSignal) => api.get('/hr/payroll-projection', withSignal(params, signal)),
  getEmployeeSettlement: (employeeId: string, params: Record<string, string | undefined>, signal?: AbortSignal) => api.get(`/hr/employees/${employeeId}/settlement`, withSignal(params, signal)),

  // ─── VACATION BALANCE ────────────────────────────────────────────────
  getVacationBalance: (employeeId: string, year?: number, signal?: AbortSignal) => api.get(`/hr/vacation-balance/${employeeId}`, withSignal({ year }, signal)),
  getVacationBalances: (year?: number, signal?: AbortSignal) => api.get('/hr/vacation-balance', withSignal({ year }, signal)),
  recalcVacationBalance: (employeeId: string, year?: number) => api.post(`/hr/vacation-balance/${employeeId}/recalc?year=${year ?? new Date().getFullYear()}`, {}),

  // ─── ABSENCE TYPE ────────────────────────────────────────────────────
  createAbsenceType: (data: any) => api.post('/hr/absence-types', data),
  getAbsenceTypes: (signal?: AbortSignal) => api.get('/hr/absence-types', withSignal(undefined, signal)),
  updateAbsenceType: (id: string, data: any) => api.patch(`/hr/absence-types/${id}`, data),

  // ─── KPI ─────────────────────────────────────────────────────────────
  createKpiDefinition: (data: any) => api.post('/hr/kpi-definitions', data),
  getKpiDefinitions: (assignToType?: string, signal?: AbortSignal) => api.get('/hr/kpi-definitions', withSignal({ assignToType }, signal)),
  getKpiEmployeeLookup: (signal?: AbortSignal) => api.get<Array<{ id: string; firstName: string; lastName: string }>>('/hr/kpi-employees', withSignal(undefined, signal)),
  updateKpiDefinition: (id: string, data: any) => api.patch(`/hr/kpi-definitions/${id}`, data),
  createKpiResult: (data: any) => api.post('/hr/kpi-results', data),
  getKpiResultsSummary: (signal?: AbortSignal) => api.get<{
    total: number;
    withTarget: number;
    averageCompliance: number | null;
    atRisk: number;
  }>('/hr/kpi-results/summary', withSignal(undefined, signal)),
  getKpiResults: (employeeId?: string, kpiDefinitionId?: string, signal?: AbortSignal, filters: Record<string, any> = {}) => api.get('/hr/kpi-results', withSignal({ ...filters, employeeId, kpiDefinitionId }, signal)),
};

export interface CashOutlookEvent { date: string; kind: 'PAYROLL' | 'PAYROLL_PROJECTED' | 'RECURRING' | 'SUPPLIER' | 'RECEIVABLE'; direction: 'IN' | 'OUT'; label: string; amount: number; overdue?: boolean; balanceAfter: number }
export interface CashOutlook {
  currency: string; windowDays: number; today: string; until: string; status: 'COVERED' | 'TIGHT' | 'SHORT';
  cash: number; runRate: number; collectedLast30Days: number; outflow: number; inflowDue: number; minBalance: number; gap: number;
  shortfall: { date: string; amount: number } | null; receivablesOverdue: number; overdueOutflow: number;
  breakdown: { payroll: number; recurring: number; suppliers: number }; nextPayroll: { date: string; amount: number } | null; timeline: CashOutlookEvent[];
}
export const getCashOutlook = (days: number, signal?: AbortSignal) => api.get<CashOutlook>('/hr/cash-outlook', { params: { days }, signal });
