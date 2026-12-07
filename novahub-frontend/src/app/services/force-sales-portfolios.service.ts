import { api } from './api';

export type PortfolioCustomer = {
  assignmentId: string;
  assignmentStatus: 'ACTIVE' | 'TRANSFERRED' | 'PORTFOLIO_CLOSED';
  assignedAt: string;
  endedAt?: string | null;
  mapPointId?: string | null;
  mapPoint?: {
    id: string;
    name?: string | null;
    address?: string | null;
    phone?: string | null;
    category?: string | null;
  } | null;
  hasMapLocation?: boolean;
  customer: {
    id: string;
    code?: string | null;
    name: string;
    companyName?: string | null;
    contactName?: string | null;
    contacts?: Array<{ name?: string | null }>;
    address?: string | null;
    city?: string | null;
    department?: string | null;
    phone?: string | null;
    status?: string;
    balance?: number | string;
    balanceDue?: number | string;
    customerBalanceStatus?: 'ACTIVE' | 'OVERDUE' | 'MATURED' | null;
  };
};

export type ForceSalesPortfolio = {
  id: string;
  name: string;
  status: 'ACTIVE' | 'CLOSED';
  assignedTo: { id: string; name: string } | null;
  createdBy: { id: string; name: string } | null;
  sourceFileName?: string | null;
  createdAt: string;
  closedAt?: string | null;
  memberCount: number;
  customers: PortfolioCustomer[];
};

export type ForceSalesRouteSummary = {
  id: string;
  name: string;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
  portfolioId?: string | null;
  scheduledFor?: string | null;
  occurrenceDate?: string | null;
  dailyScheduleId?: string | null;
  cancellationReason?: string | null;
  assignedToId?: string | null;
  pendingPortfolioCustomers?: Array<{ id: string; code?: string | null; name: string }>;
  stops?: Array<{ id?: string; prospectId: string; status?: string }>;
};

export type ForceSalesPortfolioImportResult = {
  total: number;
  created: number;
  skipped: number;
  errors: string[];
  warnings: string[];
  idempotentReplay?: boolean;
  portfolios?: Array<{ id: string; name: string; assignedToId: string | null; assignedToName: string | null; memberCount: number }>;
};

export type AvailablePortfolioCustomer = {
  id: string;
  code: string;
  name: string;
  companyName?: string | null;
  contactName?: string | null;
  contacts?: Array<{ name?: string | null }>;
  taxId?: string | null;
  ruc?: string | null;
  address?: string | null;
  city?: string | null;
};

export type AvailablePortfolioCustomersPage = {
  items: AvailablePortfolioCustomer[];
  total: number;
  skip: number;
  take: number;
};

export type PortfolioCustomerCandidate = AvailablePortfolioCustomer & {
  assignmentState: 'FREE' | 'CURRENT' | 'OTHER_ACTIVE_PORTFOLIO';
  assignedPortfolio?: { id: string; name: string; assignedTo: { id: string; name: string } | null } | null;
};

export type PortfolioCustomerCandidatesPage = {
  items: PortfolioCustomerCandidate[];
  total: number;
  skip: number;
  take: number;
};

export type UnlinkedForceSalesProspect = {
  id: string;
  name: string;
  address?: string | null;
  lat: number;
  lng: number;
  assignedToId?: string | null;
};

export type PortfolioLocationRequest = {
  requestId?: string;
  portfolioId: string;
  routeId?: string;
  customerId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  initialPoint?: PortfolioPointDetails;
  locationMode: 'gps' | 'map';
};

export type PortfolioPointDetails = {
  name: string;
  address: string;
  phone: string;
  category: string;
};

export const forceSalesPortfoliosService = {
  list: (includeHistory = true) => api.get<ForceSalesPortfolio[]>('/force-sales/portfolios', { params: { includeHistory } }),
  routes: () => api.get<ForceSalesRouteSummary[]>('/force-sales/routes'),
  assignees: () => api.get<Array<{ id: string; name: string; activeRouteCount: number }>>('/force-sales/assignees'),
  availableCustomers: (search = '', skip = 0, take = 50) => api.get<AvailablePortfolioCustomersPage>('/force-sales/portfolios/available-customers', { params: { search, skip, take } }),
  customerCandidates: (portfolioId: string, search = '', skip = 0, take = 50) => api.get<PortfolioCustomerCandidatesPage>(
    `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/customer-candidates`, { params: { search, skip, take } },
  ),
  addCustomer: (portfolioId: string, customerId: string, routeId?: string | null) => api.post(
    `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/customers`,
    { customerId, ...(routeId ? { routeId } : {}) },
  ),
  create: (data: { name: string; assignedToId: string; customerIds: string[] }) => api.post<{ id: string; name: string; status: 'ACTIVE'; assignedToId: string; createdAt: string; memberCount: number }>('/force-sales/portfolios', data),
  rename: (portfolioId: string, name: string) => api.patch<{ id: string; name: string }>(`/force-sales/portfolios/${encodeURIComponent(portfolioId)}`, { name }),
  unlinkedProspects: () => api.get<UnlinkedForceSalesProspect[]>('/force-sales/portfolios/unlinked-prospects'),
  import: (data: {
    rows: Array<Record<string, unknown>>;
    sourceFileName: string;
    batchId: string;
    portfolioName: string;
    portfolioNamesByAssignee: Record<string, string>;
    openingBalanceCurrency: 'NIO' | 'USD';
    openingBalanceDate: string;
  }) => api.post<ForceSalesPortfolioImportResult>('/force-sales/portfolios/import', data),
  close: (portfolioId: string) => api.post(`/force-sales/portfolios/${encodeURIComponent(portfolioId)}/close`, {}),
  transfer: (customerId: string, portfolioId: string, routeId?: string | null) => api.post(
    `/force-sales/portfolios/customers/${encodeURIComponent(customerId)}/transfer`,
    { portfolioId, ...(routeId ? { routeId } : {}) },
  ),
  linkToProspect: (portfolioId: string, customerId: string, prospectId: string, routeId?: string) => api.post(
    `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/customers/${encodeURIComponent(customerId)}/link`,
    { prospectId, ...(routeId ? { routeId } : {}) },
  ),
  addLocatedCustomerToRoute: (portfolioId: string, customerId: string, routeId: string) => api.post<{ routeId: string; added: boolean }>(
    `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/customers/${encodeURIComponent(customerId)}/route`,
    { routeId },
  ),
  refreshRoute: (portfolioId: string, routeId: string) => api.post<{ routeId: string; added: number; pendingLocation: number; skipped: Array<{ name: string; reason: string }> }>(
    `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/route`,
    { routeId },
  ),
  saveLocation: (portfolioId: string, customerId: string, location: { lat: number; lng: number; source: 'gps' | 'map' }, details: PortfolioPointDetails, routeId?: string) => {
    const { source, ...coordinates } = location;
    return api.post<{ id: string; customerId: string; lat: number; lng: number; routeUpdated: boolean }>(
      `/force-sales/portfolios/${encodeURIComponent(portfolioId)}/customers/${encodeURIComponent(customerId)}/location`,
      { ...coordinates, ...details, locationSource: source, ...(routeId ? { routeId } : {}) },
    );
  },
};
