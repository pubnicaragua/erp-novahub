import { formatDateOnly } from '../../utils/dateFormat';
import { useEffect, useMemo, useState } from 'react';
import { Truck, ArrowRight, Search, Plus, Check, X, CircleHelp, Settings2, AlertTriangle, Loader2 } from 'lucide-react';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Checkbox } from '../ui/checkbox';
import { Combobox } from '../ui/Combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '@/app/services/toast';
import { inventoryService } from '../../services/inventario.service';
import { api } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { GuidedTour, type GuidedTourStep } from '../ui/GuidedTour';
import { InventoryDetailPanel } from './InventoryDetailPanel';
import { TransferApprovalActions, transferStatusTone } from './TransferApprovalActions';
import type { SalesPaginationControls } from '../../types';
import { InventoryViewTutorial } from './InventoryViewTutorial';
import { useDetailOpeningFeedback } from '../../hooks/useDetailOpeningFeedback';
import { SalesVariantSelect } from '../ventas/SalesVariantSelect';
import { beginNotificationAction, completeNotificationAction, failNotificationAction } from '../../services/notification-action-coordinator';

interface TransferenciasViewProps {
  transfers: any[];
  warehouses: any[];
  products: any[];
  series?: any[];
  onRefresh: () => void;
  pagination?: SalesPaginationControls;
  onSearchChange?: (value: string) => void;
  onStatusChange?: (value: string) => void;
  branches?: any[];
  selectedBranchId?: string;
  onGoToConfig?: () => void;
}

interface TransferLocation {
  id: string;
  name: string;
  kind: 'BODEGA' | 'ALMACEN_CORPORATIVO';
  branchId?: string;
  branchName?: string;
  businessUnitId?: string | null;
  clientTenantId?: string | null;
  canUseAsSource?: boolean;
}

interface TransferItemDraft {
  key: string;
  productId: string;
  variantId?: string;
  quantity: number;
  serials: string[];
}

interface TransferItemEditorProps {
  item: TransferItemDraft;
  itemProduct: any;
  itemSerialRequired: boolean;
  productOptions: { label: string; value: string }[];
  saving: boolean;
  emptyMessage: string;
  onProductChange: (value: string) => void;
  onVariantChange: (variantId: string) => void;
  onQuantityChange: (value: number) => void;
  onOpenSerials: () => void;
  onRemove: () => void;
}

function TransferItemEditor({
  item,
  itemProduct,
  itemSerialRequired,
  productOptions,
  saving,
  emptyMessage,
  onProductChange,
  onVariantChange,
  onQuantityChange,
  onOpenSerials,
  onRemove,
}: TransferItemEditorProps) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border/40 bg-background/50 p-2">
      <div className="col-span-2 min-w-0" data-testid="inventory-transfer-product">
        <Combobox
          options={productOptions}
          value={item.productId}
          onChange={onProductChange}
          placeholder="Buscar producto..."
          searchPlaceholder="Buscar por código o nombre..."
          emptyMessage={emptyMessage}
          maxVisibleOptions={productOptions.length}
          className="w-full min-w-0"
          disabled={saving}
        />
      </div>
      <SalesVariantSelect
        product={itemProduct}
        value={item.variantId}
        onChange={onVariantChange}
        disabled={saving}
        className="col-span-2 w-full"
        labelLayout="stacked"
      />
      <div className="col-span-2 flex min-w-0 items-center gap-2">
        <Input
          type="number"
          min={1}
          value={itemSerialRequired ? item.serials.length : item.quantity}
          onChange={(event) => onQuantityChange(Number(event.target.value) || 1)}
          disabled={saving || itemSerialRequired}
          placeholder="Cantidad"
          className="h-8 w-20 shrink-0 text-xs"
          data-testid="inventory-transfer-quantity"
        />
        {itemSerialRequired && (
          <Button type="button" variant="outline" size="sm" className="h-8 min-w-0 text-[10px] uppercase tracking-wider" onClick={onOpenSerials} disabled={saving}>
            IMEI ({item.serials.length})
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" className="ml-auto size-8 shrink-0 text-destructive hover:bg-destructive/10" onClick={onRemove} disabled={saving} aria-label="Quitar producto">
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}

const TRANSFER_TOUR_STEPS: GuidedTourStep[] = [
  {
    target: '[data-tour="transfer-title"]',
    title: 'Transferencias',
    description: 'Registra transferencias de inventario entre bodegas y almacenes corporativos. Cada transferencia tiene un origen y un destino.',
    tip: 'Al confirmar una transferencia, el stock se descuenta del origen y se agrega al destino de inmediato.',
    placement: 'bottom',
  },
  {
    target: '[data-tour="transfer-search"]',
    title: 'Buscar Transferencias',
    description: 'Filtra por número de guía o nombre de bodega/almacén para encontrar rápidamente una transferencia específica.',
    placement: 'bottom',
  },
  {
    target: '[data-tour="transfer-new-btn"]',
    title: 'Nueva Transferencia',
    description: 'Crea una nueva transferencia seleccionando la bodega o almacén origen, el destino, producto y cantidad. También puedes asignar IMEI/Series si el producto lo requiere.',
    placement: 'bottom',
  },
  {
    target: '[data-tour="transfer-table"]',
    title: 'Listado de Transferencias',
    description: 'Aquí ves todas las transferencias con su guía, origen, destino, cantidad de items. Las transferencias confirmadas mueven el stock automáticamente.',
    placement: 'top',
  },
  {
    target: '[data-tour="transfer-pagination"]',
    title: 'Paginación',
    description: 'Selecciona la cantidad de registros por página y utiliza los controles para revisar todas las transferencias sin perder el filtro activo.',
    placement: 'top',
  },
];

const TRANSFER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  IN_TRANSIT: 'En tránsito',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
  CANCELED: 'Cancelada',
};

const getTransferStatusLabel = (value: unknown, fallback = 'COMPLETED') =>
  TRANSFER_STATUS_LABELS[String(value || fallback).trim().toUpperCase()] || 'Estado no especificado';

export function TransferenciasView({ transfers, warehouses, products, series = [], onRefresh, pagination, onSearchChange, branches = [], selectedBranchId, onGoToConfig }: TransferenciasViewProps) {
  const { canPerform, user } = useAuth();
  const activeTransferBranchId = String(selectedBranchId || user?.clientTenantId || user?.tenantId || '');
  const canCreateTransfer = canPerform('INVENTORY_TRANSFERS', 'create');
  const canEditTransferConfig = canPerform('INVENTORY_CONFIG', 'edit');
  const { openingId, startOpening } = useDetailOpeningFeedback();
  const [showTutorial, setShowTutorial] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [serialPickerItemKey, setSerialPickerItemKey] = useState<string | null>(null);
  const [serialSearch, setSerialSearch] = useState('');
  const [newTransfer, setNewTransfer] = useState({
    fromId: '',
    toId: '',
    items: [] as TransferItemDraft[],
    date: new Date().toISOString().split('T')[0],
    reference: '',
  });
  const [saving, setSaving] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<any>(null);
  const openTransfer = (transfer: any) => startOpening(transfer.id, async () => {
    try {
      const detail = await inventoryService.getTransfer(transfer.id, activeTransferBranchId || undefined);
      setSelectedTransfer(detail);
    } catch {
      setSelectedTransfer(transfer);
    }
  });
  const [accountingPreflight, setAccountingPreflight] = useState<{ ready: boolean; errors: string[]; accountingConnected?: boolean; autoGenerationEnabled?: boolean; accountingMode?: 'OPERATIONAL_ONLY' | 'BRANCH_TO_BRANCH'; warehouses: any[] } | null>(null);
  const [accountingPreflightLoading, setAccountingPreflightLoading] = useState(false);
  const [corporateWarehouses, setCorporateWarehouses] = useState<any[]>([]);
  const [transferBranchWarehouses, setTransferBranchWarehouses] = useState<TransferLocation[]>([]);
  const [originProducts, setOriginProducts] = useState<any[]>([]);
  const [originInventoryReady, setOriginInventoryReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadTransferLocations = async () => {
      try {
        const response: any = await inventoryService.getTransferLocations();
        if (!cancelled) setTransferBranchWarehouses(Array.isArray(response) ? response : []);
      } catch {
        if (!cancelled) setTransferBranchWarehouses([]);
      }
    };
    void loadTransferLocations();
    return () => { cancelled = true; };
  }, [selectedBranchId]);

  useEffect(() => {
    if (!newTransfer.fromId || !newTransfer.toId || newTransfer.fromId === newTransfer.toId) {
      setAccountingPreflight(null);
      setAccountingPreflightLoading(false);
      return;
    }
    let cancelled = false;
    setAccountingPreflightLoading(true);
    inventoryService.getTransferAccountingPreflight(newTransfer.fromId, newTransfer.toId, { activeBranchId: activeTransferBranchId || undefined })
      .then((result) => { if (!cancelled) setAccountingPreflight(result); })
      .catch((error: any) => {
        if (!cancelled) {
          setAccountingPreflight({ ready: false, errors: [error?.message || 'No se pudo validar la configuración contable.'], warehouses: [] });
        }
      })
      .finally(() => { if (!cancelled) setAccountingPreflightLoading(false); });
    return () => { cancelled = true; };
  }, [newTransfer.fromId, newTransfer.toId, activeTransferBranchId]);

  useEffect(() => {
    let cancelled = false;
    const loadCorporateWarehouses = async () => {
      try {
        const response: any = await api.get('/inventory/warehouse-supply-requests/options', {
          params: selectedBranchId ? { branchId: selectedBranchId } : undefined,
        });
        if (!cancelled) setCorporateWarehouses(Array.isArray(response?.sources) ? response.sources : []);
      } catch {
        if (!cancelled) setCorporateWarehouses([]);
      }
    };
    void loadCorporateWarehouses();
    return () => { cancelled = true; };
  }, [selectedBranchId]);

  const transferLocations = useMemo<TransferLocation[]>(() => {
    const branchLocations: TransferLocation[] = [];
    const backendCorporateLocations: TransferLocation[] = [];
    const seen = new Set<string>();
    for (const location of transferBranchWarehouses) {
      if (!location?.id || seen.has(location.id)) continue;
      seen.add(location.id);
      if (location.kind === 'ALMACEN_CORPORATIVO') backendCorporateLocations.push(location);
      else branchLocations.push(location);
    }
    for (const branch of branches) {
      const branchWarehouses = Array.isArray(branch?.warehouses)
        ? branch.warehouses
        : (branch?.warehouseId ? [{ id: branch.warehouseId, name: branch.name }] : []);
      for (const warehouse of branchWarehouses) {
        if (!warehouse?.id || warehouse.isActive === false || seen.has(warehouse.id)) continue;
        seen.add(warehouse.id);
        branchLocations.push({
          id: warehouse.id,
          name: warehouse.name,
          kind: 'BODEGA',
          branchId: branch.id,
          branchName: branch.name,
          businessUnitId: branch.businessUnitId || warehouse.businessUnitId || null,
          clientTenantId: branch.id,
          canUseAsSource: false,
        });
      }
    }
    for (const warehouse of warehouses) {
      if (!warehouse?.id || warehouse.isActive === false || seen.has(warehouse.id)) continue;
      const warehouseBranchId = warehouse.clientTenantId || selectedBranchId;
      // getWarehouses pertenece a la sucursal de la sesión y puede quedar
      // desfasado cuando el filtro del ERP apunta a otra sucursal. Nunca lo
      // etiquetamos como parte de la sucursal seleccionada si la base indica
      // que pertenece a otra.
      if (selectedBranchId && warehouseBranchId && String(warehouseBranchId) !== String(selectedBranchId)) continue;
      seen.add(warehouse.id);
      branchLocations.push({ id: warehouse.id, name: warehouse.name, kind: 'BODEGA', branchId: warehouseBranchId, branchName: 'Sucursal actual', clientTenantId: warehouseBranchId, canUseAsSource: true });
    }
    const corporateLocations = [...backendCorporateLocations, ...corporateWarehouses
      .filter((warehouse) => warehouse?.id && warehouse.isActive !== false)
      .map((warehouse) => ({
        id: warehouse.id,
        name: warehouse.name,
        kind: 'ALMACEN_CORPORATIVO' as const,
        businessUnitId: warehouse.businessUnitId || null,
        clientTenantId: null,
        canUseAsSource: true,
      }))];
    const allLocations = [...branchLocations, ...corporateLocations];
    return allLocations.filter((location, index) => allLocations.findIndex((candidate) => candidate.id === location.id) === index);
  }, [branches, warehouses, transferBranchWarehouses, corporateWarehouses, selectedBranchId]);

  const locationById = useMemo(() => new Map(transferLocations.map((location) => [location.id, location])), [transferLocations]);
  const sourceTransferLocations = useMemo(() => {
    return transferLocations.filter((location) => location.canUseAsSource === true);
  }, [transferLocations]);
  const selectedFromLocation = locationById.get(newTransfer.fromId);

  useEffect(() => {
    const warehouseId = newTransfer.fromId;
    if (!warehouseId) {
      setOriginProducts([]);
      setOriginInventoryReady(false);
      return;
    }
    let cancelled = false;
    setOriginProducts([]);
    setOriginInventoryReady(false);
    api.get<{ levels?: any[] }>('/inventory/warehouse-supply-requests/inventory', {
      params: {
        warehouseId,
        branchId: selectedBranchId || undefined,
      },
    }).then((response: any) => {
      if (cancelled) return;
      const levels = Array.isArray(response?.levels)
        ? response.levels
        : (Array.isArray(response?.data?.levels) ? response.data.levels : []);
      const byProduct = new Map<string, any>();
      for (const level of levels) {
        const productId = String(level?.productId || level?.product?.id || '').trim();
        if (!productId) continue;
        const current = byProduct.get(productId) || {
          ...(level.product || {}),
          id: productId,
          code: level.product?.code || productId,
          name: level.product?.name || productId,
          variants: [],
          stockLevels: [],
          warehouseCatalogs: [],
        };
        const variant = level.variant?.id
          ? level.variant
          : (level.variantId ? { id: level.variantId, sku: level.variantId, name: 'Estándar' } : null);
        if (variant && !current.variants.some((item: any) => item.id === variant.id)) {
          current.variants.push(variant);
        }
        current.stockLevels.push({ ...level, warehouseId: level.warehouseId || warehouseId, productId });
        byProduct.set(productId, current);
      }
      setOriginProducts([...byProduct.values()]);
      setOriginInventoryReady(true);
    }).catch(() => {
      if (!cancelled) {
        setOriginProducts([]);
        setOriginInventoryReady(true);
      }
    });
    return () => { cancelled = true; };
  }, [newTransfer.fromId, selectedBranchId]);

  useEffect(() => {
    if (!newTransfer.fromId || sourceTransferLocations.some((location) => location.id === newTransfer.fromId)) return;
    setNewTransfer((current) => ({ ...current, fromId: '', items: [] }));
  }, [newTransfer.fromId, sourceTransferLocations]);

  const nextItemKey = () => `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const addItem = () => {
    setNewTransfer((prev) => ({ ...prev, items: [...prev.items, { key: nextItemKey(), productId: '', variantId: '', quantity: 1, serials: [] }] }));
  };

  const updateItem = (key: string, patch: Partial<TransferItemDraft>) => {
    if (patch.quantity !== undefined) {
      const item = newTransfer.items.find((current) => current.key === key);
      const available = item ? getAvailableOriginStock(item.productId, item.variantId) : null;
      if (available !== null && patch.quantity > available) {
        const product = transferProducts.find((current: any) => current.id === item?.productId);
        toast.error(`Stock insuficiente para "${product?.name || 'este producto'}". Disponible en el origen: ${available}.`);
        return;
      }
      patch = { ...patch, quantity: Math.max(1, patch.quantity || 1) };
    }
    setNewTransfer((prev) => ({ ...prev, items: prev.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) }));
  };

  const removeItem = (key: string) => {
    setNewTransfer((prev) => ({ ...prev, items: prev.items.filter((item) => item.key !== key) }));
  };

  const handleItemProductChange = (key: string, productId: string) => {
    const product = transferProducts.find((item: any) => item.id === productId);
    const initialVariantId = product?.variants?.length === 1 ? product.variants[0].id : '';
    const available = getAvailableOriginStock(productId, initialVariantId);
    if (originInventoryReady && available !== null && available <= 0) {
      const product = transferProducts.find((item: any) => item.id === productId);
      toast.error(`No puedes agregar "${product?.name || 'este producto'}": no tiene stock disponible en el origen.`);
      return;
    }
    updateItem(key, { productId, variantId: initialVariantId, serials: [] });
  };

  const serialItem = serialPickerItemKey ? newTransfer.items.find((item) => item.key === serialPickerItemKey) : null;

  const productWarehouseIds = (product: any): Set<string> => {
    const ids: string[] = [
      ...(Array.isArray(product?.stockLevels) ? product.stockLevels.map((l: any) => l.warehouseId || l.warehouse?.id) : []),
      ...(Array.isArray(product?.warehouseCatalogs) ? product.warehouseCatalogs.map((c: any) => c.warehouseId || c.warehouse?.id) : []),
      ...(Array.isArray(product?.allocations) ? product.allocations.map((a: any) => a.warehouseId || a.warehouse?.id) : []),
    ];
    return new Set(ids.filter(Boolean));
  };

  const transferProducts = useMemo(() => {
    const byCode = new Map<string, any>();
    for (const product of products) {
      const key = String(product?.code || product?.id || '').trim().toUpperCase();
      if (key) byCode.set(key, product);
    }
    for (const sourceProduct of originProducts) {
      const key = String(sourceProduct?.code || sourceProduct?.id || '').trim().toUpperCase();
      if (!key) continue;
      const current = byCode.get(key);
      byCode.set(key, {
        ...current,
        ...sourceProduct,
        variants: sourceProduct.variants?.length ? sourceProduct.variants : current?.variants || [],
        details: sourceProduct.details || current?.details,
        stockLevels: sourceProduct.stockLevels?.length ? sourceProduct.stockLevels : current?.stockLevels || [],
      });
    }
    return [...byCode.values()];
  }, [originProducts, products]);

  const serialProduct = serialItem ? transferProducts.find((p: any) => p.id === serialItem.productId) : null;

  const getAvailableOriginStock = (productId: string, variantId?: string): number | null => {
    if (!newTransfer.fromId || !originInventoryReady) return null;
    const product = transferProducts.find((item: any) => item.id === productId);
    const levels = Array.isArray(product?.stockLevels)
      ? product.stockLevels.filter((level: any) => String(level?.warehouseId || level?.warehouse?.id || '') === String(newTransfer.fromId)
        && (!variantId || String(level?.variantId || level?.variant?.id || '') === String(variantId)))
      : [];
    if (levels.length === 0) return 0;
    return levels.reduce((total: number, level: any) => (
      total + Math.max(0, Number(level?.quantity || 0) - Number(level?.reserved || 0))
    ), 0);
  };

  // Solo productos presentes en el almacén origen seleccionado.
  const productOptions = useMemo(() => {
    const warehouseId = newTransfer.fromId;
    return transferProducts
      .filter((p: any) => warehouseId && productWarehouseIds(p).has(warehouseId))
      .sort((a: any, b: any) => String(a.code || '').localeCompare(String(b.code || ''), 'es', { numeric: true, sensitivity: 'base' }))
      .map((p: any) => ({ label: `${p.code} — ${p.name}`, value: p.id }));
  }, [newTransfer.fromId, transferProducts]);

  const handleFromWarehouseChange = (value: string) => {
    setNewTransfer((prev) => ({ ...prev, fromId: value, items: [] }));
  };

  const isSerialTracked = (product: any) =>
    Boolean(
      product?.trackSerialNumbers ||
      product?.serialTracking ||
      product?.serialNumberTracking ||
      String(product?.trackingType || '').toUpperCase() === 'SERIAL',
    );

  const getAvailableSerials = (productId: string) => {
    if (!productId) return [];
    return series
      .filter((s: any) => {
        const sameProduct = s.productId === productId || s.product?.id === productId;
        if (!sameProduct) return false;
        const status = String(s.status || 'AVAILABLE').toUpperCase();
        const allowedStatus = ['AVAILABLE', 'IN_STOCK', 'ACTIVE', ''];
        if (!allowedStatus.includes(status)) return false;
        if (!newTransfer.fromId) return true;
        const serialWarehouseId = s.warehouseId || s.warehouse?.id;
        return !serialWarehouseId || serialWarehouseId === newTransfer.fromId;
      })
      .map((s: any) => ({
        id: s.id || s.number,
        number: s.number,
        warehouseName: s.warehouse?.name || '',
      }));
  };

  const filteredTransfers = transfers.filter(t => 
    !searchTerm || 
    t.number?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.from?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.to?.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const transferUnits = (t: any) => (t.items || []).reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);

  const renderStockDelta = (transfer: any) => {
    const units = transferUnits(transfer);
    return (
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/20 text-[9px] font-black">-{units}</Badge>
        <span className="max-w-28 truncate text-[10px] text-muted-foreground">{transfer.from?.name || '—'}</span>
        <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
        <Badge variant="outline" className="bg-success/10 text-success border-success/20 text-[9px] font-black">+{units}</Badge>
        <span className="max-w-28 truncate text-[10px] text-muted-foreground">{transfer.to?.name || '—'}</span>
      </div>
    );
  };

  const handleCreateTransfer = async () => {
    if (!canCreateTransfer) return;
    if (!newTransfer.fromId || !newTransfer.toId) {
      toast.error('Selecciona el origen y el destino de la transferencia');
      return;
    }
    const draftItems = newTransfer.items.filter((item) => item.productId);
    if (draftItems.length === 0) {
      toast.error('Agrega al menos un producto a la transferencia');
      return;
    }
    if (accountingPreflightLoading) {
      toast.info('Espera a que termine la validación contable');
      return;
    }
    if (!accountingPreflight?.ready) {
      toast.error(accountingPreflight?.errors?.join(' ') || 'Configura las cuentas contables de origen y destino antes de transferir');
      return;
    }

    // Validar cada artículo y resolver su variantId.
    const resolved: { product: any; variantId: string; quantity: number }[] = [];
    for (const item of draftItems) {
      const product = transferProducts.find((p: any) => p.id === item.productId);
      const variantId = item.variantId || (product?.variants?.length === 1 ? product.variants[0]?.id : '');
      if (!product || !variantId) {
        toast.error(`Selecciona la variante de "${product?.name || item.productId}" antes de transferir`);
        return;
      }
      const serialRequired = isSerialTracked(product);
      const quantity = serialRequired ? item.serials.length : Number(item.quantity || 0);
      if (quantity <= 0) {
        toast.error(`La cantidad de "${product.name}" debe ser mayor a cero`);
        return;
      }
      if (serialRequired && item.serials.length === 0) {
        toast.error(`Selecciona los IMEI/series de "${product.name}"`);
        return;
      }
      if (serialRequired && item.serials.length !== Number(item.quantity || 0)) {
        toast.error(`La cantidad de "${product.name}" debe coincidir con sus IMEI`);
        return;
      }
      const available = getAvailableOriginStock(item.productId, variantId);
      if (available !== null && quantity > available) {
        toast.error(`Stock insuficiente para "${product.name}". Disponible en el origen: ${available}.`);
        return;
      }
      resolved.push({ product, variantId, quantity });
    }

    // Agrupar por producto + variante para no transferir dos veces el mismo.
    const aggregated = new Map<string, { product: any; variantId: string; quantity: number }>();
    for (const entry of resolved) {
      const key = `${entry.product.id}|${entry.variantId}`;
      const prev = aggregated.get(key);
      if (prev) prev.quantity += entry.quantity;
      else aggregated.set(key, { product: entry.product, variantId: entry.variantId, quantity: entry.quantity });
    }

    setSaving(true);
    const actionToken = beginNotificationAction();
    try {
      // El backend valida stock y alcance de forma atómica. No usamos el stock
      // cacheado de la sucursal actual porque no contiene almacenes corporativos
      // ni existencias de otra sucursal autorizada.
      const checks: { product: any; variantId: string; quantity: number }[] = [];
      for (const entry of aggregated.values()) {
        checks.push(entry);
      }

      const finalAccountingPreflight = await inventoryService.getTransferAccountingPreflight(
        newTransfer.fromId,
        newTransfer.toId,
        {
          date: newTransfer.date,
          activeBranchId: activeTransferBranchId || undefined,
          items: checks.map((check) => ({ variantId: check.variantId, quantity: check.quantity })),
        },
      );
      setAccountingPreflight(finalAccountingPreflight);
      if (!finalAccountingPreflight.ready) {
      toast.error(finalAccountingPreflight.errors?.join(' ') || 'La transferencia no está lista para completarse');
        return;
      }

      // 2) Crear la transferencia con todos los artículos (el backend aplica stock automáticamente)
      await inventoryService.createTransfer({
        fromId: newTransfer.fromId,
        toId: newTransfer.toId,
        activeBranchId: activeTransferBranchId || undefined,
        destinationClientTenantId: locationById.get(newTransfer.toId)?.clientTenantId || undefined,
        businessUnitId: selectedFromLocation?.businessUnitId || locationById.get(newTransfer.toId)?.businessUnitId || undefined,
        reference: newTransfer.reference?.trim() || undefined,
        items: checks.map((c) => ({ variantId: c.variantId, quantity: c.quantity })),
      } as any);

      const totalUnits = checks.reduce((sum, c) => sum + c.quantity, 0);
      toast.success(`Transferencia creada con ${checks.length} ${checks.length === 1 ? 'producto' : 'productos'} (${totalUnits} unidades)`);
      completeNotificationAction(actionToken);
      setIsCreating(false);
      setSerialPickerItemKey(null);
      setSerialSearch('');
      setNewTransfer({
        fromId: '',
        toId: '',
        items: [],
        date: new Date().toISOString().split('T')[0],
        reference: '',
      });
      onRefresh();
    } catch (e: any) {
      toast.error(e.message || 'Error al crear transferencia');
      failNotificationAction(actionToken);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-4 border bg-card rounded-xl">
      <div className="flex min-w-0 flex-col gap-3 mb-4 md:flex-row md:items-center md:justify-between" data-tour="transfer-title">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1 sm:max-w-sm" data-tour="transfer-search">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input 
              placeholder="Buscar por guía o bodega..."
              className="pl-9 h-9"
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); onSearchChange?.(e.target.value); }}
            />
          </div>
        </div>
        {(canCreateTransfer || canEditTransferConfig) && (
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:flex-wrap md:items-center md:justify-end">
            {onGoToConfig && canEditTransferConfig && (
              <Button type="button" variant="outline" size="sm" onClick={onGoToConfig} className="h-10 w-full rounded-xl md:w-auto">
                <Settings2 className="mr-1 size-3.5" /> Configurar cuentas
              </Button>
            )}
            <Button type="button" variant="ghost" size="icon" onClick={() => setShowTutorial(true)} className="size-8 shrink-0 rounded-lg text-muted-foreground" aria-label="Cómo transferir inventario" title="Cómo transferir inventario">
              <CircleHelp className="size-4" />
            </Button>
            {canCreateTransfer && isCreating && (
              <div className="hidden items-center gap-1 lg:flex">
                <Button type="button" size="icon" variant="ghost" className="size-8 text-success" onClick={handleCreateTransfer} disabled={saving} aria-label="Guardar transferencia">
                  {saving ? <div className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Check className="size-4" />}
                </Button>
                <Button type="button" size="icon" variant="ghost" className="size-8 text-destructive" onClick={() => setIsCreating(false)} disabled={saving} aria-label="Cancelar transferencia">
                  <X className="size-4" />
                </Button>
              </div>
            )}
            {canCreateTransfer && <Button 
              size="sm" 
              className="h-10 w-full min-w-0 rounded-xl border border-primary/20 bg-primary px-4 text-[10px] font-black uppercase tracking-widest text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary/90 md:w-auto"
              onClick={() => setIsCreating(true)}
              disabled={isCreating}
              data-tour="transfer-new-btn"
              data-testid="inventory-transfer-new"
            >
              <Plus className="size-4" />
              Nueva Transferencia
            </Button>}
          </div>
        )}
      </div>

      {isCreating && newTransfer.fromId && newTransfer.toId && (
        <div className={`mb-4 flex items-start gap-2 rounded-xl border p-3 text-xs ${accountingPreflightLoading || accountingPreflight?.ready ? 'border-success/20 bg-success/5 text-success' : 'border-warning/25 bg-warning/5 text-warning'}`}>
          {accountingPreflightLoading ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" /> : accountingPreflight?.ready ? <Check className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
          <div>
            <p className="font-bold">{accountingPreflightLoading ? 'Validando la transferencia…' : accountingPreflight?.ready ? accountingPreflight.accountingConnected === false ? 'Transferencia operativa lista; conexión contable desactivada' : accountingPreflight.autoGenerationEnabled === false ? 'Transferencia operativa lista; generación global de asientos desactivada' : accountingPreflight.accountingMode === 'OPERATIONAL_ONLY' ? 'Movimiento listo; no requiere cuenta del almacén corporativo' : 'Origen y destino listos para contabilizar' : 'Transferencia no lista'}</p>
            {!accountingPreflightLoading && !accountingPreflight?.ready && <p className="mt-1 leading-5">{accountingPreflight?.errors?.join(' ') || 'Configura una cuenta de Inventario activa y posteable en el origen y el destino desde Inventario → Configuración.'}</p>}
          </div>
        </div>
      )}

      <div className={`grid min-w-0 grid-cols-1 gap-6 ${selectedTransfer ? 'lg:grid-cols-[13fr_7fr]' : 'lg:grid-cols-1'}`}>
        <div className="min-w-0">
          <div className="space-y-3 lg:hidden" data-tour="transfer-table">
            {isCreating && <Card className="rounded-2xl border-primary/30 bg-primary/5 p-4" data-tour="inventory-transfer-form-data">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2" data-tour="inventory-transfer-form-title"><div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-widest text-primary">Nueva transferencia</p><InventoryViewTutorial label="Cómo crear transferencia" targetPrefix="inventory-transfer-form" copy={{ data: { description: 'Selecciona origen, destino, productos, cantidades y fecha.' }, actions: { description: 'Guarda la transferencia para mover existencias entre almacenes.' } }} /></div><div className="flex gap-1" data-tour="inventory-transfer-form-actions"><Button type="button" variant="ghost" size="icon" className="size-8 text-success" onClick={handleCreateTransfer} disabled={saving} aria-label="Guardar transferencia" data-testid="inventory-transfer-save">{saving ? <div className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Check className="size-4" />}</Button><Button type="button" variant="ghost" size="icon" className="size-8 text-destructive" onClick={() => setIsCreating(false)} disabled={saving} aria-label="Cancelar transferencia"><X className="size-4" /></Button></div></div>
          <div className="grid gap-3 sm:grid-cols-2"><Select value={newTransfer.fromId} onValueChange={handleFromWarehouseChange}><SelectTrigger data-testid="inventory-transfer-source"><SelectValue placeholder="Almacén origen" /></SelectTrigger><SelectContent>{sourceTransferLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.kind === 'BODEGA' ? 'Bodega' : 'Almacén corporativo'} · {location.name}{location.branchName ? ` · ${location.branchName}` : ''}</SelectItem>)}</SelectContent></Select><Select value={newTransfer.toId} onValueChange={(value) => setNewTransfer({ ...newTransfer, toId: value })}><SelectTrigger data-testid="inventory-transfer-destination"><SelectValue placeholder="Almacén destino" /></SelectTrigger><SelectContent>{transferLocations.filter((location) => location.id !== newTransfer.fromId).map((location) => <SelectItem key={location.id} value={location.id}>{location.kind === 'BODEGA' ? 'Bodega' : 'Almacén corporativo'} · {location.name}{location.branchName ? ` · ${location.branchName}` : ''}</SelectItem>)}</SelectContent></Select><div className="flex flex-col gap-2 sm:col-span-2">{newTransfer.items.map((item) => <TransferItemEditor key={item.key} item={item} itemProduct={transferProducts.find((p: any) => p.id === item.productId)} itemSerialRequired={isSerialTracked(transferProducts.find((p: any) => p.id === item.productId))} productOptions={productOptions} saving={saving} emptyMessage={newTransfer.fromId ? 'No hay productos en este almacén.' : 'Selecciona primero el almacén.'} onProductChange={(value) => handleItemProductChange(item.key, value)} onVariantChange={(variantId) => updateItem(item.key, { variantId })} onQuantityChange={(quantity) => updateItem(item.key, { quantity })} onOpenSerials={() => { setSerialPickerItemKey(item.key); setSerialSearch(''); }} onRemove={() => removeItem(item.key)} />)}<Button type="button" variant="outline" size="sm" className="h-8 w-fit gap-1 text-[10px] uppercase tracking-wider" onClick={addItem} disabled={saving || !newTransfer.fromId} data-testid="inventory-transfer-add-item"><Plus className="size-3.5" /> Agregar producto</Button></div><Input className="sm:col-span-2" type="date" value={newTransfer.date} onChange={(event) => setNewTransfer({ ...newTransfer, date: event.target.value })} /><Input className="sm:col-span-2" placeholder="Referencia / motivo (opcional)" value={newTransfer.reference} onChange={(event) => setNewTransfer({ ...newTransfer, reference: event.target.value })} data-testid="inventory-transfer-reference" /></div>
        </Card>}
        {filteredTransfers.length === 0 && !isCreating ? <Card className="rounded-2xl border-dashed p-8 text-center text-muted-foreground"><Truck className="mx-auto mb-2 size-9 opacity-20" /><p>No hay transferencias</p></Card> : filteredTransfers.map((transfer: any) => { const statusLabel = getTransferStatusLabel(transfer.status); const isOpening = String(openingId) === String(transfer.id); return <Card key={transfer.id} aria-busy={isOpening || undefined} data-detail-opening={isOpening ? 'true' : undefined} className="min-w-0 cursor-pointer rounded-2xl border-border/50 bg-card/70 p-4 shadow-sm transition-colors hover:bg-muted/30" onClick={() => openTransfer(transfer)}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex min-w-0 items-center gap-2"><p className="truncate font-mono font-bold">{transfer.number}</p>{isOpening && <span role="status" className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-primary"><Loader2 className="size-3 animate-spin" /> Abriendo…</span>}</div><p className="mt-1 text-xs text-muted-foreground">{formatDateOnly(transfer.date)}</p></div><Badge variant="outline" className="shrink-0 bg-success/10 text-[9px] font-black uppercase tracking-widest text-success"><Check className="mr-1 size-3" /> {statusLabel}</Badge></div><div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-border/40 pt-3 text-xs"><div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60">Origen</p><p className="truncate font-medium">{transfer.from?.name || '—'}</p></div><ArrowRight className="size-4" /><div className="min-w-0 text-right"><p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60">Destino</p><p className="truncate font-medium">{transfer.to?.name || '—'}</p></div></div><div className="mt-3 flex justify-between border-t border-border/40 pt-3 text-xs text-muted-foreground"><div className="flex flex-wrap items-center gap-1.5">{renderStockDelta(transfer)}</div></div></Card>; })}
      </div>

      <div className="hidden overflow-x-auto rounded-lg border lg:block" data-tour="transfer-table">
        <Table responsiveCards={false}>
          <TableHeader>
            <TableRow className="bg-muted/50 border-b border-border/50">
              <TableHead className="font-black text-[10px] uppercase tracking-widest w-28">Guía</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest">Origen</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest text-center">→</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest">Destino</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest text-center min-w-96">Items</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest w-40">Fecha</TableHead>
              <TableHead className="font-black text-[10px] uppercase tracking-widest w-36">Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isCreating && (
              <TableRow className="bg-info/5">
                <TableCell className="text-xs text-muted-foreground" data-tour="inventory-transfer-form-title"><div className="flex items-center justify-between gap-1"><span>Auto</span><InventoryViewTutorial compact label="Cómo crear transferencia" targetPrefix="inventory-transfer-form" copy={{ data: { description: 'Selecciona origen, destino, productos, cantidades y fecha.' }, actions: { description: 'Guarda la transferencia para mover existencias entre almacenes.' } }} /></div></TableCell>
                <TableCell data-tour="inventory-transfer-form-data">
                  <Select value={newTransfer.fromId} onValueChange={handleFromWarehouseChange}>
                    <SelectTrigger className="h-8 text-xs" data-testid="inventory-transfer-source"><SelectValue placeholder="Origen" /></SelectTrigger>
                    <SelectContent>
                      {sourceTransferLocations.map((location) => <SelectItem key={location.id} value={location.id}>{location.kind === 'BODEGA' ? 'Bodega' : 'Almacén corporativo'} · {location.name}{location.branchName ? ` · ${location.branchName}` : ''}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell className="text-center"><ArrowRight className="size-4 mx-auto text-muted-foreground" /></TableCell>
                <TableCell>
                  <Select value={newTransfer.toId} onValueChange={(v) => setNewTransfer({...newTransfer, toId: v})}>
                    <SelectTrigger className="h-8 text-xs" data-testid="inventory-transfer-destination"><SelectValue placeholder="Destino" /></SelectTrigger>
                    <SelectContent>
                      {transferLocations.filter((location) => location.id !== newTransfer.fromId).map((location) => <SelectItem key={location.id} value={location.id}>{location.kind === 'BODEGA' ? 'Bodega' : 'Almacén corporativo'} · {location.name}{location.branchName ? ` · ${location.branchName}` : ''}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <div className="flex min-w-72 flex-col gap-2">
                    {newTransfer.items.map((item) => {
                      const itemProduct = transferProducts.find((p: any) => p.id === item.productId);
                      return (
                        <TransferItemEditor
                          key={item.key}
                          item={item}
                          itemProduct={itemProduct}
                          itemSerialRequired={isSerialTracked(itemProduct)}
                          productOptions={productOptions}
                          saving={saving}
                          emptyMessage={newTransfer.fromId ? 'No hay productos en este almacén.' : 'Selecciona primero el almacén.'}
                          onProductChange={(value) => handleItemProductChange(item.key, value)}
                          onVariantChange={(variantId) => updateItem(item.key, { variantId })}
                          onQuantityChange={(quantity) => updateItem(item.key, { quantity })}
                          onOpenSerials={() => { setSerialPickerItemKey(item.key); setSerialSearch(''); }}
                          onRemove={() => removeItem(item.key)}
                        />
                      );
                    })}
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 w-fit gap-1 text-[10px] uppercase tracking-wider"
                      onClick={addItem}
                      disabled={saving || !newTransfer.fromId}
                      data-testid="inventory-transfer-add-item"
                    >
                      <Plus className="size-3.5" /> Agregar producto
                    </Button>
                  </div>
                </TableCell>
                <TableCell>
                  <Input 
                    type="date" 
                    value={newTransfer.date} 
                    onChange={(e) => setNewTransfer({...newTransfer, date: e.target.value})}
                    className="h-8 text-xs w-full min-w-[130px] pr-2"
                  />
                  <Input
                    placeholder="Referencia (opcional)"
                    value={newTransfer.reference}
                    onChange={(e) => setNewTransfer({...newTransfer, reference: e.target.value})}
                    className="mt-2 h-8 text-xs"
                    data-testid="inventory-transfer-reference"
                  />
                </TableCell>
              </TableRow>
            )}
            
            {filteredTransfers.length === 0 && !isCreating ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                  <Truck className="size-10 mx-auto mb-2 opacity-20" />
                  <p className="font-medium">No hay transferencias</p>
                </TableCell>
              </TableRow>
            ) : (
              filteredTransfers.map((trf: any) => (
                  <TableRow key={trf.id} aria-busy={String(openingId) === String(trf.id) || undefined} data-detail-opening={String(openingId) === String(trf.id) ? 'true' : undefined} className="group cursor-pointer hover:bg-muted/30" onClick={() => openTransfer(trf)}>
                    <TableCell className="font-mono text-xs"><span className="inline-flex items-center gap-2">{trf.number}{String(openingId) === String(trf.id) && <span role="status" className="inline-flex items-center gap-1 font-sans text-[9px] font-black uppercase tracking-wider text-primary"><Loader2 className="size-3 animate-spin" /> Abriendo…</span>}</span></TableCell>
                    <TableCell className="text-sm">{trf.from?.name || '-'}</TableCell>
                    <TableCell className="text-center"><ArrowRight className="size-4 mx-auto text-muted-foreground" /></TableCell>
                    <TableCell className="text-sm">{trf.to?.name || '-'}</TableCell>
                    <TableCell className="text-center">
                      {renderStockDelta(trf)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDateOnly(trf.date)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-[9px] font-black uppercase tracking-widest ${transferStatusTone(trf.status)}`}>
                        {String(trf.status).toUpperCase() === 'COMPLETED' && <Check className="mr-1 size-3" />}{getTransferStatusLabel(trf.status)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                )
              ))
            }
          </TableBody>
        </Table>
      </div>

      <div className="mt-3 flex flex-col gap-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground sm:flex-row sm:items-center sm:justify-between" data-tour="transfer-pagination">
        {pagination?.total ?? filteredTransfers.length} transferencias
        {pagination && (
          <span className="inline-flex flex-wrap items-center gap-2 normal-case tracking-normal sm:ml-4">
            <select value={pagination.pageSize} onChange={(event) => pagination.onPageSizeChange(Number(event.target.value) as 50 | 100 | 200)} className="h-7 rounded border bg-background px-1 font-bold text-foreground">
              {[50, 100, 200].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
            <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => pagination.onPageChange(Math.max(1, pagination.page - 1))} disabled={pagination.page <= 1}>‹</button>
            <span>Pág. {pagination.page}/{pagination.totalPages}</span>
            <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" onClick={() => pagination.onPageChange(Math.min(pagination.totalPages, pagination.page + 1))} disabled={pagination.page >= pagination.totalPages}>›</button>
          </span>
        )}
      </div>
        </div>
        {selectedTransfer && (
          <div className="min-w-0 space-y-3">
            <TransferApprovalActions
              key={selectedTransfer.id}
              transfer={selectedTransfer}
              onResolved={(status) => { setSelectedTransfer((current: any) => (current ? { ...current, status } : current)); onRefresh(); }}
            />
            <InventoryDetailPanel
              kind="transfer"
              data={selectedTransfer}
              onClose={() => setSelectedTransfer(null)}
            />
          </div>
        )}
      </div>
      <Dialog open={serialPickerItemKey !== null} onOpenChange={(open) => { if (!open) setSerialPickerItemKey(null); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader data-tour="inventory-transfer-serial-title">
            <DialogTitle>Seleccionar IMEI / Series{serialProduct?.name ? ` · ${serialProduct.name}` : ''}</DialogTitle>
            <DialogDescription>
              Selecciona los IMEI disponibles de la ubicación origen para la transferencia.
            </DialogDescription>
            <InventoryViewTutorial label="Cómo asignar IMEI o series" targetPrefix="inventory-transfer-serial" copy={{ data: { description: 'Busca y marca las series disponibles de la ubicación origen.' }, actions: { description: 'Confirma la selección para asociarla a la transferencia.' } }} />
          </DialogHeader>
          <div className="space-y-3" data-tour="inventory-transfer-serial-data">
            <Input
              value={serialSearch}
              onChange={(e) => setSerialSearch(e.target.value)}
              placeholder="Buscar IMEI..."
              className="h-9 text-xs"
            />
            <div className="max-h-72 overflow-auto rounded-md border p-2 space-y-1">
              {getAvailableSerials(serialItem?.productId || '')
                .filter((item) => !serialSearch || String(item.number || '').toLowerCase().includes(serialSearch.toLowerCase()))
                .map((item) => {
                  const checked = (serialItem?.serials || []).includes(item.number);
                  return (
                    <label key={item.id} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-muted/40 cursor-pointer">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => {
                            if (!serialPickerItemKey) return;
                            const next = v
                              ? [...new Set([...(serialItem?.serials || []), item.number])]
                              : (serialItem?.serials || []).filter((n) => n !== item.number);
                            updateItem(serialPickerItemKey, { serials: next, quantity: next.length || 1 });
                          }}
                        />
                        <span className="text-xs font-mono">{item.number}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">{item.warehouseName || '-'}</span>
                    </label>
                  );
                })}
              {getAvailableSerials(serialItem?.productId || '').length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-3">No hay seriales disponibles para este producto.</p>
              )}
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Seleccionados</span>
              <Badge variant="outline">{(serialItem?.serials || []).length}</Badge>
            </div>
          </div>
          <DialogFooter data-tour="inventory-transfer-serial-actions">
            <Button variant="outline" onClick={() => setSerialPickerItemKey(null)}>Cerrar</Button>
            <Button
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
              onClick={() => setSerialPickerItemKey(null)}
            >
              Confirmar selección
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {showTutorial && <GuidedTour steps={TRANSFER_TOUR_STEPS} onClose={() => setShowTutorial(false)} title="Transferencias" />}
    </Card>
  );
}
