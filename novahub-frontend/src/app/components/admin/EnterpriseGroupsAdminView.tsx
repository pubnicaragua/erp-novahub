import { formatQuantityNumber } from '../../utils/currency';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { Building2, CalendarClock, ChevronLeft, ChevronRight, Clock3, FileText, GitBranch, HardDrive, LifeBuoy, Link2, Loader2, Plus, Search, UserRound, Users, Warehouse } from 'lucide-react';
import { toast } from '@/app/services/toast';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { asList, useTenantQuery } from '../../hooks/useTenantQuery';
import { enterpriseGroupsService } from '../../services/enterprise-groups.service';
import { getBusinessTypeLabel } from '../../constants/businessTypes';
import { GroupBranchSupportDialog } from './GroupBranchSupportDialog';
import { GroupManagerSupportDialog } from './GroupManagerSupportDialog';
import { EnterpriseGroupSetupView } from './EnterpriseGroupSetupView';
import { TrialExtensionRequestsPanel } from '../suscripciones/TrialExtensionRequestsPanel';
import { PlatformQuotesPanel } from './PlatformQuotesPanel';
import { CopyQuotesToTenantButton } from './CopyQuotesToTenantButton';
import { ModuleQuoteRequestsPanel } from './ModuleQuoteRequestsPanel';
import { BrandLogo } from '../BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { subscriptionsService } from '../../services/subscriptions.service';
import { PlatformSupportAgentsPanel } from './PlatformSupportAgentsPanel';
import { ModuleSubnavigation } from '../ui/ModuleSubnavigation';

const normalizeSearchValue = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();

function formatStorage(value: unknown) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let amount = bytes;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1; }
  return `${amount >= 10 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`;
}

const ENTERPRISE_GROUP_TABS = ['groups', 'legacy', 'requests', 'module-requests', 'quotes', 'support-agents'] as const;
type EnterpriseGroupTab = typeof ENTERPRISE_GROUP_TABS[number];

export function EnterpriseGroupsAdminView({ embedded = false, initialTab, onTabChange, isSidebarCollapsed }: { embedded?: boolean; initialTab?: string; onTabChange?: (tab: string) => void; isSidebarCollapsed?: boolean }) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const quoteOnly = user?.role === 'platform_quote_user';
  const isSuperAdmin = ['SUPER_ADMIN', 'SUPERADMIN'].includes(String(user?.role || '').toUpperCase().replace(/[-\s]/g, '_'));
  const workspaceMode = searchParams.get('egWorkspace');
  const workspaceGroupId = searchParams.get('egGroupId') || undefined;
  const workspace = workspaceMode === 'create'
    ? { mode: 'create' as const }
    : workspaceMode === 'edit' && workspaceGroupId
      ? { mode: 'edit' as const, groupId: workspaceGroupId }
      : null;
  const setWorkspace = (next: { mode: 'create' | 'edit'; groupId?: string } | null) => {
    const params = new URLSearchParams(searchParams);
    if (next) {
      params.set('egWorkspace', next.mode);
      if (next.groupId) params.set('egGroupId', next.groupId);
      else params.delete('egGroupId');
      if (next.mode === 'create') {
        params.set('egStep', 'identity');
        params.delete('egTab');
      } else {
        params.set('egStep', 'identity');
        params.set('egTab', 'identity');
      }
      params.delete('egBranchId');
    } else {
      for (const key of ['egWorkspace', 'egGroupId', 'egStep', 'egTab', 'egBranchId']) params.delete(key);
    }
    setSearchParams(params, { replace: !next });
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [groupsPage, setGroupsPage] = useState(1);
  const resolvedInitialTab: EnterpriseGroupTab = quoteOnly
    ? 'quotes'
    : (ENTERPRISE_GROUP_TABS.find((tab) => tab === initialTab
      && (tab !== 'support-agents' || isSuperAdmin)) || 'groups');
  const activeTab = resolvedInitialTab;
  const handleTabChange = (tab: EnterpriseGroupTab) => {
    onTabChange?.(tab);
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchTerm(searchTerm.trim());
      setGroupsPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);
  const includeGroupOptions = activeTab === 'quotes';
  const query = useTenantQuery(
    ['platform-enterprise-groups', debouncedSearchTerm, groupsPage, includeGroupOptions],
    (signal) => enterpriseGroupsService.getPlatformGroups({ search: debouncedSearchTerm || undefined, page: groupsPage, pageSize: 12, includeOptions: includeGroupOptions, includeMetrics: false }, signal),
    { placeholderData: keepPreviousData, enabled: !quoteOnly },
  );
  const legacyQuery = useTenantQuery(['platform-enterprise-groups-legacy-users'], (signal) => enterpriseGroupsService.getPlatformLegacyUsers(signal), { enabled: activeTab === 'legacy' });
  const moduleQuoteCountQuery = useTenantQuery(['platform-module-quote-requests-count'], (signal) => subscriptionsService.getModuleQuoteRequests(undefined, signal), { enabled: isSuperAdmin, refetchInterval: 15000 });
  const moduleQuotePendingCount = asList(moduleQuoteCountQuery.data).filter((request: any) => request.status === 'PENDING' || request.status === 'IN_REVIEW').length;
  const data = query.data;
  const summaryQuery = useTenantQuery(
    ['platform-enterprise-groups-summary'],
    (signal) => enterpriseGroupsService.getPlatformSummary(signal),
    { enabled: Boolean(data) },
  );
  const totalGroupUsers = (data?.groups || []).reduce((total: number, group: any) => total + Number(group.userCount || 0), 0);
  const filteredGroups = useMemo(() => {
    return data?.groups || [];
  }, [data?.groups]);
  const extendLegacyTrial = async (tenantId: string) => {
    try {
      await enterpriseGroupsService.extendPlatformLegacyTrial(tenantId, 7);
      toast.success('Trial extendido 7 días');
      await legacyQuery.refetch();
    } catch (error: any) {
      toast.error(error?.message || 'No se pudo extender el trial');
    }
  };
  if (workspace) {
    const selectedGroup = workspace.groupId ? data?.groups?.find((group: any) => group.id === workspace.groupId) : undefined;
    return <EnterpriseGroupSetupView mode={workspace.mode} initialGroup={selectedGroup || (workspace.groupId ? { id: workspace.groupId } : undefined)} onBack={() => setWorkspace(null)} onChanged={() => query.refetch()} />;
  }
  const content = (
    <section className="space-y-6">
      <div className="flex min-w-0 justify-end">
        <div className="flex flex-wrap gap-2 md:justify-end">
          <Badge variant="outline" className="rounded-md px-3 py-1 text-xs">
            {formatQuantityNumber(data?.pagination?.total || 0)} grupos · {data?.unassignedBranches?.length || 0} pendientes
          </Badge>
          <Badge variant="outline" className="rounded-md px-3 py-1 text-xs">
            Métrica global en Master Console
          </Badge>
          <Badge variant="outline" className="gap-1.5 rounded-md px-3 py-1 text-xs"><Users className="size-3.5 text-primary" /> {summaryQuery.data?.totalGroupUsers ?? data?.totalGroupUsers ?? totalGroupUsers} usuarios</Badge>
          <Badge variant="outline" className="gap-1.5 rounded-md px-3 py-1 text-xs"><HardDrive className="size-3.5 text-primary" /> {formatStorage(summaryQuery.data?.storageBytes ?? data?.storageBytes)} · {summaryQuery.data?.storageObjects ?? data?.storageObjects ?? 0} archivos</Badge>
        </div>
      </div>

      <ModuleSubnavigation
        items={([
          ['groups', 'Grupos actuales', Building2],
          ['legacy', 'Usuarios heredados', UserRound],
          ['requests', 'Solicitudes de trial', Clock3],
          ['module-requests', moduleQuotePendingCount > 0 ? `Cotizar módulos (${moduleQuotePendingCount})` : 'Cotizar módulos', FileText],
          ['quotes', 'Cotizaciones', FileText],
          ['support-agents', 'Agentes de soporte', LifeBuoy],
        ] as const)
          .filter(([tab]) => !quoteOnly && (tab !== 'module-requests' || isSuperAdmin) && (tab !== 'support-agents' || isSuperAdmin) || quoteOnly && tab === 'quotes')
          .map(([id, label, Icon]) => ({ id, label, icon: <Icon className="size-4" /> }))}
        value={activeTab}
        onValueChange={(tab) => handleTabChange(tab as EnterpriseGroupTab)}
        isSidebarCollapsed={isSidebarCollapsed}
        ariaLabel="Navegación de Grupos y Cotizaciones"
      />

      {activeTab === 'groups' ? <>
      <Card className="rounded-3xl border-primary/20 bg-primary/[0.03] shadow-sm">
        <CardContent className="space-y-6 p-6 sm:p-7">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
            <label className="text-xs font-bold text-muted-foreground">
              Crear un grupo empresarial
              <p className="mt-2 text-sm font-normal text-muted-foreground">Se abrirá el flujo avanzado para capturar Manager, rubros, almacenes y sucursales.</p>
            </label>
            <div className="flex items-end justify-end lg:col-span-2">
              <Button className="h-11 rounded-xl px-5" onClick={() => setWorkspace({ mode: 'create' })}>
                <Plus className="mr-2 size-4" /> Iniciar configuración
              </Button>
            </div>
          </div>

          <p className="rounded-2xl border border-dashed border-primary/30 bg-primary/[0.04] p-4 text-xs font-medium text-muted-foreground">
            Después de crear el grupo, la primera y las siguientes sucursales se registran desde su propia tarjeta. Así ninguna sucursal queda creada fuera de un grupo.
          </p>
        </CardContent>
      </Card>

      <div className="relative max-w-2xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Buscar grupo empresarial, rubro o sucursal…"
          aria-label="Buscar grupo empresarial"
          className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </div>

      {query.isPending && !data ? (
        <div className="flex min-h-48 items-center justify-center rounded-3xl border border-border/60 bg-card/60 text-sm text-muted-foreground"><Loader2 className="mr-2 size-5 animate-spin text-primary" /> Cargando grupos empresariales…</div>
      ) : query.isError ? (
        <div className="rounded-3xl border border-destructive/30 bg-destructive/5 p-10 text-center text-sm text-destructive">No se pudieron cargar los grupos empresariales. {query.error?.message || 'Intenta nuevamente.'}</div>
      ) : (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
            {filteredGroups.map((group: any) => (
              <GroupCard
                key={group.id}
                group={group}
                onOpenWorkspace={() => setWorkspace({ mode: 'edit', groupId: group.id })}
                onChanged={() => query.refetch()}
              />
            ))}
            {!filteredGroups.length && <div className="rounded-3xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground xl:col-span-2">No se encontraron grupos con ese criterio.</div>}
          </div>
          {(data?.pagination?.totalPages || 1) > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card/60 p-3 text-xs text-muted-foreground">
              <span>Página {data?.pagination?.page || groupsPage} de {data?.pagination?.totalPages || 1} · {formatQuantityNumber(data?.pagination?.total || 0)} grupos</span>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={groupsPage <= 1 || query.isFetching} onClick={() => setGroupsPage((current) => Math.max(1, current - 1))}>
                  <ChevronLeft className="mr-1 size-4" /> Anterior
                </Button>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={groupsPage >= (data?.pagination?.totalPages || 1) || query.isFetching} onClick={() => setGroupsPage((current) => current + 1)}>
                  Siguiente <ChevronRight className="ml-1 size-4" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {!!data?.unassignedBranches?.length && (
        <Card className="rounded-3xl border-dashed border-amber-500/40 shadow-sm">
          <CardHeader className="p-6 pb-3">
            <CardTitle className="flex items-center gap-2 text-base font-black uppercase">
              <Link2 className="size-5 text-amber-500" /> Sucursales pendientes de clasificar
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 p-6 pt-3">
            {data.unassignedBranches.map((branch: any) => (
              <Badge key={branch.id} variant="outline" className="flex items-center gap-2 px-3 py-2">
                <BrandLogo src={branch.logo} alt={`Logo de ${branch.name}`} kind="branch" className="size-6 rounded-lg bg-muted/50 ring-0" />
                {branch.name}
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}
      </> : activeTab === 'legacy' ? (
        <LegacyUsersPanel data={legacyQuery.data} loading={legacyQuery.isLoading} onExtend={extendLegacyTrial} />
      ) : activeTab === 'requests' ? (
        <TrialExtensionRequestsPanel />
      ) : activeTab === 'module-requests' ? (
        <ModuleQuoteRequestsPanel onOpenQuotes={() => handleTabChange('quotes')} />
      ) : activeTab === 'support-agents' ? (
        <PlatformSupportAgentsPanel />
      ) : (
        <PlatformQuotesPanel groups={data?.groupOptions?.length ? data.groupOptions : data?.groups || []} extraActions={<CopyQuotesToTenantButton />} />
      )}
    </section>
  );

  if (embedded) return content;

  return (
    <div className="master-console-module min-w-0 max-w-full overflow-x-hidden bg-background">
      <div className="mx-auto min-h-[calc(100vh-5rem)] w-full max-w-[1700px] min-w-0 p-4 sm:p-6 md:px-10 md:pb-10 md:pt-4">
        {content}
      </div>
    </div>
  );
}

function LegacyUsersPanel({ data, loading, onExtend }: { data?: { cutoff: string; totalUsers: number; totalTenants: number; tenants: any[] }; loading: boolean; onExtend: (tenantId: string) => Promise<void> }) {
  const [term, setTerm] = useState('');
  const tenants = useMemo(() => {
    const normalized = normalizeSearchValue(term);
    return (Array.isArray(data?.tenants) ? data.tenants : []).filter((tenant: any) => {
      const haystack = [
        tenant?.name,
        tenant?.slug,
        tenant?.enterpriseGroup?.name,
        ...(Array.isArray(tenant?.users) ? tenant.users : []).flatMap((user: any) => [user?.name, user?.email]),
      ].map((value) => String(value ?? '')).join(' ').toLocaleLowerCase();
      return !normalized || haystack.includes(normalized);
    });
  }, [data, term]);
  return (
    <Card className="rounded-3xl border-border/60 shadow-sm">
      <CardHeader className="gap-4 p-6 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div><CardTitle className="flex items-center gap-2 text-lg font-black uppercase"><UserRound className="size-5 text-primary" /> Usuarios de configuración anterior</CardTitle><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Empresas y usuarios creados antes de la jerarquía de grupos. El trial se extiende a nivel de empresa para conservar el acceso de toda la sucursal.</p></div>
        <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar empresa o usuario…" className="h-10 w-full rounded-xl border border-border bg-background pl-10 pr-3 text-sm outline-none focus:border-primary" /></div>
      </CardHeader>
      <CardContent className="space-y-4 p-6 pt-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline"><Users className="mr-1 size-3" /> {data?.totalUsers || 0} usuarios</Badge><Badge variant="outline"><Building2 className="mr-1 size-3" /> {data?.totalTenants || 0} empresas</Badge>{data?.cutoff && <span>Antes de {new Date(data.cutoff).toLocaleDateString('es-NI')}</span>}</div>
        {loading ? <div className="flex justify-center py-12"><Loader2 className="size-6 animate-spin text-primary" /></div> : !tenants.length ? <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">No se encontraron usuarios heredados.</div> : <div className="grid gap-4 xl:grid-cols-2">{tenants.map((tenant: any) => <div key={tenant.id} className="rounded-2xl border border-border/60 bg-muted/[0.08] p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-black">{tenant.name}</p><p className="break-words text-xs text-muted-foreground">{tenant.enterpriseGroup?.name || 'Sin grupo visible'} · {tenant.slug}</p></div><Button size="sm" className="shrink-0 rounded-lg" onClick={() => onExtend(tenant.id)}><CalendarClock className="mr-1.5 size-4" /> +7 días</Button></div><div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground"><Badge variant={tenant.isActive ? 'outline' : 'destructive'}>{tenant.isActive ? 'Activa' : 'Inactiva'}</Badge><span>Vence: {tenant.expiresAt ? new Date(tenant.expiresAt).toLocaleDateString('es-NI') : 'Sin fecha'}</span></div><div className="mt-3 space-y-2 border-t border-border/50 pt-3">{(tenant.users || []).map((user: any) => <div key={user.id} className="flex min-w-0 flex-col gap-1 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-3"><div className="min-w-0"><p className="break-words font-semibold">{user.name}</p><p className="break-all text-muted-foreground">{user.email}</p></div><span className="shrink-0 text-muted-foreground">{user.isActive ? 'Activo' : 'Inactivo'}</span></div>)}</div></div>)}</div>}
      </CardContent>
    </Card>
  );
}

function GroupCard({ group, onOpenWorkspace, onChanged }: { group: any; onOpenWorkspace: () => void; onChanged: () => void }) {
  const units = group.businessUnits || [];
  const warehouses = (group.warehouses || []).filter(
    (warehouse: any) => warehouse.scopeType === 'BUSINESS_UNIT' && !warehouse.clientTenantId,
  );
  const branches = Array.isArray(group.branches) ? group.branches : [];
  return (
    <Card className="rounded-3xl border-border/60 bg-card/60 shadow-sm transition-shadow hover:shadow-md">
      <CardHeader className="p-6 pb-4">
        <div className="flex min-w-0 items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle className="flex min-w-0 items-center gap-3 text-lg font-black">
              <BrandLogo src={group.logo} alt={`Logo de ${group.name}`} className="size-12 rounded-xl bg-primary/10" imageClassName="rounded-xl" />
              <span className="truncate">{group.name}</span>
            </CardTitle>
            <p className="mt-2 truncate text-xs text-muted-foreground">Catálogo por rubro · inventario compartido dentro del rubro</p>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2"><GroupManagerSupportDialog group={group} onChanged={onChanged} /><Button className="rounded-xl" onClick={onOpenWorkspace}><GitBranch className="mr-2 size-4" /> Configurar</Button></div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-6 pt-0">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric icon={Building2} label="Sucursales" value={group.branchCount} />
          <Metric icon={Users} label="Usuarios" value={group.userCount} />
          <Metric icon={GitBranch} label="Rubros" value={units.length} />
          <Metric icon={Warehouse} label="Almacenes" value={warehouses.length} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-border/60 bg-muted/15 p-4"><p className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground"><GitBranch className="size-4 text-primary" /> Rubros</p><div className="space-y-2">{units.slice(0, 4).map((unit: any) => <div key={unit.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-semibold">{unit.name}</span><Badge variant="outline" className="shrink-0 text-[10px]">{branches.filter((branch: any) => branch.businessUnitId === unit.id).length} suc.</Badge></div>)}{!units.length && <p className="text-xs text-muted-foreground">Configura los rubros desde el flujo avanzado.</p>}{units.length > 4 && <p className="text-xs text-primary">+{units.length - 4} rubros más</p>}</div></div>
          <div className="rounded-2xl border border-border/60 bg-muted/15 p-4"><p className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground"><Warehouse className="size-4 text-primary" /> Almacenes corporativos</p><div className="space-y-2">{warehouses.slice(0, 4).map((warehouse: any) => <div key={warehouse.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-semibold">{warehouse.name}</span><span className="shrink-0 text-[10px] text-muted-foreground">{units.find((unit: any) => unit.id === warehouse.businessUnitId)?.name || 'Rubro pendiente'}</span></div>)}{!warehouses.length && <p className="text-xs text-muted-foreground">Aún no hay almacenes fuera de las sucursales.</p>}{warehouses.length > 4 && <p className="text-xs text-primary">+{warehouses.length - 4} almacenes más</p>}</div></div>
        </div>
        <div className="space-y-2"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Sucursales y soporte</p>{branches.slice(0, 5).map((branch: any) => <div key={branch.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 items-center gap-3"><BrandLogo src={branch.logo} alt={`Logo de ${branch.name}`} kind="branch" className="size-9 shrink-0 rounded-xl bg-primary/10" imageClassName="rounded-xl" /><div className="min-w-0"><p className="break-words font-semibold">{branch.name}</p><p className="break-words text-[10px] uppercase tracking-widest text-muted-foreground">{units.find((unit: any) => unit.id === branch.businessUnitId)?.name || getBusinessTypeLabel(branch.industry, branch.subIndustry)} · {branch._count?.users || 0} usuarios</p></div></div><GroupBranchSupportDialog branch={branch} onChanged={onChanged} initialTab="users" triggerLabel="Ver usuarios" /></div>)}{!branches.length && <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Este grupo todavía no tiene sucursales.</p>}{branches.length > 5 && <p className="text-xs text-primary">+{branches.length - 5} sucursales más. Abre Configurar para verlas.</p>}</div>
      </CardContent>
    </Card>
  );
}

function Metric({ icon: Icon, label, value }: { icon: typeof Building2; label: string; value?: number }) {
  return (
    <div className="rounded-2xl bg-muted/30 p-4 text-center">
      <Icon className="mx-auto mb-2 size-4 text-primary" />
      <p className="text-lg font-black">{value || 0}</p>
      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">{label}</p>
    </div>
  );
}
