import { LocateFixed, MapPin, Minimize2, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { creditNotesService, customerLoansService } from '../services/ventas.service';
import { subscribeToNotificationEvents } from '../services/notifications.service';
import { canAccessModuleView } from '../utils/moduleViewAccess';
import { ForceSalesNavigation } from './force-sales/ForceSalesNavigation';
import { ForceSalesPortfoliosView } from './force-sales/ForceSalesPortfoliosView';
import { forceSalesPortfoliosService, type PortfolioLocationRequest, type PortfolioPointDetails } from '../services/force-sales-portfolios.service';
import { ForceSalesMapHeader } from './force-sales/ForceSalesMapHeader';
import { ForceSalesCustomerLinkDialog, type ForceSalesCustomerOption } from './force-sales/ForceSalesCustomerLinkDialog';
import { CustomerCreditPaymentDialog, type CustomerPaymentTarget } from './ventas/CustomerCreditPaymentDialog';
import { CustomerGeneralBalancePaymentDialog, type CustomerGeneralBalancePaymentTarget } from './ventas/CustomerGeneralBalancePaymentDialog';
import { useForceSalesFrameBridge } from './force-sales/useForceSalesFrameBridge';
import { buildForceSalesMapUrl } from './force-sales/forceSalesMapUrl';
import {
  enabledModesFromConfig,
  FORCE_SALES_MODE_LABELS,
  FORCE_SALES_MODE_MODULES,
  FORCE_SALES_MODE_PERMISSIONS,
  modeStorageKey,
  parseForceSalesSummary,
  resolveActiveMode,
  type ForceSalesModeConfig,
  type ForceSalesSummary,
  type ForceSalesView,
} from './force-sales/forceSalesModes';
import isotipoUrl from '../../assets/branding/novahub-isotipo.png';
import { toast } from '@/app/services/toast';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

const mapUrl = `${import.meta.env.BASE_URL}maps/diseñoui_mapas_freelancers.html`;

type PortfolioLocationDraft = {
  lat: number;
  lng: number;
  source: 'gps' | 'map';
  accuracy?: number;
};

function forceSalesErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object') {
    const value = error as { response?: { data?: { message?: unknown } }; message?: unknown };
    const message = value.response?.data?.message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.map(String).join(' · ');
    if (typeof value.message === 'string') return value.message;
  }
  return fallback;
}

interface ForceSalesMapConfig extends ForceSalesModeConfig {
  mapProvider?: string;
  mapSearchMode?: string;
  mapTileUrl?: string | null;
  mapGeocoderUrl?: string | null;
}

function readStoredMode(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function EmptyMapState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div role="status" className="max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <h2 className="nh-section-title text-foreground">{title}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

export function FuerzaComercialPage({ activeSubModule, onSubModuleChange, isSidebarCollapsed }: { activeSubModule?: string; onSubModuleChange?: (value: string) => void; isSidebarCollapsed?: boolean }) {
  const { user, hasAccess, canPerform } = useAuth();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const mapSectionRef = useRef<HTMLElement>(null);
  const routeImportInputRef = useRef<HTMLInputElement>(null);
  const pendingProspectTargetRef = useRef<string | null>(null);
  const pendingRouteTargetRef = useRef<string | null>(null);
  const pendingPortfolioLocationRef = useRef<PortfolioLocationRequest | null>(null);
  const portfolioLocationRequestSequenceRef = useRef(0);
  const portfolioLocationSaveInFlightRef = useRef(false);
  const pendingPortfolioRouteRef = useRef<{ portfolioId: string; portfolioName: string; assignedToId: string | null; prospectIds: string[] } | null>(null);
  const pendingPortfolioOpenRouteRef = useRef<{ routeId: string; start: boolean } | null>(null);
  const pendingPortfolioRouteRefreshRef = useRef<string | null>(null);
  const mapFrameReadyRef = useRef(false);
  const streamStatusRef = useRef<'connected' | 'reconnecting'>('reconnecting');
  const searchQueryRef = useRef('');
  const [previousSubModule, setPreviousSubModule] = useState(activeSubModule);
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [mapFrameError, setMapFrameError] = useState(false);
  const [mapFrameLoadVersion, setMapFrameLoadVersion] = useState(0);
  const [customerLinkPoint, setCustomerLinkPoint] = useState<{ id: string; name: string; address: string; phone: string } | null>(null);
  const [customerPaymentTarget, setCustomerPaymentTarget] = useState<CustomerPaymentTarget | null>(null);
  const [paymentProspectId, setPaymentProspectId] = useState<string | null>(null);
  const [generalBalancePaymentTarget, setGeneralBalancePaymentTarget] = useState<CustomerGeneralBalancePaymentTarget | null>(null);
  const [portfolioLocationDraft, setPortfolioLocationDraft] = useState<PortfolioLocationDraft | null>(null);
  const [portfolioLocationTarget, setPortfolioLocationTarget] = useState<PortfolioLocationRequest | null>(null);
  const [portfolioPointDetails, setPortfolioPointDetails] = useState<PortfolioPointDetails>({ name: '', address: '', phone: '', category: 'Cliente' });
  const [savingPortfolioLocation, setSavingPortfolioLocation] = useState(false);
  const [summary, setSummary] = useState<ForceSalesSummary | null>(null);
  if (previousSubModule !== activeSubModule) {
    setPreviousSubModule(activeSubModule);
    setMapFullscreen(false);
  }
  const [mapConfig, setMapConfig] = useState<ForceSalesMapConfig | null>(null);
  const isSuperAdmin = user?.role === 'superadmin';
  const normalizedRole = String(user?.role || '').toUpperCase();
  const normalizedUserType = String(user?.userType || '').toUpperCase();
  const canAssignTeam = isSuperAdmin || ['SUPER_ADMIN', 'SUPERADMIN', 'PLATFORM_ADMIN', 'PARTNER', 'ADMIN', 'MANAGER'].includes(normalizedRole) || normalizedUserType === 'ADMIN' || Boolean(user?.isTenantAdmin) || Boolean(user?.managerCanEdit);
  const canAssignProspectOwner = canPerform('FORCE_SALES', 'assignProspect');
  const canLinkCustomer = canPerform('FORCE_SALES', 'updateProspect') && canPerform('SALES_CLIENTS', 'read');
  const isAuthorizedUser = Boolean(user) && hasAccess('fuerza-comercial');
  const apiBase = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://backenderpnh.onrender.com/api' : 'http://localhost:3000/api');
  const googleMapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const googleMapsMapId = String(import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || '').trim() || 'DEMO_MAP_ID';
  const googleMapsCleanMapId = String(import.meta.env.VITE_GOOGLE_MAPS_CLEAN_MAP_ID || '').trim();
  const tenantLogo = user?.clientTenant?.logo || user?.sessionBranding?.logo || isotipoUrl;
  const view: ForceSalesView = activeSubModule === 'fuerza-comercial-kanban' ? 'kanban' : activeSubModule === 'fuerza-comercial-historial' ? 'history' : 'map';
  const workflowActions = [
    'importProspects', 'updateProspect', 'changeStage', 'registerVisit', 'discardProspect', 'delete', 'assignProspect',
    'attachEvidence', 'manageConsent', 'send', 'createRoute', 'editRoute', 'assignRoute', 'changeRouteStatus',
    'completeRouteStop', 'updatePresence', 'hidePresence', 'configureLocation',
  ] as const;
  const workflowPermissions = Object.fromEntries(workflowActions.map((action) => [action, canPerform('FORCE_SALES', action)]));

  // Modos del mapa: los activa el super admin por empresa (o sucursal) y cada rol puede permitirlos o no.
  const enabledModes = useMemo(() => enabledModesFromConfig(mapConfig), [mapConfig]);
  const moduleAccessPolicies = user?.moduleAccessPolicies;
  const allowedModes = enabledModes.filter((mode) => {
    const permission = FORCE_SALES_MODE_PERMISSIONS[mode];
    const moduleId = FORCE_SALES_MODE_MODULES[mode];
    const roleAllows = !permission || canPerform('FORCE_SALES', permission as Parameters<typeof canPerform>[1]);
    return roleAllows && (!moduleId || canAccessModuleView(moduleAccessPolicies, moduleId));
  });
  const allowedModesKey = allowedModes.join(',');
  const storageKey = modeStorageKey(user?.clientTenantId, user?.id);
  const [storedMode, setStoredMode] = useState<string | null>(() => readStoredMode(storageKey));
  const activeMode = resolveActiveMode(allowedModes, storedMode, view);
  const activeModeRef = useRef(activeMode);
  useEffect(() => { activeModeRef.current = activeMode; }, [activeMode]);

  const sendToMap = useCallback((type: string, detail: Record<string, unknown> = {}) => {
    iframeRef.current?.contentWindow?.postMessage({ source: 'novahub-force-sales', type, ...detail }, window.location.origin);
  }, []);

  const refreshPortfolioRouteOnMap = useCallback((routeId: string) => {
    const normalizedRouteId = String(routeId || '').trim();
    if (!normalizedRouteId) return;
    pendingPortfolioRouteRefreshRef.current = normalizedRouteId;
    if (!mapFrameReadyRef.current) return;
    sendToMap('force-sales-refresh', { event: { resource: 'route', entityId: normalizedRouteId } });
    pendingPortfolioRouteRefreshRef.current = null;
  }, [sendToMap]);

  useEffect(() => {
    mapFrameReadyRef.current = false;
  }, [activeSubModule, activeMode, mapFrameLoadVersion]);

  const sendPendingPortfolioLocationToMap = useCallback(() => {
    const pendingLocation = pendingPortfolioLocationRef.current;
    if (!pendingLocation) return;
    sendToMap('force-sales-start-portfolio-location', {
      requestId: pendingLocation.requestId,
      portfolioId: pendingLocation.portfolioId,
      customerId: pendingLocation.customerId,
      customerName: pendingLocation.customerName,
      customerAddress: pendingLocation.customerAddress,
      customerPhone: pendingLocation.customerPhone,
      pointName: pendingLocation.initialPoint?.name || pendingLocation.customerName,
      pointAddress: pendingLocation.initialPoint?.address || pendingLocation.customerAddress,
      pointPhone: pendingLocation.initialPoint?.phone || pendingLocation.customerPhone,
      pointCategory: pendingLocation.initialPoint?.category || 'Cliente',
      locationMode: pendingLocation.locationMode,
    });
  }, [sendToMap]);

  const changeMode = useCallback((mode: string) => {
    setStoredMode(mode);
    setSummary(null);
    searchQueryRef.current = '';
    try { window.localStorage.setItem(storageKey, mode); } catch { /* El modo elegido solo es una comodidad por navegador. */ }
  }, [storageKey]);

  useEffect(() => {
    let cancelled = false;
    if (!isAuthorizedUser) return undefined;
    void api.get<ForceSalesMapConfig>('/force-sales/config').then((configuration) => {
      if (!cancelled) setMapConfig(configuration || {});
    }).catch(() => {
      if (!cancelled) setMapConfig({});
    });
    return () => { cancelled = true; };
  }, [isAuthorizedUser, user?.clientTenantId]);

  useEffect(() => {
    if (!isAuthorizedUser || !user?.id || !user?.clientTenantId) return undefined;
    const unsubscribe = subscribeToNotificationEvents(
      `${user.clientTenantId}:${user.id}`,
      event => {
        if (event.type !== 'force-sales-invalidated' || event.clientTenantId !== user.clientTenantId) return;
        sendToMap('force-sales-refresh', { event });
      },
      status => {
        streamStatusRef.current = status;
        sendToMap('force-sales-stream-status', { status });
      },
    );
    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail || {};
      if (!['fuerza-comercial', 'force-sales'].includes(String(detail.module || '').toLowerCase())) return;
      const routeId = String(detail.routeId || '').trim();
      if (routeId) {
        pendingRouteTargetRef.current = routeId;
        sendToMap('force-sales-focus-route', { routeId });
        return;
      }
      const targetId = String(detail.targetId || detail.entityId || '').trim();
      if (!targetId) return;
      pendingProspectTargetRef.current = targetId;
      sendToMap('force-sales-focus-prospect', { targetId });
    };
    window.addEventListener('navigate-module', onNavigate);
    return () => {
      unsubscribe();
      window.removeEventListener('navigate-module', onNavigate);
    };
  }, [isAuthorizedUser, user?.id, user?.clientTenantId, sendToMap]);

  const mapProvider = String(mapConfig?.mapProvider || 'GOOGLE').toUpperCase();
  const mapSearchMode = String(mapConfig?.mapSearchMode || 'EXTERNAL').toUpperCase();
  const mapSrc = activeMode ? buildForceSalesMapUrl({
    mapUrl,
    apiBase,
    logo: tenantLogo,
    view,
    userId: user?.id || '',
    tenantId: user?.clientTenantId || '',
    platformAdmin: isSuperAdmin,
    canAssignTeam,
    canAssignProspectOwner,
    canLinkCustomer,
    canViewCustomerSummary: canPerform('SALES_CLIENTS', 'read'),
    canPayCustomerContracts: canPerform('SALES_CREDIT_NOTES', 'pay'),
    canPayCustomerGeneralBalance: canPerform('SALES_PAYMENTS', 'pay'),
    canOperateAssignedRoutes: canPerform('FORCE_SALES', 'view'),
    permissions: workflowPermissions,
    mapId: googleMapsMapId,
    cleanMapId: googleMapsCleanMapId,
    mapProvider,
    mapSearchMode,
    mapTileUrl: mapConfig?.mapTileUrl,
    mapGeocoderUrl: mapConfig?.mapGeocoderUrl,
    mapsKey: googleMapsKey,
    mode: activeMode,
    modes: allowedModes,
    layerDefaults: mapConfig?.modeLayers?.[activeMode] ?? null,
  }) : '';

  useForceSalesFrameBridge({
    frameRef: iframeRef,
    sectionRef: mapSectionRef,
    userName: user?.name || '',
    refreshKey: `${activeSubModule || ''}|${mapSrc}|${mapFullscreen}|${mapFrameLoadVersion}`,
    streamStatusRef,
    pendingProspectTargetRef,
    pendingRouteTargetRef,
    onFrameError: setMapFrameError,
    onFrameReady: () => {
      mapFrameReadyRef.current = true;
      if (searchQueryRef.current) sendToMap('force-sales-search', { query: searchQueryRef.current });
      sendPendingPortfolioLocationToMap();
      const pendingPortfolioRoute = pendingPortfolioRouteRef.current;
      if (pendingPortfolioRoute) {
        sendToMap('force-sales-start-portfolio-route', pendingPortfolioRoute);
        pendingPortfolioRouteRef.current = null;
      }
      const pendingPortfolioOpenRoute = pendingPortfolioOpenRouteRef.current;
      if (pendingPortfolioOpenRoute) {
        sendToMap('force-sales-open-route', pendingPortfolioOpenRoute);
        pendingPortfolioOpenRouteRef.current = null;
      }
      const pendingRouteRefreshId = pendingPortfolioRouteRefreshRef.current;
      if (pendingRouteRefreshId) {
        sendToMap('force-sales-refresh', { event: { resource: 'route', entityId: pendingRouteRefreshId } });
        pendingPortfolioRouteRefreshRef.current = null;
      }
    },
  });

  const savePortfolioLocation = useCallback(async (
    location: PortfolioLocationDraft,
    pointDetails: PortfolioPointDetails,
    showFormOnFailure = false,
  ) => {
    const target = pendingPortfolioLocationRef.current;
    if (!target || portfolioLocationSaveInFlightRef.current) return;
    const details = {
      name: pointDetails.name.trim(),
      address: pointDetails.address.trim(),
      phone: pointDetails.phone.trim(),
      category: pointDetails.category.trim(),
    };
    if (!details.name) {
      toast.error('Escribe el nombre del punto antes de guardarlo.');
      setPortfolioPointDetails(details);
      setPortfolioLocationDraft(location);
      return;
    }
    const requestId = target.requestId;
    portfolioLocationSaveInFlightRef.current = true;
    setSavingPortfolioLocation(true);
    try {
      const result = await forceSalesPortfoliosService.saveLocation(
        target.portfolioId,
        target.customerId,
        { lat: location.lat, lng: location.lng, source: location.source },
        details,
        target.routeId,
      );
      const isCurrentRequest = pendingPortfolioLocationRef.current?.requestId === requestId;
      sendToMap('force-sales-refresh');
      if (isCurrentRequest) {
        pendingPortfolioLocationRef.current = null;
        setPortfolioLocationDraft(null);
        setPortfolioLocationTarget(null);
        sendToMap('force-sales-finish-portfolio-location');
        sendToMap('force-sales-focus-prospect', { targetId: result.id });
      }
      toast.success(result.routeUpdated
        ? `${target.customerName} se agregó a la ruta como parada pendiente.`
        : `Ubicación guardada para ${target.customerName}.`);
    } catch (error: unknown) {
      toast.error(forceSalesErrorMessage(error, 'No se pudo guardar la ubicación.'));
      if (showFormOnFailure && pendingPortfolioLocationRef.current?.requestId === requestId) {
        setPortfolioPointDetails(details);
        setPortfolioLocationDraft(location);
      }
    } finally {
      portfolioLocationSaveInFlightRef.current = false;
      setSavingPortfolioLocation(false);
    }
  }, [sendToMap]);

  useEffect(() => {
    const onMapMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== window.location.origin) return;
      if (event.data?.source !== 'novahub-force-sales') return;
      if (event.data?.type === 'force-sales-map-ready') {
        sendPendingPortfolioLocationToMap();
        return;
      }
      if (event.data?.type === 'force-sales-open-customer-link') {
        const pointId = String(event.data.pointId || '').trim();
        if (!canLinkCustomer || !pointId) return;
        const point = (event.data.point || {}) as Record<string, unknown>;
        setCustomerLinkPoint({ id: pointId, name: String(point.name || ''), address: String(point.address || ''), phone: String(point.phone || '') });
      }
      if (event.data?.type === 'force-sales-portfolio-location-picked') {
        const pendingLocation = pendingPortfolioLocationRef.current;
        if (!pendingLocation) return;
        if (String(event.data.requestId || '') !== String(pendingLocation.requestId || '')
          || String(event.data.portfolioId || '') !== pendingLocation.portfolioId
          || String(event.data.customerId || '') !== pendingLocation.customerId) return;
        if (portfolioLocationSaveInFlightRef.current) {
          toast.error('Espera a que termine el guardado antes de elegir otra ubicación.');
          return;
        }
        const lat = Number(event.data.lat);
        const lng = Number(event.data.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          toast.error('El mapa devolvió una ubicación inválida.');
          return;
        }
        const accuracy = Number(event.data.accuracy);
        const location: PortfolioLocationDraft = {
          lat,
          lng,
          source: event.data.locationSource === 'gps' ? 'gps' : 'map',
          ...(Number.isFinite(accuracy) && accuracy > 0 ? { accuracy } : {}),
        };
        setPortfolioLocationDraft(location);
      }
      if (event.data?.type === 'force-sales-open-payment') {
        const recordId = String(event.data.recordId || '').trim();
        const kind = String(event.data.kind || '').toUpperCase();
        const prospectId = String(event.data.prospectId || '').trim();
        if (!recordId || !canPerform('SALES_CREDIT_NOTES', 'pay')) return;
        if (kind === 'CUSTOMER_LOAN' && !canPerform('SALES_CUSTOMER_LOANS', 'view')) return;
        if (!['CUSTOMER_LOAN', 'CREDIT_NOTE'].includes(kind)) return;
        const fetchRecord = kind === 'CUSTOMER_LOAN'
          ? customerLoansService.getById(recordId)
          : creditNotesService.getById(recordId);
        void fetchRecord.then((record) => {
          setCustomerPaymentTarget({
            id: String(record.id || recordId),
            kind: kind as CustomerPaymentTarget['kind'],
            number: record.number || record.invoice?.number,
            total: record.total,
            balance: record.invoice?.balance ?? record.balance,
            amountPaid: record.invoice?.amountPaid ?? record.amountPaid,
            currency: record.currency || record.invoice?.currency,
            exchangeRate: record.exchangeRate || record.invoice?.exchangeRate,
            customerId: record.customerId,
            customer: record.customer || { name: String(event.data.customerName || 'Cliente') },
            invoice: record.invoice,
            planEnabled: Boolean(record.planEnabled),
            nextInstallment: record.nextInstallment,
          });
          setPaymentProspectId(prospectId || null);
        }).catch((error: unknown) => toast.error(forceSalesErrorMessage(error, 'No se pudo abrir el contrato para pago.')));
      }
      if (event.data?.type === 'force-sales-open-general-balance-payment') {
        const prospectId = String(event.data.prospectId || '').trim();
        const requestedCurrency = String(event.data.currency || '').trim().toUpperCase();
        if (!prospectId || !canPerform('SALES_CLIENTS', 'read') || !canPerform('SALES_PAYMENTS', 'pay')) return;
        void api.get<{
          linked: boolean;
          customer?: { id: string; name?: string };
          openingBalances?: Array<{ currency: string; balance: number | string; exchangeRate: number | string }>;
          generalBalances?: Array<{ currency: string; balance: number | string; exchangeRate?: number | string }>;
        }>(`/force-sales/prospects/${encodeURIComponent(prospectId)}/customer-summary`).then((summary) => {
          if (!summary?.linked || !summary.customer?.id) throw new Error('El punto ya no está vinculado a un cliente de Ventas.');
          const balancesToPay = summary.generalBalances?.length ? summary.generalBalances : summary.openingBalances || [];
          const openingBalance = balancesToPay.find((item) => String(item.currency || '').toUpperCase() === requestedCurrency && Number(item.balance || 0) > 0.01)
            || balancesToPay.find((item) => Number(item.balance || 0) > 0.01);
          if (!openingBalance) throw new Error('El cliente no tiene saldo general pendiente para abonar.');
          setGeneralBalancePaymentTarget({
            prospectId,
            customerId: summary.customer!.id,
            customerName: summary.customer!.name || 'Cliente',
            balance: Number(openingBalance.balance),
            currency: String(openingBalance.currency || 'NIO'),
            exchangeRate: Number(openingBalance.exchangeRate || 1),
          });
        }).catch((error: unknown) => toast.error(forceSalesErrorMessage(error, 'No se pudo abrir el saldo general del cliente.')));
      }
      if (event.data?.type === 'force-sales-summary') {
        const next = parseForceSalesSummary(event.data);
        if (next && next.mode === activeModeRef.current) setSummary(next);
      }
      if (event.data?.type === 'fullscreen') setMapFullscreen(Boolean(event.data.active));
      if (event.data?.type === 'configuration-updated') setMapConfig(event.data.configuration || {});
      if (event.data?.type === 'request-import-file') routeImportInputRef.current?.click();
      if (event.data?.type === 'force-sales-focus-complete') pendingProspectTargetRef.current = null;
      if (event.data?.type === 'force-sales-focus-route-complete') pendingRouteTargetRef.current = null;
    };
    window.addEventListener('message', onMapMessage);
    return () => window.removeEventListener('message', onMapMessage);
  }, [canLinkCustomer, canPerform, savePortfolioLocation, sendPendingPortfolioLocationToMap, sendToMap]);

  useEffect(() => {
    if (activeSubModule === 'fuerza-comercial') return;
    if (pendingPortfolioLocationRef.current) {
      pendingPortfolioLocationRef.current = null;
      setPortfolioLocationDraft(null);
      setPortfolioLocationTarget(null);
      sendToMap('force-sales-cancel-portfolio-location');
    }
    pendingPortfolioRouteRef.current = null;
    pendingPortfolioOpenRouteRef.current = null;
  }, [activeSubModule, sendToMap]);

  useEffect(() => {
    if (!mapFullscreen) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMapFullscreen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mapFullscreen]);

  const selectCustomer = (customer: ForceSalesCustomerOption) => {
    if (!customerLinkPoint) return;
    sendToMap('force-sales-customer-link-selected', { pointId: customerLinkPoint.id, customer });
    setCustomerLinkPoint(null);
  };

  const startPortfolioLocation = (request: PortfolioLocationRequest) => {
    if (portfolioLocationSaveInFlightRef.current) {
      toast.error('Espera a que termine el guardado actual antes de iniciar otra ubicación.');
      return false;
    }
    const activeRequest = { ...request, requestId: String(++portfolioLocationRequestSequenceRef.current) };
    pendingPortfolioLocationRef.current = activeRequest;
    setPortfolioLocationTarget(activeRequest);
    setPortfolioLocationDraft(null);
    setPortfolioPointDetails({
      name: activeRequest.initialPoint?.name || activeRequest.customerName,
      address: activeRequest.initialPoint?.address || activeRequest.customerAddress,
      phone: activeRequest.initialPoint?.phone || activeRequest.customerPhone,
      category: activeRequest.initialPoint?.category || 'Cliente',
    });
    onSubModuleChange?.('fuerza-comercial');
    return true;
  };

  const cancelPortfolioLocation = () => {
    pendingPortfolioLocationRef.current = null;
    setPortfolioLocationDraft(null);
    setPortfolioLocationTarget(null);
    sendToMap('force-sales-cancel-portfolio-location');
    onSubModuleChange?.('fuerza-comercial-carteras');
  };

  const saveConfirmedPortfolioLocation = async () => {
    const location = portfolioLocationDraft;
    if (!location) return;
    await savePortfolioLocation(location, portfolioPointDetails, true);
  };

  if (!isAuthorizedUser) {
    return (
      <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-background p-6">
        <div className="max-w-md rounded-3xl border border-border/60 bg-card p-8 text-center shadow-xl">
          <ShieldAlert className="mx-auto mb-4 size-10 text-destructive" />
          <h1 className="nh-module-title">Acceso restringido</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Esta herramienta no está habilitada para tu empresa o tu rol.
          </p>
        </div>
      </div>
    );
  }

  if (activeSubModule === 'fuerza-comercial-carteras') {
    const managerContextOwner = (user as { managerContext?: { isOwner?: boolean } } | null)?.managerContext?.isOwner;
    const isAdmin = Boolean(user?.isPlatformAdmin || user?.isTenantAdmin || managerContextOwner) || ['ADMIN', 'SUPER_ADMIN', 'SUPERADMIN', 'PLATFORM_ADMIN', 'PARTNER'].includes(String(user?.role || '').toUpperCase()) || String(user?.userType || '').toUpperCase() === 'ADMIN';
    return (
      <section className="flex min-h-[calc(100dvh-4rem)] min-w-0 flex-col overflow-hidden bg-background">
        <div className="shrink-0 border-b border-border/70 px-3 py-2 sm:px-4">
          <ForceSalesNavigation activeSubModule={activeSubModule} onSubModuleChange={onSubModuleChange} isSidebarCollapsed={isSidebarCollapsed} showKanban={!mapConfig || allowedModes.includes('prospecting')} />
        </div>
        <ForceSalesPortfoliosView
          canImport={canPerform('SALES_CLIENTS', 'import') && canPerform('FORCE_SALES', 'assignProspect') && canPerform('FORCE_SALES', 'importProspects')}
          canManage={isAdmin && canPerform('FORCE_SALES', 'editRoute')}
          canTransfer={isAdmin && canPerform('FORCE_SALES', 'assignProspect')}
          canLocate={canPerform('FORCE_SALES', 'updateProspect')}
          canUpdateRoute={canPerform('FORCE_SALES', 'editRoute') || canPerform('FORCE_SALES', 'updateProspect')}
          canCreateRoute={canPerform('FORCE_SALES', 'createRoute')}
          isSidebarCollapsed={isSidebarCollapsed}
          onBuildRoute={(request) => {
            pendingPortfolioRouteRef.current = request;
            onSubModuleChange?.('fuerza-comercial');
          }}
          onOpenRoute={(routeId, start) => {
            pendingPortfolioOpenRouteRef.current = { routeId, start };
            onSubModuleChange?.('fuerza-comercial');
          }}
          onRefreshRouteMap={refreshPortfolioRouteOnMap}
          onPickLocation={startPortfolioLocation}
        />
      </section>
    );
  }

  const kanbanAvailable = !mapConfig || allowedModes.includes('prospecting');
  const noModeMessage = view === 'kanban'
    ? { title: `El Kanban es parte del modo ${FORCE_SALES_MODE_LABELS.prospecting}`, description: 'Tu empresa o tu rol no tienen habilitado ese modo. Pídele al administrador de NovaHub que lo active.' }
    : { title: 'No hay modos del mapa habilitados', description: 'Tu empresa o tu rol no tienen ningún modo del mapa activo. Pídele al administrador de NovaHub que habilite Visitas y zonas, Prospección o Entregas.' };

  return (
    <section ref={mapSectionRef} className={mapFullscreen ? 'fixed inset-0 z-[100] flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-background' : 'relative flex h-[calc(100dvh-4rem)] min-h-0 flex-col overflow-hidden bg-background'}>
      {!mapFullscreen && (
        <div className="shrink-0 px-3 pt-2 sm:px-4">
          <div className="flex min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 lg:pr-28">
          <ForceSalesNavigation activeSubModule={activeSubModule} onSubModuleChange={onSubModuleChange} isSidebarCollapsed={isSidebarCollapsed} showKanban={kanbanAvailable && (activeMode === 'prospecting' || view === 'kanban')} inline={view === 'map'} />
          {mapConfig && view === 'map' && activeMode && (
            <ForceSalesMapHeader
              key={activeMode}
              modes={allowedModes}
              activeMode={activeMode}
              onModeChange={changeMode}
              summary={summary}
              onSearch={(query, submit) => {
                searchQueryRef.current = query;
                sendToMap('force-sales-search', { query, submit });
              }}
              onPrimaryAction={() => sendToMap('force-sales-primary-action')}
              onRouteAction={(routeId, start) => sendToMap('force-sales-quick-route', { routeId, start })}
              onToggleFullscreen={() => setMapFullscreen(true)}
            />
          )}
          </div>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {mapConfig && mapSrc && <iframe
          ref={iframeRef}
          key={`${mapFrameLoadVersion}:${activeMode}:${allowedModesKey}:${mapProvider}:${mapSearchMode}:${mapConfig?.mapTileUrl || ''}:${mapConfig?.mapGeocoderUrl || ''}`}
          title="Fuerza Comercial NovaHub"
          src={mapSrc}
          allow="geolocation; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          className="block h-full min-h-0 w-full border-0"
        />}
        {mapConfig && !mapSrc && <EmptyMapState title={noModeMessage.title} description={noModeMessage.description} />}
        {mapFrameError && <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/95 p-6">
          <div role="alert" className="max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-xl">
            <h2 className="nh-section-title text-foreground">No se pudo cargar el mapa comercial</h2>
            <p className="mt-2 text-sm text-muted-foreground">El servidor respondió con una página distinta al mapa. Reintenta para volver a cargarlo.</p>
            <button type="button" onClick={() => {
              setMapFrameError(false);
              setMapFrameLoadVersion((version) => version + 1);
            }} className="mt-4 min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Reintentar mapa
            </button>
          </div>
        </div>}
        {mapFullscreen && (
          <button type="button" onClick={() => setMapFullscreen(false)} className="absolute right-3 top-3 z-30 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Salir de pantalla completa">
            <Minimize2 className="size-4" aria-hidden="true" />
            Salir
          </button>
        )}
        {!mapConfig && <div className="flex h-full items-center justify-center text-sm font-semibold text-[#123f35]">Cargando configuración de mapas…</div>}
      </div>
      <Dialog open={Boolean(portfolioLocationDraft)} onOpenChange={(open) => { if (!open && !savingPortfolioLocation) cancelPortfolioLocation(); }}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-xl gap-4 overflow-y-auto p-4 sm:p-6">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="nh-section-title flex items-center gap-2"><MapPin className="size-5" />Confirmar ubicación del cliente</DialogTitle>
            <DialogDescription>
              ¿Confirmas que el pin está en la ubicación correcta? Revisa sus datos; al guardar, quedará vinculado automáticamente a {portfolioLocationTarget?.customerName || 'este cliente'}.
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 rounded-xl border border-primary/20 bg-primary/[0.045] p-3" aria-label="Cliente que se vinculará al punto">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Cliente que quedará vinculado</p>
            <p className="mt-1 break-words text-sm font-bold text-foreground">{portfolioLocationTarget?.customerName || 'Cliente seleccionado'}</p>
            {portfolioLocationTarget?.customerAddress && <p className="mt-0.5 break-words text-xs text-muted-foreground">{portfolioLocationTarget.customerAddress}</p>}
          </div>
          {portfolioLocationDraft && <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] p-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{portfolioLocationDraft.source === 'gps' ? 'Ubicación GPS actual' : 'Ubicación seleccionada en el mapa'}</p>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{portfolioLocationDraft.lat.toFixed(6)}, {portfolioLocationDraft.lng.toFixed(6)}</p>
              {portfolioLocationDraft.source === 'gps' && portfolioLocationDraft.accuracy && <p className="mt-1 text-xs text-muted-foreground">Precisión aproximada del GPS: ±{Math.round(portfolioLocationDraft.accuracy)} m</p>}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setPortfolioLocationDraft(null)} disabled={savingPortfolioLocation}>
              <LocateFixed className="mr-2 size-4" />Elegir otro punto
            </Button>
          </div>}
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="min-w-0 space-y-1.5 text-xs font-semibold text-muted-foreground sm:col-span-2">
              Nombre del punto <span className="text-destructive">*</span>
              <Input value={portfolioPointDetails.name} onChange={(event) => setPortfolioPointDetails((current) => ({ ...current, name: event.target.value }))} maxLength={180} autoFocus required aria-label="Nombre del punto comercial" />
            </label>
            <label className="min-w-0 space-y-1.5 text-xs font-semibold text-muted-foreground sm:col-span-2">
              Dirección
              <Input value={portfolioPointDetails.address} onChange={(event) => setPortfolioPointDetails((current) => ({ ...current, address: event.target.value }))} maxLength={500} aria-label="Dirección del punto comercial" />
            </label>
            <label className="min-w-0 space-y-1.5 text-xs font-semibold text-muted-foreground">
              Teléfono
              <Input value={portfolioPointDetails.phone} onChange={(event) => setPortfolioPointDetails((current) => ({ ...current, phone: event.target.value }))} maxLength={80} inputMode="tel" aria-label="Teléfono del punto comercial" />
            </label>
            <label className="min-w-0 space-y-1.5 text-xs font-semibold text-muted-foreground">
              Categoría
              <Input value={portfolioPointDetails.category} onChange={(event) => setPortfolioPointDetails((current) => ({ ...current, category: event.target.value }))} maxLength={160} aria-label="Categoría del punto comercial" />
            </label>
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button type="button" variant="ghost" onClick={cancelPortfolioLocation} disabled={savingPortfolioLocation}>Cancelar ubicación</Button>
            <Button type="button" onClick={() => void saveConfirmedPortfolioLocation()} disabled={!portfolioLocationDraft || !portfolioPointDetails.name.trim() || savingPortfolioLocation}>
              {savingPortfolioLocation ? 'Guardando punto…' : 'Confirmar y vincular al cliente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ForceSalesCustomerLinkDialog
        open={Boolean(customerLinkPoint)}
        point={customerLinkPoint}
        canCreate={canPerform('SALES_CLIENTS', 'create')}
        onClose={() => setCustomerLinkPoint(null)}
        onSelect={selectCustomer}
      />
      <CustomerCreditPaymentDialog
        target={customerPaymentTarget}
        open={Boolean(customerPaymentTarget)}
        onOpenChange={(open) => { if (!open) { setCustomerPaymentTarget(null); setPaymentProspectId(null); } }}
        onPaid={() => {
          const prospectId = paymentProspectId;
          setCustomerPaymentTarget(null);
          setPaymentProspectId(null);
          if (prospectId) sendToMap('force-sales-customer-summary-refresh', { prospectId, paymentCompleted: true });
        }}
      />
      <CustomerGeneralBalancePaymentDialog
        target={generalBalancePaymentTarget}
        open={Boolean(generalBalancePaymentTarget)}
        onOpenChange={(open) => { if (!open) setGeneralBalancePaymentTarget(null); }}
        onPaid={() => {
          const prospectId = generalBalancePaymentTarget?.prospectId;
          setGeneralBalancePaymentTarget(null);
          if (prospectId) sendToMap('force-sales-customer-summary-refresh', { prospectId, paymentCompleted: true });
        }}
      />
      <input
        ref={routeImportInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,.tsv"
        className="sr-only"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          try {
            const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
            const sheets = Object.fromEntries(workbook.SheetNames.map((name) => [
              name,
              XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[name], { defval: '' }),
            ]));
            const firstSheet = workbook.SheetNames[0];
            iframeRef.current?.contentWindow?.postMessage({
              source: 'novahub-force-sales',
              type: 'force-sales-import-rows',
              fileName: file.name,
              rows: firstSheet ? sheets[firstSheet] || [] : [],
              sheets,
            }, '*');
          } catch {
            iframeRef.current?.contentWindow?.postMessage({
              source: 'novahub-force-sales',
              type: 'force-sales-import-error',
              message: 'No se pudo leer el archivo. Usa la plantilla XLSX o un CSV/TSV válido.',
            }, '*');
          }
        }}
      />
    </section>
  );
}

export default FuerzaComercialPage;
