import { Fragment, useState, useEffect, useCallback } from 'react';
import { useCajaSession } from '../../hooks/useCajaSession';
import { cajaService, CashRegister } from '../../services/caja.service';
import { toast } from '@/app/services/toast';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Coins, Settings2, Eye, CircleHelp, AlertTriangle, CheckCircle2, XCircle, Landmark, ListChecks, Loader2 } from 'lucide-react';
import { DashboardCajaView } from './DashboardCajaView';
import { AperturaCajaStep } from './caja/AperturaCajaStep';
import { SesionActivaStep } from './caja/SesionActivaStep';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/card';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../ui/dialog';
import { AdministrarCajasModal } from './caja/AdministrarCajasModal';
import { NormasProcedimientosPanel } from './caja/NormasProcedimientosPanel';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '../ui/accordion';
import { useCurrency } from '../../contexts/CurrencyContext';
import { CajaSetupGuide } from './caja/CajaSetupGuide';
import { getApiErrorMessage, api } from '../../services/api';
import { Skeleton as BoneyardSkeleton } from 'boneyard-js/react';
import { formatSalesAmount } from '../../utils/salesPriceList';
import { GuidedTour, type GuidedTourStep } from '../ui/GuidedTour';
import { HistoricalCashReport } from './caja/HistoricalCashReport';
import { useAuth } from '../../contexts/AuthContext';
import { useNotificationDomainRefresh } from '../../hooks/useNotificationDomainRefresh';
import { formatCurrencyNumber, formatQuantityNumber } from '../../utils/currency';

type SectionType = 'dashboard' | 'session' | 'history' | 'report' | 'normas' | 'deficits';

const DEFICIT_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'PENDIENTE', cls: 'bg-primary/10 text-primary border-primary/30' },
  COLLECTED: { label: 'COBRADO', cls: 'bg-primary/10 text-primary border-primary/30' },
  WRITTEN_OFF: { label: 'CONDONADO', cls: 'bg-primary/10 text-primary border-primary/30' },
};

const CASH_CONTROL_TOUR_STEPS: GuidedTourStep[] = [
  { target: '[data-tour="cash-control-title"]', title: 'Control de Caja', description: 'Esta vista centraliza la apertura, operación, cierre y consulta histórica de las cajas registradoras.', placement: 'bottom' },
  { target: '[data-tour="cash-control-manage"]', title: 'Administrar cajas', description: 'Crea y configura cajas, códigos y parámetros operativos. Esta acción se usa al preparar una nueva caja o corregir su configuración.', placement: 'bottom' },
  { target: '[data-tour="cash-control-tabs"]', title: 'Sesión e historial', description: 'Control de Cajas muestra la operación actual; Historial de Cajas permite consultar aperturas, cierres, arqueos, diferencias y movimientos registrados.', placement: 'bottom' },
  { target: '[data-tour="cash-control-register"]', title: 'Seleccionar caja', description: 'Elige una caja específica para abrir o cerrar sesión. Todas las cajas sirve para consolidar el historial; para operar debes seleccionar una caja concreta.', placement: 'bottom' },
  { target: '[data-tour="cash-control-content"]', title: 'Operación, KPIs y movimientos', description: 'El asistente de configuración explica los prerrequisitos. Con una sesión activa verás los indicadores de efectivo esperado, movimientos, arqueo y diferencia; registra cada entrada o salida con su método y moneda.', tip: 'La paginación no aplica a la sesión operativa: el historial se consulta por acordeones para abrir cada cierre y revisar su detalle completo.', placement: 'top' },
];

export function ControlDashboardCajaView({ 
  onNavigateToFacturacion,
  initialRegisterId,
  initialSection
}: { 
  onNavigateToFacturacion?: () => void;
  initialRegisterId?: string;
  initialSection?: SectionType;
}) {
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [selectedRegister, setSelectedRegister] = useState<string>(initialRegisterId || '');
  // El dashboard se conserva implementado para una futura reactivación, pero la
  // vista operativa de Control de Caja inicia ahora en el control de sesiones.
  const [activeSection, setActiveSection] = useState<SectionType>(initialSection || 'session');
  const [historyItems, setHistoryItems] = useState<any[]>([]);
  const [manageCajasOpen, setManageCajasOpen] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [deficitCharges, setDeficitCharges] = useState<any[]>([]);
  const [deficitsLoading, setDeficitsLoading] = useState(false);
  const [teamUsers, setTeamUsers] = useState<any[]>([]);
  const [responsibleDrafts, setResponsibleDrafts] = useState<Record<string, string>>({});
  const [savingCharge, setSavingCharge] = useState<string | null>(null);

  const { displayCurrency, exchangeRate: globalRate } = useCurrency();
  const { user, canPerform } = useAuth();
  const canOpenSession = canPerform('RETAIL_CASH_CONTROL', 'open');
  const canRecordMovement = canPerform('RETAIL_CASH_CONTROL', 'movement');
  const canCountSession = canPerform('RETAIL_CASH_CONTROL', 'count');
  const canCloseSession = canPerform('RETAIL_CASH_CONTROL', 'close');
  const canExportCash = canPerform('RETAIL_CASH_CONTROL', 'export');
  const canManageRegisters = canPerform('RETAIL_CASH_CONTROL', 'manage');
  const canOpenRegisterManager = canManageRegisters
    || canPerform('RETAIL_CASH_CONTROL', 'create')
    || canPerform('RETAIL_CASH_CONTROL', 'edit')
    || canPerform('RETAIL_CASH_CONTROL', 'deactivate');
  const canResolveDeficits = canPerform('RETAIL_CASH_CONTROL', 'resolve');
  const canReadTeamUsers = canPerform('CONFIG_USERS', 'view');
  const canSelectAllRegisters = Boolean(
    user?.isTenantAdmin
      || user?.managerCanAdminBranch
      || user?.isPlatformAdmin
      || ['ADMIN', 'SUPER_ADMIN', 'SUPERADMIN', 'ADMINISTRADOR'].includes(String(user?.role || '').toUpperCase()),
  );
  const isUSD = displayCurrency === 'USD';
  const symbol = isUSD ? '$' : 'C$';

  const {
    session,
    logs,
    loading,
    sessionStep,
    closureMode,
    countAttempts,
    savePartialCount,
    expectedNIO,
    expectedUSD,
    openSession,
    addMovement,
    closeSession,
    refreshSession,
  } = useCajaSession(selectedRegister);

  const loadRegisters = useCallback(async (silent = false) => {
    try {
      const res = await cajaService.getRegisters();
      const registersData = Array.isArray(res) ? res : ((res as any)?.data || []);
      setRegisters(registersData);
      if (registersData.length > 0) {
        const openRegister = registersData.find((r: any) => r.hasActiveSession);
        setSelectedRegister(prev => registersData.some((register: any) => register.id === prev)
          ? prev
          : (openRegister ? openRegister.id : registersData[0].id));
      }
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Error al cargar cajas'));
    }
  }, []);

  const loadHistory = useCallback(async (silent = false) => {
    try {
      const data = await cajaService.getSessionHistory(selectedRegister === 'ALL' ? undefined : selectedRegister);
      setHistoryItems(data.items || []);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Error al cargar historial de caja'));
    }
  }, [selectedRegister]);

  const loadDeficits = useCallback(async (silent = false) => {
    try {
      setDeficitsLoading(true);
      const charges = await cajaService.getDeficitCharges();
      const users = canReadTeamUsers ? await api.get<any[]>('/users') : [];
      const chargesData = Array.isArray(charges) ? charges : (((charges as any)?.data || []) as any[]);
      setDeficitCharges(chargesData);
      setTeamUsers(Array.isArray(users) ? users : ((users as any)?.data || []));
      const nextDrafts: Record<string, string> = {};
      for (const charge of chargesData) {
        nextDrafts[charge.id] = charge.responsibleUserId || '';
      }
      setResponsibleDrafts(nextDrafts);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err, 'Error al cargar faltantes de caja'));
    } finally {
      setDeficitsLoading(false);
    }
  }, [canReadTeamUsers]);

  const refreshActiveCashSection = useCallback(async () => {
    if (activeSection === 'history') {
      await loadHistory(true);
      return;
    }
    if (activeSection === 'deficits') {
      await loadDeficits(true);
      return;
    }
    await Promise.all([loadRegisters(true), refreshSession(true)]);
  }, [activeSection, loadDeficits, loadHistory, loadRegisters, refreshSession]);

  useNotificationDomainRefresh({
    module: 'ventas',
    subModules: ['control-caja'],
    onRefresh: refreshActiveCashSection,
  });

  useEffect(() => {
    if (activeSection !== 'deficits') return;
    const timer = window.setTimeout(loadDeficits, 0);
    return () => window.clearTimeout(timer);
  }, [activeSection, loadDeficits]);

  const resolveDeficitCharge = async (chargeId: string, status: 'COLLECTED' | 'WRITTEN_OFF') => {
    if (!canPerform('RETAIL_CASH_CONTROL', 'resolve')) return;
    setSavingCharge(chargeId);
    try {
      await cajaService.updateDeficitCharge(chargeId, {
        status,
        responsibleUserId: responsibleDrafts[chargeId] || undefined,
      });
      toast.success(status === 'COLLECTED' ? 'Cobro registrado al responsable' : 'Faltante condonado');
      await loadDeficits();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Error al resolver el faltante'));
    } finally {
      setSavingCharge(null);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(loadRegisters, 0);
    return () => window.clearTimeout(timer);
  }, [loadRegisters]);

  useEffect(() => {
    if (activeSection !== 'history' || !selectedRegister) return;
    const timer = window.setTimeout(loadHistory, 0);
    return () => window.clearTimeout(timer);
  }, [activeSection, selectedRegister, loadHistory]);

  const [prevInitialsKey, setPrevInitialsKey] = useState('');
  const initialsKey = `${initialRegisterId || ''}|${initialSection || ''}`;
  if (prevInitialsKey !== initialsKey) {
    setPrevInitialsKey(initialsKey);
    if (initialRegisterId) setSelectedRegister(initialRegisterId);
    if (initialSection) setActiveSection(initialSection);
  }

  if (loading && (!registers || registers.length === 0)) {
    return (
      <BoneyardSkeleton
        name="sales-cash-control"
        loading
        select="viewport"
        animate="shimmer"
        fallback={<div className="space-y-4 rounded-2xl border border-border/40 p-6"><div className="h-12 w-full animate-pulse rounded-xl bg-muted/40" /><div className="h-64 w-full animate-pulse rounded-2xl bg-muted/30" /></div>}
      >
        <div />
      </BoneyardSkeleton>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Unificado Minimalista */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-border/40">
        
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <h2 className="nh-module-title flex items-center gap-2" data-tour="cash-control-title">
              <Coins className="size-5 text-primary" /> Control de Caja
            </h2>
            <Button type="button" variant="ghost" size="icon" onClick={() => setShowTutorial(true)} className="size-8 shrink-0 rounded-lg text-muted-foreground" aria-label="Cómo controlar caja" title="Cómo controlar caja">
              <CircleHelp className="size-4" />
            </Button>
            {canOpenRegisterManager && <Button
              size="sm" 
              onClick={() => setManageCajasOpen(true)}
              data-tour="cash-control-manage"
              className="h-7 px-3 gap-1.5 text-[10px] font-bold uppercase tracking-widest bg-primary text-primary-foreground hover:bg-primary/90 transition-all rounded-full shadow-sm"
            >
              <Settings2 className="size-3" /> Administrar Cajas
            </Button>}
          </div>

          <Tabs value={activeSection} onValueChange={(v: any) => setActiveSection(v)} className="w-full mt-4">
            <TabsList data-tour="cash-control-tabs" className="w-full h-auto min-w-0 bg-gradient-to-br from-muted/30 to-muted/50 backdrop-blur-sm p-1.5 flex flex-nowrap overflow-x-auto justify-start gap-1.5 rounded-2xl border border-border/40 mb-2 [&>button]:flex-none">
              <TabsTrigger 
                value="session"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                  data-[state=active]:bg-gradient-to-br data-[state=active]:from-primary data-[state=active]:to-primary/80
                  data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all"
              >
                Control de Cajas
              </TabsTrigger>
              <TabsTrigger 
                value="history"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                  data-[state=active]:bg-gradient-to-br data-[state=active]:from-primary data-[state=active]:to-primary/80
                  data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all"
              >
                Historial de Cajas
              </TabsTrigger>
              <TabsTrigger
                value="report"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                  data-[state=active]:bg-gradient-to-br data-[state=active]:from-primary data-[state=active]:to-primary/80
                  data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all"
              >
                Reporte histórico
              </TabsTrigger>
              <TabsTrigger 
                value="normas"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                  data-[state=active]:bg-gradient-to-br data-[state=active]:from-primary data-[state=active]:to-primary/80
                  data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all"
              >
                Normas y Procedimientos
              </TabsTrigger>
              <TabsTrigger 
                value="deficits"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                  data-[state=active]:bg-gradient-to-br data-[state=active]:from-primary data-[state=active]:to-primary/80
                  data-[state=active]:text-primary-foreground data-[state=active]:shadow-lg transition-all"
              >
                Faltantes y Cobros
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          {session && (
            <Badge variant={session.status === 'COUNTING' ? 'secondary' : 'default'} className="max-w-full whitespace-normal text-center leading-3 font-bold text-xs min-h-9 h-auto px-3 py-1 flex items-center shadow-none pointer-events-none">
              {session.autoClosePendingAt ? 'CIERRE AUTOMÁTICO · ARQUEO PENDIENTE' : session.status === 'COUNTING' ? 'EN ARQUEO' : 'ABIERTA'}
            </Badge>
          )}
          <Select value={selectedRegister} onValueChange={setSelectedRegister}>
            <SelectTrigger data-tour="cash-control-register" className="h-9 w-full md:w-[220px] font-medium bg-background shadow-sm border-border/60">
              <SelectValue placeholder="Seleccione caja" />
            </SelectTrigger>
            <SelectContent>
              {canSelectAllRegisters && <SelectItem value="ALL" className="font-bold text-primary">Todas las cajas (Global)</SelectItem>}
              {registers?.map(r => (
                <SelectItem key={r.id} value={r.id}>{r.name} ({r.code})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Contenido Dinámico */}
      <div className="min-h-[400px]" data-tour="cash-control-content">
        {activeSection === 'dashboard' && (
          <DashboardCajaView 
            onNavigateToFacturacion={onNavigateToFacturacion || (() => {})} 
            registerId={selectedRegister === 'ALL' ? undefined : selectedRegister} 
          />
        )}

        {activeSection === 'session' && selectedRegister === 'ALL' && (
          <div className="flex h-64 items-center justify-center rounded-xl border border-border bg-card">
            <p className="text-muted-foreground text-sm font-medium">Seleccione una caja específica para abrir, cerrar o ver su sesión actual.</p>
          </div>
        )}

        {activeSection === 'session' && selectedRegister !== 'ALL' && (
          <div className="space-y-4">
            <CajaSetupGuide
              registers={registers}
              selectedRegister={selectedRegister}
              onSelectRegister={setSelectedRegister}
              onRegistersChanged={loadRegisters}
              onOpenManageCajas={() => { if (canOpenRegisterManager) setManageCajasOpen(true); }}
            />

            {sessionStep === 'idle' && (
              <AperturaCajaStep 
                selectedRegister={selectedRegister} 
                onOpenSession={openSession} 
                canOperate={canOpenSession}
              />
            )}

            {(sessionStep === 'active' || sessionStep === 'close_counting') && session && (
              <SesionActivaStep 
                session={session} 
                logs={logs} 
                closureMode={closureMode}
                countAttempts={countAttempts}
                expectedNIO={expectedNIO} 
                expectedUSD={expectedUSD} 
                onAddMovement={addMovement} 
                onSubmitCount={savePartialCount}
                onConfirmClose={closeSession} 
                onNavigateToFacturacion={onNavigateToFacturacion}
                canRecordMovement={canRecordMovement}
                canCount={canCountSession}
                canClose={canCloseSession}
                canExport={canExportCash}
              />
            )}
          </div>
        )}

        {activeSection === 'normas' && (
          <NormasProcedimientosPanel />
        )}

        {activeSection === 'deficits' && (
          <Card className="border-border/50 shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg"><AlertTriangle className="size-5 text-amber-500" /> Faltantes de Caja y Cobros</CardTitle>
            </CardHeader>
            <CardContent>
              {deficitsLoading ? (
                <div className="flex items-center justify-center py-10"><Loader2 className="size-6 animate-spin text-primary" /></div>
              ) : deficitCharges.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No hay faltantes registrados. Cuando un cierre quede con diferencia negativa, aparecerá aquí para que la gerencia determine el cobro al responsable.</p>
              ) : (
                <div className="space-y-3">
                  {deficitCharges.map((charge) => {
                    const status = DEFICIT_STATUS[charge.status] || DEFICIT_STATUS.PENDING;
                    const pending = charge.status === 'PENDING';
                    return (
                      <div key={charge.id} className="rounded-xl border border-border/50 bg-card/50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline" className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 border-none ${status.cls}`}>{status.label}</Badge>
                              <p className="text-sm font-black">{charge.cashRegister?.name || 'Caja'}</p>
                              <p className="text-xs text-muted-foreground">· {charge.session?.openedAt ? new Date(charge.session.openedAt).toLocaleString() : ''}</p>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-4 text-xs">
                              <span className="font-mono font-bold text-destructive">Faltante C$ {formatSalesAmount(Number(charge.amountNIO || 0))}</span>
                              <span className="font-mono font-bold text-destructive">$ {formatSalesAmount(Number(charge.amountUSD || 0))}</span>
                              {charge.responsibleUser && <span className="text-muted-foreground">Responsable: <b>{charge.responsibleUser.name}</b></span>}
                              {charge.decidedBy && <span className="text-muted-foreground">Resuelto por: <b>{charge.decidedBy.name}</b></span>}
                              {charge.chargedAt && <span className="text-muted-foreground">{new Date(charge.chargedAt).toLocaleString()}</span>}
                            </div>
                            {charge.notes && <p className="mt-1 text-xs text-muted-foreground">{charge.notes}</p>}
                          </div>
                          {pending && (
                            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                              {canReadTeamUsers ? <Select value={responsibleDrafts[charge.id] || ''} onValueChange={(v) => setResponsibleDrafts((current) => ({ ...current, [charge.id]: v }))}>
                                <SelectTrigger className="h-8 w-full sm:w-56 text-xs">
                                  <SelectValue placeholder="Responsable (opcional)" />
                                </SelectTrigger>
                                <SelectContent>
                                  {teamUsers.map((user: any) => (
                                    <SelectItem key={user.id} value={user.id}>{user.name} {user.email ? `· ${user.email}` : ''}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select> : <span className="rounded-md border border-dashed border-border/60 px-3 py-2 text-[10px] text-muted-foreground">Sin acceso al directorio de usuarios</span>}
                              {canResolveDeficits && <Button size="sm" className="h-8 gap-1.5 text-[10px] font-black uppercase tracking-widest bg-emerald-600 hover:bg-emerald-700 text-white" disabled={savingCharge === charge.id} onClick={() => void resolveDeficitCharge(charge.id, 'COLLECTED')}>
                                {savingCharge === charge.id ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />} Cobrar
                              </Button>}
                              {canResolveDeficits && <Button size="sm" variant="outline" className="h-8 gap-1.5 text-[10px] font-black uppercase tracking-widest" disabled={savingCharge === charge.id} onClick={() => void resolveDeficitCharge(charge.id, 'WRITTEN_OFF')}>
                                {savingCharge === charge.id ? <Loader2 className="size-3.5 animate-spin" /> : <XCircle className="size-3.5" />} Condonar
                              </Button>}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {activeSection === 'history' && (
          <Card className="border-border/50 shadow-sm">
            <CardHeader>
              <CardTitle className="text-lg">Historial de Sesiones</CardTitle>
            </CardHeader>
            <CardContent>
              {historyItems.length === 0 ? (
                <p className="text-center text-muted-foreground py-8">No hay sesiones registradas en esta caja.</p>
              ) : (
                <Accordion type="single" collapsible className="w-full space-y-4">
                  {historyItems.map(h => {
                    const initialNIO = Number(h.initialAmountNIO || 0);
                    const initialUSD = Number(h.initialAmountUSD || 0);
                    const rate = h.exchangeRateUSD || globalRate;
                    const isBlindBeforeCount = h.closureMode === 'BLIND' && (h.status === 'OPEN' || h.autoClosePendingAt) && !(h.countAttempts?.length);
                    const isAutoClosePending = Boolean(h.autoClosePendingAt);
                    const initialConverted = isUSD ? (initialUSD + initialNIO / rate) : (initialNIO + initialUSD * rate);

                    const diffNIO = Number(h.differenceNIO || 0);
                    const diffUSD = Number(h.differenceUSD || 0);
                    const diffConverted = isUSD ? (diffUSD + diffNIO / rate) : (diffNIO + diffUSD * rate);

                    let expectedNIO = h.expectedAmountNIO != null ? Number(h.expectedAmountNIO) : initialNIO;
                    let expectedUSD = h.expectedAmountUSD != null ? Number(h.expectedAmountUSD) : initialUSD;

                    if (h.expectedAmountNIO == null && h.log) {
                      h.log.forEach((log: any) => {
                        if (log.type === 'SALE' || log.type === 'ENTRY') {
                          if (!log.paymentMethod || log.paymentMethod === 'CASH') {
                            expectedNIO += Number(log.amountNIO || 0);
                            expectedUSD += Number(log.amountUSD || 0);
                          }
                        } else if (log.type === 'EXIT') {
                          if (!log.paymentMethod || log.paymentMethod === 'CASH') {
                            expectedNIO -= Number(log.amountNIO || 0);
                            expectedUSD -= Number(log.amountUSD || 0);
                          }
                        }
                      });
                    }

                    const expectedConverted = isUSD ? (expectedUSD + expectedNIO / rate) : (expectedNIO + expectedUSD * rate);

                    const finalNIO = Number(h.finalAmountNIO || 0);
                    const finalUSD = Number(h.finalAmountUSD || 0);
                    const finalConverted = isUSD ? (finalUSD + finalNIO / rate) : (finalNIO + finalUSD * rate);

                    return (
                    <AccordionItem key={h.id} value={h.id} className="border border-border/50 rounded-lg bg-card/50 px-4">
                      <AccordionTrigger className="py-4 hover:no-underline">
                        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 text-sm">
                          <Badge className="w-auto max-w-full shrink-0 justify-center pointer-events-none bg-primary text-primary-foreground shadow-none">
                            {isAutoClosePending ? 'CIERRE AUTOMÁTICO · PENDIENTE' : h.status === 'CLOSED' ? 'CERRADA' : h.status === 'COUNTING' ? 'EN ARQUEO' : 'ABIERTA'}
                          </Badge>
                          <div className="min-w-0 flex-1 text-left">
                            <p className="break-words font-bold leading-5">{new Date(h.openedAt).toLocaleString()}</p>
                            {selectedRegister === 'ALL' && h.cashRegister && (
                              <p className="text-[10px] text-primary font-black uppercase tracking-widest">{h.cashRegister.code} - {h.cashRegister.name}</p>
                            )}
                            <p className="break-words text-xs text-muted-foreground">Por: {h.openedBy?.name}</p>
                          </div>
                          <div className="flex w-full min-w-0 items-center justify-between border-t border-border/30 pt-2 text-left sm:w-auto sm:flex-col sm:items-end sm:justify-start sm:border-t-0 sm:pt-0 sm:text-right">
                            {isBlindBeforeCount ? (
                              <p className="text-xs font-bold text-amber-600">Importes ocultos</p>
                            ) : <>
                              <p className="text-xs text-muted-foreground">Inicial</p>
                              <p className="font-mono font-bold">{symbol} {formatSalesAmount(initialConverted)}</p>
                              <p className="text-[9px] text-muted-foreground mt-0.5 font-normal">C$ {formatSalesAmount(initialNIO)} | $ {formatSalesAmount(initialUSD)}</p>
                            </>}
                          </div>
                          {isAutoClosePending ? (
                            <div className="ml-0 flex w-full min-w-0 items-center justify-between border-t border-border/30 pt-2 text-left sm:ml-4 sm:w-auto sm:border-t-0 sm:pt-0 sm:text-right">
                              <p className="text-xs font-bold text-amber-600">Diferencia y depósito pendientes</p>
                            </div>
                          ) : h.status === 'CLOSED' && (
                            <div className="ml-0 flex w-full min-w-0 items-center justify-between border-t border-border/30 pt-2 text-left sm:ml-4 sm:w-auto sm:flex-col sm:items-end sm:justify-start sm:border-t-0 sm:pt-0 sm:text-right">
                              <p className="text-xs text-muted-foreground">Diferencia</p>
                              <p className={`font-mono font-bold ${diffConverted < 0 ? 'text-red-500' : diffConverted > 0 ? 'text-green-500' : 'text-emerald-500'}`}>
                                {symbol} {diffConverted > 0 ? '+' : ''}{formatSalesAmount(diffConverted)}
                              </p>
                              <p className={`text-[9px] mt-0.5 font-normal ${diffConverted < 0 ? 'text-red-400/70' : diffConverted > 0 ? 'text-green-400/70' : 'text-emerald-400/70'}`}>C$ {formatSalesAmount(diffNIO)} | $ {formatSalesAmount(diffUSD)}</p>
                            </div>
                          )}
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="pt-2 pb-6 border-t border-border/40">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-4">
                          {/* Desgloses */}
                          <div className="space-y-6">
                            <div className="flex items-center gap-4">
                              <h4 className="text-xs font-black tracking-widest text-muted-foreground uppercase">Desglose de Apertura</h4>
                              {h.denominations?.filter((d: any) => d.phase === 'OPEN').length > 0 ? (
                                <Dialog>
                                  <DialogTrigger asChild>
                                    <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 rounded-full">
                                      <Eye className="size-3.5" /> Ver Desglose
                                    </Button>
                                  </DialogTrigger>
                                  <DialogContent className="sm:max-w-md">
                                    <DialogHeader>
                                      <DialogTitle>Desglose de Apertura</DialogTitle>
                                    </DialogHeader>
                                    
                                    <div className="bg-muted/50 p-4 rounded-xl mb-2 flex items-center justify-between">
                                      <span className="font-bold text-muted-foreground text-sm uppercase tracking-wider">Fondo Inicial</span>
                                      <div className="text-right">
                                        <div className="font-mono font-black text-lg">{symbol} {formatSalesAmount(initialConverted)}</div>
                                        <div className="text-[10px] text-muted-foreground">C$ {formatSalesAmount(initialNIO)} | $ {formatSalesAmount(initialUSD)}</div>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-sm">
                                      <div className="font-bold border-b pb-2">Denominación</div>
                                      <div className="font-bold border-b pb-2 text-right">Subtotal</div>
                                      {h.denominations.filter((d: any) => d.phase === 'OPEN').map((d: any, i: number) => (
                                        <Fragment key={i}>
                                          <div className="flex items-center">
                                            {d.currency === 'NIO' ? 'C$' : '$'} {formatCurrencyNumber(d.value)} x {formatQuantityNumber(d.quantity, true)}
                                          </div>
                                          <div className="font-mono text-right font-medium">
                                            {formatSalesAmount(d.subtotal)}
                                          </div>
                                        </Fragment>
                                      ))}
                                    </div>
                                  </DialogContent>
                                </Dialog>
                              ) : (
                                <p className="text-xs text-muted-foreground">Sin desglose detallado</p>
                              )}
                            </div>
                            
                            {h.status === 'CLOSED' && (
                              <div className="flex items-center gap-4 mt-4">
                                <h4 className="text-xs font-black tracking-widest text-muted-foreground uppercase">Desglose de Arqueo (Cierre)</h4>
                                {h.denominations?.filter((d: any) => d.phase === 'CLOSE').length > 0 ? (
                                  <Dialog>
                                    <DialogTrigger asChild>
                                      <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 rounded-full">
                                        <Eye className="size-3.5" /> Ver Desglose
                                      </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-md">
                                      <DialogHeader>
                                        <DialogTitle>Desglose de Arqueo (Cierre)</DialogTitle>
                                      </DialogHeader>

                                      <div className="bg-muted/30 p-4 rounded-xl mb-2 space-y-3">
                                        <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                          <span className="text-sm font-medium text-muted-foreground">Fondo Inicial</span>
                                          <div className="text-right">
                                            <div className="font-mono font-bold">{symbol} {formatSalesAmount(initialConverted)}</div>
                                            <div className="text-[10px] text-muted-foreground">C$ {formatSalesAmount(initialNIO)} | $ {formatSalesAmount(initialUSD)}</div>
                                          </div>
                                        </div>
                                        <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                          <span className="text-sm font-medium text-muted-foreground">Esperado en Sistema</span>
                                          <div className="text-right">
                                            <div className="font-mono font-bold">{symbol} {formatSalesAmount(expectedConverted)}</div>
                                            <div className="text-[10px] text-muted-foreground">C$ {formatSalesAmount(expectedNIO)} | $ {formatSalesAmount(expectedUSD)}</div>
                                          </div>
                                        </div>
                                        <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                          <span className="text-sm font-medium text-muted-foreground">Físico Contado (Arqueo)</span>
                                          <div className="text-right">
                                            <div className="font-mono font-bold">{symbol} {formatSalesAmount(finalConverted)}</div>
                                            <div className="text-[10px] text-muted-foreground">C$ {formatSalesAmount(finalNIO)} | $ {formatSalesAmount(finalUSD)}</div>
                                          </div>
                                        </div>
                                        <div className="flex items-center justify-between pt-1">
                                          <span className="text-sm font-black uppercase tracking-wider">Diferencia</span>
                                          <div className="text-right">
                                            <div className={`font-mono font-black text-lg ${diffConverted < 0 ? 'text-destructive' : diffConverted > 0 ? 'text-emerald-500' : 'text-emerald-500'}`}>
                                              {symbol} {diffConverted > 0 ? '+' : ''}{formatSalesAmount(diffConverted)}
                                            </div>
                                            <div className={`text-[10px] ${diffConverted < 0 ? 'text-destructive/70' : diffConverted > 0 ? 'text-emerald-500/70' : 'text-emerald-500/70'}`}>
                                              C$ {formatSalesAmount(diffNIO)} | $ {formatSalesAmount(diffUSD)}
                                            </div>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-sm">
                                        <div className="font-bold border-b pb-2">Denominación</div>
                                        <div className="font-bold border-b pb-2 text-right">Subtotal</div>
                                        {h.denominations.filter((d: any) => d.phase === 'CLOSE').map((d: any, i: number) => (
                                          <Fragment key={i}>
                                            <div className="flex items-center">
                                              {d.currency === 'NIO' ? 'C$' : '$'} {formatCurrencyNumber(d.value)} x {formatQuantityNumber(d.quantity, true)}
                                            </div>
                                            <div className="font-mono text-right font-medium">
                                              {formatSalesAmount(d.subtotal)}
                                            </div>
                                          </Fragment>
                                        ))}
                                      </div>
                                    </DialogContent>
                                  </Dialog>
                                ) : (
                                  <p className="text-xs text-muted-foreground">Sin desglose detallado</p>
                                )}
                              </div>
                            )}
                          </div>
                          {h.countAttempts?.length > 0 && (
                            <div className="space-y-2 mt-6">
                              <h4 className="text-xs font-black tracking-widest text-muted-foreground uppercase">Conteos realizados</h4>
                              <div className="space-y-2">
                                {h.countAttempts.map((attempt: any) => {
                                  const countedNIO = Number(attempt.countedAmountNIO || 0);
                                  const countedUSD = Number(attempt.countedAmountUSD || 0);
                                  const attemptDiffNIO = Number(attempt.differenceNIO || 0);
                                  const attemptDiffUSD = Number(attempt.differenceUSD || 0);
                                  const countedConverted = isUSD ? (countedUSD + countedNIO / rate) : (countedNIO + countedUSD * rate);
                                  const attemptDiffConverted = isUSD ? (attemptDiffUSD + attemptDiffNIO / rate) : (attemptDiffNIO + attemptDiffUSD * rate);
                                  return (
                                    <div key={attempt.id || attempt.attempt} className="rounded-lg border border-border/40 bg-muted/10 p-3 text-xs">
                                      <div className="flex items-center justify-between gap-3">
                                        <div>
                                          <p className="font-bold">{attempt.attempt === 1 ? 'Conteo inicial' : 'Reconteo'} · {attempt.mode === 'BLIND' ? 'Ciego' : 'Normal'}</p>
                                          <p className="text-[10px] text-muted-foreground">{attempt.capturedBy?.name || 'Usuario'} · {attempt.createdAt ? new Date(attempt.createdAt).toLocaleString() : ''}</p>
                                        </div>
                                        <div className="text-right font-mono">
                                          <p className="font-bold">{symbol} {formatSalesAmount(countedConverted)}</p>
                                          <p className={attemptDiffConverted < 0 ? 'text-destructive' : 'text-emerald-500'}>Dif. {attemptDiffConverted > 0 ? '+' : ''}{formatSalesAmount(attemptDiffConverted)}</p>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Movimientos */}
                          <div>
                            <h4 className="text-xs font-black tracking-widest text-muted-foreground uppercase mb-2">Movimientos del Turno</h4>
                            {h.log?.length > 0 ? (
                              <div className="space-y-2 max-h-64 overflow-y-auto pr-2">
                                {h.log.map((log: any) => {
                                  const logNIO = Number(log.amountNIO || 0);
                                  const logUSD = Number(log.amountUSD || 0);
                                  const logConverted = isUSD ? (logUSD + (logNIO / rate)) : (logNIO + (logUSD * rate));
                                  const typeLabel = log.type === 'SALE' ? 'VENTA' : log.type === 'EXIT' ? 'GASTO' : log.type === 'ENTRY' ? 'ENTRADA' : log.type === 'OPEN' ? 'APERTURA' : log.type;

                                  return (
                                  <div key={log.id} className="flex items-center justify-between text-xs bg-muted/20 p-2 rounded-md border border-border/30">
                                    <div className="flex-1">
                                      <p className="font-bold">{log.description}</p>
                                      <p className="text-[10px] text-muted-foreground">{new Date(log.createdAt).toLocaleTimeString()} • {typeLabel}</p>
                                    </div>
                                    {!isBlindBeforeCount && (
                                      <div className={`font-mono font-bold text-right flex flex-col items-end justify-center ${log.type === 'EXIT' ? 'text-red-500' : 'text-green-500'}`}>
                                        <span>{log.type === 'EXIT' ? '-' : '+'}{symbol} {formatSalesAmount(logConverted)}</span>
                                        <span className={`text-[9px] font-normal mt-0.5 ${log.type === 'EXIT' ? 'text-red-400/70' : 'text-green-400/70'}`}>
                                          C$ {formatSalesAmount(logNIO)} | $ {formatSalesAmount(logUSD)}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                )})}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">No hay movimientos registrados.</p>
                            )}
                          </div>
                        </div>

                        {(h.depositBankAccountId || (h.protocolData && Object.keys(h.protocolData).length > 0)) && (
                          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                            {h.depositBankAccountId && (
                              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
                                <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-600">
                                  <Landmark className="size-3.5" /> Depósito a banco del cierre
                                </p>
                                <div className="mt-2 space-y-1.5 text-xs">
                                  <p className="text-muted-foreground">Fondo fijo que quedó en caja</p>
                                  <p className="font-mono font-bold">C$ {formatSalesAmount(Number(h.keepInCashNIO || 0))} | $ {formatSalesAmount(Number(h.keepInCashUSD || 0))}</p>
                                  {h.depositJournalEntryId && (
                                    <p className="text-[10px] text-muted-foreground">Asiento contable generado (DEBE Banco / HABER Caja).</p>
                                  )}
                                </div>
                              </div>
                            )}
                            {h.protocolData && Object.keys(h.protocolData).length > 0 && (
                              <div className="rounded-xl border border-border/50 bg-muted/10 p-3">
                                <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                  <ListChecks className="size-3.5" /> Protocolo de datos del cierre
                                </p>
                                <div className="mt-2 space-y-1.5 text-xs">
                                  {Object.entries(h.protocolData).map(([key, value]) => (
                                    <div key={key} className="flex items-center justify-between gap-3">
                                      <span className="capitalize text-muted-foreground">{String(key).replace(/_/g, ' ')}</span>
                                      <span className="font-bold">{String(value ?? '—')}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  );
                  })}
                </Accordion>
              )}
            </CardContent>
          </Card>
        )}

        {activeSection === 'report' && (
          <HistoricalCashReport initialRegisterId={selectedRegister === 'ALL' ? undefined : selectedRegister} canExport={canPerform('RETAIL_CASH_CONTROL', 'export')} />
        )}

      </div>
      {showTutorial && <GuidedTour steps={CASH_CONTROL_TOUR_STEPS} onClose={() => setShowTutorial(false)} title="Control de Caja" allowTargetInteraction />}

      <AdministrarCajasModal 
        open={manageCajasOpen} 
        onOpenChange={setManageCajasOpen}
        onRegistersChanged={loadRegisters}
        permissionModule="RETAIL_CASH_CONTROL"
      />
    </div>
  );
}
