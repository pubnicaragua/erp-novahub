/**
 * Convierte un registro de auditoría en frases y tablas legibles en español.
 * Solo cambia la presentación: no oculta ni modifica registros.
 */

export interface AuditHumanInput {
  action?: string | null;
  module?: string | null;
  entity?: string | null;
  entityId?: string | null;
  entityLabel?: string | null;
  recordLabel?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  description?: string | null;
  result?: string | null;
  endpoint?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  changedFields?: unknown;
  metadata?: unknown;
  details?: unknown;
}

type Rec = Record<string, unknown>;
/** [nombre, es femenino] */
type Noun = [string, boolean];

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const TECHNICAL = /(endpoint|metadata|correlation|user.?agent|ip.?address|https?:\/\/|\/api\/|\b(?:GET|POST|PUT|PATCH|DELETE)\b)/;
const HTTP_DESCRIPTION = /^(GET|POST|PUT|PATCH|DELETE)\s+(\/\S*)/;
const AUTO_DESCRIPTION = /^[A-Z0-9_]+ [A-Z0-9_-]+( · .*)?$/;
const SENSITIVE_KEY = /(password|passwd|passcode|secret|token|authorization|cookie|api[_-]?key|private[_-]?key|signing[_-]?key|encryption[_-]?key|otp|jwt|cvv|^pass$|^pin$)/i;

const isRec = (value: unknown): value is Rec => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function asRec(value: unknown): Rec | null {
  if (isRec(value)) return value;
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRec(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, Noun> = {
  USER: ['usuario', false], CUSTOMER: ['cliente', false], ESTIMATE: ['cotización', true], SALES_ORDER: ['orden de venta', true],
  INVOICE: ['factura', true], RECURRING_INVOICE: ['factura recurrente', true], PAYMENT_RECEIVED: ['pago recibido', false],
  CREDIT_NOTE: ['nota de crédito', true], SALES_RETURN: ['devolución de venta', true], PURCHASE_ORDER: ['orden de compra', true],
  PURCHASE_RECEIPT: ['recepción de compra', true], SUPPLIER_INVOICE: ['factura de proveedor', true], PAYMENT_MADE: ['pago a proveedor', false],
  SUPPLIER_CREDIT: ['crédito de proveedor', false], SUPPLIER: ['proveedor', false], SUPPLIER_PRICE: ['precio de proveedor', false],
  EXPENSE: ['gasto', false], RECURRING_EXPENSE: ['gasto recurrente', false], RECURRING_SUPPLIER_INVOICE: ['factura recurrente de proveedor', true],
  PURCHASE_REQUEST: ['solicitud de compra', true], PURCHASE_MANAGEMENT: ['gestión de compra', true], PRODUCT: ['producto', false],
  CATEGORY: ['categoría', true], WAREHOUSE: ['bodega', true], ROLE: ['rol', false], EMPLOYEE: ['empleado', false],
  ACCOUNTING_TRANSACTION: ['movimiento contable', false], JOURNAL_ENTRY: ['asiento contable', false], ACCOUNTING_PERIOD: ['período contable', false],
  ACCOUNTING_CONFIG: ['configuración contable', true], FINANCIAL_ACCOUNT: ['cuenta financiera', true], FINANCIAL_INCOME: ['ingreso', false],
  FINANCIAL_EXPENSE: ['egreso', false], BANK_RECONCILIATION: ['conciliación bancaria', true], FIXED_ASSET: ['activo fijo', false],
  COMPANY_ASSET: ['activo de la empresa', false], ATTENDANCE: ['asistencia', true], DEPARTMENT: ['departamento', false], POSITION: ['puesto', false],
  TASK: ['tarea', true], EVENT: ['evento', false], REMINDER: ['recordatorio', false], ACTIVITY_LOG: ['bitácora', true], PROJECT: ['proyecto', false],
  MILESTONE: ['hito', false], BUDGET_LINE: ['partida presupuestaria', true], PROJECT_COST: ['costo de proyecto', false],
  PROJECT_MEMBER: ['miembro de proyecto', false], PROJECT_DOCUMENT: ['documento de proyecto', false], TICKET: ['ticket', false],
  TRACKING_SHIPMENT: ['envío', false], TRACKING_EVENT: ['evento de envío', false], RECEIVED_PACKAGE: ['paquete recibido', false],
  INTL_PACKAGE: ['paquete internacional', false], INTL_CONTAINER: ['contenedor', false], RESTAURANT_ORDER: ['orden de restaurante', true],
  RESTAURANT_TABLE: ['mesa', true], RESTAURANT_MENU_ITEM: ['producto del menú', false], RESTAURANT_MENU_CATEGORY: ['categoría del menú', true],
  PRICE_LIST: ['lista de precios', true], 'PRICE-LIST': ['lista de precios', true], PRICE_LIST_ITEM: ['precio de lista', false],
  SALES_PROSPECT: ['prospecto', false], ENTERPRISE_GROUP: ['grupo empresarial', false], EXPENSE_CATEGORY: ['categoría de gasto', true],
  COST_CENTER: ['centro de costo', false], BUDGET_ITEM: ['partida de presupuesto', true], TAX_CATALOG: ['impuesto', false],
  CUSTOMER_OPENING_BALANCE: ['saldo inicial de cliente', false], SUPPLIER_OPENING_BALANCE: ['saldo inicial de proveedor', false],
  CUSTOMER_BALANCE_ADJUSTMENT: ['ajuste de saldo de cliente', false],
};

/** Recursos de las rutas (para los registros automáticos). */
const RESOURCES: Record<string, Noun> = {
  'sales/orders': ['orden de venta', true], 'sales/estimates': ['cotización', true], 'sales/quotes': ['cotización', true],
  'sales/invoices': ['factura', true], 'sales/payments': ['pago recibido', false], 'sales/credit-notes': ['nota de crédito', true],
  'sales/returns': ['devolución de venta', true], 'sales/customers': ['cliente', false], 'purchases/orders': ['orden de compra', true],
  'purchases/receipts': ['recepción de compra', true], 'purchases/invoices': ['factura de proveedor', true],
  'purchases/payments': ['pago a proveedor', false], 'purchases/requests': ['solicitud de compra', true],
  'purchases/expenses': ['gasto', false], 'purchases/suppliers': ['proveedor', false], 'restaurant/orders': ['orden de restaurante', true],
  'inventory/transfers': ['traslado de inventario', false], 'inventory/adjustments': ['ajuste de inventario', false],
  'inventory/movements': ['movimiento de inventario', false], 'inventory/audits': ['conteo de inventario', false],
  'accounting/journal': ['asiento contable', false], 'accounting/journals': ['asiento contable', false],
  'accounting/journal-entries': ['asiento contable', false], 'accounting/accounts': ['cuenta contable', true],
  products: ['producto', false], customers: ['cliente', false], clients: ['cliente', false], suppliers: ['proveedor', false],
  providers: ['proveedor', false], invoices: ['factura', true], expenses: ['gasto', false], categories: ['categoría', true],
  warehouses: ['bodega', true], users: ['usuario', false], roles: ['rol', false], employees: ['empleado', false],
  departments: ['departamento', false], positions: ['puesto', false], tasks: ['tarea', true], events: ['evento', false],
  reminders: ['recordatorio', false], projects: ['proyecto', false], tickets: ['ticket', false], 'support-tickets': ['ticket', false],
  shipments: ['envío', false], contracts: ['contrato', false], 'price-lists': ['lista de precios', true], accounts: ['cuenta', true],
  documents: ['documento', false], notifications: ['notificación', true], branding: ['imagen de la empresa', true],
};

/** [pasado, infinitivo]; el espacio final con "de"/"a" se contrae con el artículo. */
const VERBS: Record<string, [string, string]> = {
  CREATE: ['creó', 'crear'], CREATED: ['creó', 'crear'], UPDATE: ['editó', 'editar'], UPDATED: ['editó', 'editar'],
  DELETE: ['eliminó', 'eliminar'], DELETED: ['eliminó', 'eliminar'], ARCHIVE: ['archivó', 'archivar'], ARCHIVED: ['archivó', 'archivar'],
  RESTORE: ['restauró', 'restaurar'], DEACTIVATED: ['desactivó', 'desactivar'], APPROVE: ['aprobó', 'aprobar'], APPROVED: ['aprobó', 'aprobar'],
  REJECT: ['rechazó', 'rechazar'], REJECTED: ['rechazó', 'rechazar'], CANCEL: ['anuló', 'anular'], CANCELLED: ['anuló', 'anular'],
  VOID: ['anuló', 'anular'], VOIDED: ['anuló', 'anular'], REVERSE: ['reversó', 'reversar'], REVERSED: ['reversó', 'reversar'],
  POST: ['contabilizó', 'contabilizar'], POSTED: ['contabilizó', 'contabilizar'], CONFIRM: ['confirmó', 'confirmar'],
  CLOSE: ['cerró', 'cerrar'], CLOSE_EXCEPTION: ['cerró con excepción', 'cerrar con excepción'], REOPEN: ['reabrió', 'reabrir'],
  REOPENED: ['reabrió', 'reabrir'], MOVE: ['movió', 'mover'], SEND: ['envió', 'enviar'], SUBMITTED: ['envió', 'enviar'],
  COMPLETE: ['completó', 'completar'], COMPLETED: ['completó', 'completar'], REISSUE: ['reemitió', 'reemitir'], REISSUED: ['reemitió', 'reemitir'],
  DUPLICATE: ['duplicó', 'duplicar'], CONVERT: ['convirtió', 'convertir'], RECEIVE: ['recibió', 'recibir'], PAY: ['pagó', 'pagar'],
  PAYMENT: ['registró un pago en', 'registrar un pago en'], STATUS_CHANGE: ['cambió el estado de', 'cambiar el estado de'],
  STATUS_CHANGED: ['cambió el estado de', 'cambiar el estado de'], STATUS: ['cambió el estado de', 'cambiar el estado de'],
  SENT_TO_CORRECT: ['envió a corregir', 'enviar a corregir'], COMMENT_ADDED: ['comentó en', 'comentar en'],
  ATTACHMENT_ADDED: ['adjuntó un archivo a', 'adjuntar un archivo a'], ATTACHMENT_REMOVED: ['quitó un archivo de', 'quitar un archivo de'],
};

const ROUTE_VERBS: Record<string, string> = {
  cancel: 'CANCEL', annul: 'CANCEL', void: 'VOID', confirm: 'CONFIRM', approve: 'APPROVE', authorize: 'APPROVE', reject: 'REJECT',
  send: 'SEND', post: 'POST', reverse: 'REVERSE', close: 'CLOSE', reopen: 'REOPEN', archive: 'ARCHIVE', restore: 'RESTORE',
  duplicate: 'DUPLICATE', convert: 'CONVERT', receive: 'RECEIVE', pay: 'PAY', payments: 'PAYMENT', status: 'STATUS_CHANGE',
  complete: 'COMPLETE', reissue: 'REISSUE', move: 'MOVE', comments: 'COMMENT_ADDED', attachments: 'ATTACHMENT_ADDED',
};

const FAILURE_REASONS: Record<string, string> = {
  '400': 'los datos no eran válidos', '401': 'la sesión no era válida', '403': 'no tenía permiso', '404': 'el registro no se encontró',
  '409': 'había un conflicto (ya existía o había cambiado)', '413': 'el archivo era demasiado grande', '422': 'los datos no eran válidos',
  '429': 'hubo demasiados intentos seguidos', '500': 'hubo un error del sistema', INVALID_CREDENTIALS: 'correo o contraseña incorrectos',
};

export type AuditOutcome = 'success' | 'failure' | 'review';

/** Valor para el filtro «solo fallidos». */
export const FAILURE_RESULTS = 'FAILURE,DENIED,ERROR';

export function auditOutcome(result?: string | null): AuditOutcome {
  const value = String(result || 'SUCCESS').toUpperCase();
  if (value === 'SUCCESS' || value === 'OK' || value === 'CREATED') return 'success';
  return FAILURE_RESULTS.split(',').includes(value) ? 'failure' : 'review';
}

export function auditFailureReason(log: AuditHumanInput): string | null {
  if (auditOutcome(log.result) !== 'failure') return null;
  const metadata = asRec(log.metadata);
  return FAILURE_REASONS[String(metadata?.error ?? metadata?.reason ?? '')] || null;
}

const isId = (segment: string) => UUID.test(segment) || /^\d+$/.test(segment) || /^(?=.*\d)[0-9a-f-]{8,}$/i.test(segment) || /^c[a-z0-9]{20,}$/i.test(segment);

/** Datos de la ruta, solo para registros automáticos (sin evento propio del módulo). */
function routeInfo(log: AuditHumanInput) {
  const metadata = asRec(log.metadata);
  const match = HTTP_DESCRIPTION.exec(String(log.description || '').trim());
  if (!metadata?.fallback && !match) return null;
  const method = String(metadata?.method || match?.[1] || '').toUpperCase();
  const path = String(metadata?.path || match?.[2] || log.endpoint || '').split('?')[0];
  const segments = path.split('/').filter(Boolean);
  if (segments[0]?.toLowerCase() === 'api') segments.shift();
  const controller = segments[0]?.toLowerCase() || '';
  const second = segments[1] && !isId(segments[1]) ? segments[1].toLowerCase() : '';
  const pair = second ? `${controller}/${second}` : '';
  const noun = RESOURCES[pair] || RESOURCES[second] || RESOURCES[controller] || null;
  const consumed = RESOURCES[pair] || RESOURCES[second] ? 2 : 1;
  const rest = segments.slice(consumed);
  const last = rest.length && !isId(rest[rest.length - 1]) ? rest[rest.length - 1].toLowerCase() : '';
  return { method, noun, last, onExisting: rest.some(isId) };
}

const LABEL_KEYS = ['number', 'documentNumber', 'invoiceNumber', 'orderNumber', 'receiptNumber', 'estimateNumber', 'auditNumber', 'name', 'title', 'subject', 'employeeNumber'];

function readable(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!text || text === '[REDACTED]' || UUID.test(text) || TECHNICAL.test(text) || /^Registro de /i.test(text)) return null;
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

/** Número o nombre del documento afectado, si el registro lo trae. */
export function auditDocumentLabel(log: AuditHumanInput): string | null {
  for (const candidate of [log.entityLabel, log.recordLabel]) {
    const text = readable(candidate);
    if (text) return text;
  }
  const metadata = asRec(log.metadata);
  for (const source of [log.afterData, log.beforeData, metadata?.submittedData, log.details]) {
    const record = asRec(source);
    if (!record) continue;
    for (const target of [record, asRec(record.data)]) {
      for (const key of LABEL_KEYS) {
        const text = readable(target?.[key]);
        if (text) return text;
      }
    }
  }
  return null;
}

function contract(text: string) {
  return text.replace(/\bde el\b/g, 'del').replace(/\ba el\b/g, 'al');
}

export function auditNoun(log: AuditHumanInput): Noun {
  const route = routeInfo(log);
  return route?.noun || ENTITIES[String(log.entity || '').toUpperCase()] || ['registro', false];
}

export function auditActorName(log: AuditHumanInput): string {
  const email = String(log.action || '').toUpperCase() === 'LOGIN_FAILED' ? readable(log.entityLabel) : null;
  return log.actorName?.trim() || log.actorEmail?.trim() || email || 'El sistema';
}

/** Qué se hizo, sin el nombre de la persona. Ej.: «anuló la factura FAC-001». */
export function auditWhat(log: AuditHumanInput, moduleLabel?: string): string {
  const action = String(log.action || '').toUpperCase();
  const failed = auditOutcome(log.result) === 'failure';
  const inModule = moduleLabel && moduleLabel !== '—' ? ` en ${moduleLabel}` : '';
  if (action === 'LOGIN') return failed ? 'intentó iniciar sesión' : 'inició sesión';
  if (action === 'LOGIN_FAILED') return 'intentó iniciar sesión';
  if (action === 'LOGOUT') return 'cerró sesión';
  if (action === 'SESSION_TAKEOVER') return 'inició sesión y se cerró otra sesión que tenía abierta';
  if (action === 'ACCESS_DENIED') return 'intentó usar una función sin tener permiso';
  if (action === 'IMPERSONATE_ENTER') return 'ingresó a una sucursal';

  const route = routeInfo(log);
  const [noun, feminine] = auditNoun(log);
  const label = auditDocumentLabel(log);
  const known = noun !== 'registro';
  const object = (definite: boolean) => {
    const article = definite ? (feminine ? 'la' : 'el') : (feminine ? 'una' : 'un');
    return `${article} ${noun}${label ? ` ${label}` : ''}${known ? '' : inModule}`;
  };
  if (action === 'IMPORT' || action === 'IMPORTED') return `${failed ? 'intentó importar' : 'importó'} datos${known ? ` de ${noun}` : inModule}`;
  if (action === 'EXPORT') return `${failed ? 'intentó exportar' : 'exportó'} datos${known ? ` de ${noun}` : inModule}`;

  let code = action;
  if (route && route.method !== 'DELETE') {
    // El interceptor llama «creación» a todo POST; la ruta dice qué se hizo en realidad.
    if (ROUTE_VERBS[route.last]) code = ROUTE_VERBS[route.last];
    else if (route.method === 'POST' && route.onExisting) code = 'UPDATE';
  }
  const verb = VERBS[code];
  if (!verb) return `registró una actividad sobre ${object(Boolean(label))}`;
  const definite = Boolean(label) || !(code === 'CREATE' || code === 'CREATED');
  return contract(`${failed ? `intentó ${verb[1]}` : verb[0]} ${object(definite)}`);
}

export function auditSentence(log: AuditHumanInput, moduleLabel?: string): string {
  const reason = auditFailureReason(log);
  const failed = auditOutcome(log.result) === 'failure';
  const tail = failed ? (reason ? `, pero no se pudo: ${reason}` : ', pero no se pudo') : '';
  return `${auditActorName(log)} ${auditWhat(log, moduleLabel)}${tail}.`;
}

/** Descripción escrita por el módulo, si aporta algo legible. */
export function auditNote(log: AuditHumanInput): string | null {
  const raw = String(log.description || '').trim();
  if (!raw || raw.startsWith('{') || AUTO_DESCRIPTION.test(raw) || HTTP_DESCRIPTION.test(raw) || TECHNICAL.test(raw) || UUID.test(raw)) return null;
  return raw;
}

const FIELD_LABELS: Record<string, string> = {
  code: 'Código', number: 'Número', name: 'Nombre', firstName: 'Nombres', lastName: 'Apellidos', title: 'Título', subject: 'Asunto',
  description: 'Descripción', notes: 'Notas', note: 'Nota', reason: 'Motivo', commercialNote: 'Nota comercial', isActive: 'Activo',
  isEnabled: 'Habilitado', status: 'Estado', type: 'Tipo', attributes: 'Atributos', quantity: 'Cantidad', price: 'Precio',
  unitPrice: 'Precio unitario', salePrice: 'Precio de venta', costPrice: 'Costo', cost: 'Costo', total: 'Total', subtotal: 'Subtotal',
  discount: 'Descuento', tax: 'Impuesto', taxRate: 'Tasa de impuesto', amount: 'Monto', balance: 'Saldo', salary: 'Salario',
  currency: 'Moneda', exchangeRate: 'Tasa de cambio', date: 'Fecha', issueDate: 'Fecha de emisión', dueDate: 'Vence',
  postedAt: 'Contabilizado el', voidedAt: 'Anulado el', startDate: 'Fecha de inicio', endDate: 'Fecha final', email: 'Correo',
  phone: 'Teléfono', address: 'Dirección', ruc: 'RUC', taxId: 'Identificación fiscal', priority: 'Prioridad', assignedTo: 'Responsable',
  role: 'Rol', customRole: 'Rol', permissions: 'Permisos', branch: 'Sucursal', warehouse: 'Bodega', warehouses: 'Bodegas',
  customer: 'Cliente', supplier: 'Proveedor', seller: 'Vendedor', category: 'Categoría', product: 'Producto', account: 'Cuenta',
  items: 'Líneas', lines: 'Líneas', paymentMethod: 'Forma de pago', paymentTerms: 'Condición de pago', creditLimit: 'Límite de crédito',
  creditDays: 'Días de crédito', reference: 'Referencia', manualReference: 'Referencia manual', trackingCode: 'Código de seguimiento',
  employeeNumber: 'Número de empleado', stock: 'Existencia', systemStock: 'Existencia en sistema', countedStock: 'Existencia contada',
  password: 'Contraseña', difference: 'Diferencia', unit: 'Unidad', sku: 'SKU', isCurrent: 'Versión vigente', level: 'Nivel', parent: 'Cuenta padre',
};

const VALUE_LABELS: Record<string, string> = {
  DRAFT: 'Borrador', PENDING: 'Pendiente', APPROVED: 'Aprobado', REJECTED: 'Rechazado', CANCELLED: 'Anulado', CANCELED: 'Anulado',
  VOIDED: 'Anulado', VOID: 'Anulado', PAID: 'Pagado', UNPAID: 'Sin pagar', PARTIAL: 'Parcial', PARTIALLY_PAID: 'Pagado parcialmente',
  OVERDUE: 'Vencido', SENT: 'Enviado', CONFIRMED: 'Confirmado', COMPLETED: 'Completado', ACTIVE: 'Activo', INACTIVE: 'Inactivo',
  OPEN: 'Abierto', CLOSED: 'Cerrado', POSTED: 'Contabilizado', IN_PROGRESS: 'En progreso', ARCHIVED: 'Archivado', PUBLISHED: 'Publicado',
  RECEIVED: 'Recibido', DELIVERED: 'Entregado', LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', URGENT: 'Urgente', CASH: 'Efectivo',
  CREDIT: 'Crédito', TRANSFER: 'Transferencia', CHECK: 'Cheque', CARD: 'Tarjeta',
};

const HIDDEN_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', 'operationMethod', 'fallback', 'method', 'path', 'ip', 'userAgent', 'correlationId', 'submittedData', 'source', 'error', 'changedFields', 'fields_updated', 'before', 'after', 'changes']);
const REFERENCE_KEY = /[a-z0-9](Id|Ids)$/;
const MONEY_KEY = /(total|amount|price|cost|salary|balance|subtotal|tax$|discount$|limit)/i;
const HIDDEN_VALUE = 'Dato protegido';

export function auditFieldLabel(key: string): string {
  const parts = key.split('.');
  const last = parts[parts.length - 1];
  const base = REFERENCE_KEY.test(last) ? last.replace(/(Id|Ids)$/, '') : last;
  const known = FIELD_LABELS[last] || FIELD_LABELS[base];
  const text = known || base.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function auditValue(value: unknown, key = '', depth = 0): string {
  if (SENSITIVE_KEY.test(key) || value === '[REDACTED]') return HIDDEN_VALUE;
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (MONEY_KEY.test(key) && (typeof value === 'number' || (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)))) {
    return Number(value).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (value === '[DEEP]') return '(más detalle)';
    if (VALUE_LABELS[value]) return VALUE_LABELS[value];
    if (UUID.test(value) && value.length === 36) return '(referencia interna)';
    const date = /^(\d{4})-(\d{2})-(\d{2})(T(\d{2}):(\d{2}).*)?$/.exec(value);
    if (date) {
      if (!date[4] || (date[5] === '00' && date[6] === '00')) return `${date[3]}/${date[2]}/${date[1]}`;
      const instant = new Date(value);
      if (!Number.isNaN(instant.getTime())) return new Intl.DateTimeFormat('es-NI', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Managua' }).format(instant);
    }
    return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return 'Ninguno';
    if (value.every((item) => !isRec(item) && !Array.isArray(item))) {
      return value.slice(0, 8).map((item) => auditValue(item, key, depth + 1)).join(', ') + (value.length > 8 ? ` y ${value.length - 8} más` : '');
    }
    if (depth > 0) return `${value.length} elemento(s)`;
    const lines = value.slice(0, 5).map((item) => `• ${auditValue(item, key, depth + 1)}`);
    if (value.length > 5) lines.push(`y ${value.length - 5} más`);
    return lines.join('\n');
  }
  if (isRec(value)) {
    if (depth > 1) return '(más detalle)';
    const entries = Object.entries(value).filter(([name, item]) => !HIDDEN_KEYS.has(name) && !REFERENCE_KEY.test(name) && item !== null && item !== '');
    if (!entries.length) return '(sin detalle)';
    return entries.slice(0, 6).map(([name, item]) => `${auditFieldLabel(name)}: ${auditValue(item, name, depth + 1)}`).join(' · ') + (entries.length > 6 ? ' …' : '');
  }
  return String(value);
}

export interface AuditChangeRow { key: string; label: string; before: string; after: string }
export interface AuditChanges {
  /** compare: antes y después; values: un solo juego de valores. */
  mode: 'compare' | 'values' | 'none';
  title: string;
  note: string | null;
  rows: AuditChangeRow[];
}

const same = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

function compareRows(pairs: Array<[string, unknown, unknown]>): AuditChangeRow[] {
  return pairs
    .filter(([key, before, after]) => !HIDDEN_KEYS.has(key) && !same(before, after))
    .map(([key, before, after]) => {
      const row = { key, label: auditFieldLabel(key), before: auditValue(before, key), after: auditValue(after, key) };
      if (row.before === '(referencia interna)' && row.after === row.before) return { ...row, before: 'Selección anterior', after: 'Selección nueva' };
      return row;
    });
}

function valueRows(record: Rec): AuditChangeRow[] {
  return Object.entries(record)
    .filter(([key, value]) => !HIDDEN_KEYS.has(key) && !REFERENCE_KEY.test(key) && value !== null && value !== undefined && value !== '')
    .map(([key, value]) => ({ key, label: auditFieldLabel(key), before: '', after: auditValue(value, key) }));
}

/** changedFields con la forma { campo: { from, to } } o equivalente. */
function pairsFromChanges(value: unknown): Array<[string, unknown, unknown]> {
  const record = asRec(value);
  if (!record) return [];
  return Object.entries(record).flatMap(([key, change]): Array<[string, unknown, unknown]> => {
    if (!isRec(change)) return [];
    for (const [from, to] of [['from', 'to'], ['before', 'after'], ['old', 'new'], ['previous', 'current']]) {
      if (from in change || to in change) return [[key, change[from], change[to]]];
    }
    return [];
  });
}

export function auditChanges(log: AuditHumanInput): AuditChanges {
  const metadata = asRec(log.metadata);
  const details = asRec(log.details);
  const before = asRec(log.beforeData) || asRec(metadata?.before) || asRec(details?.before);
  const after = asRec(log.afterData) || asRec(metadata?.after) || asRec(details?.after);
  const changed = Array.isArray(log.changedFields) ? log.changedFields.filter((item): item is string => typeof item === 'string') : [];
  const failed = auditOutcome(log.result) === 'failure';

  const explicit = compareRows(pairsFromChanges(log.changedFields).concat(pairsFromChanges(details?.changes)));
  if (explicit.length) return { mode: 'compare', title: 'Qué cambió', note: null, rows: explicit };

  if (before && after && !after.truncated && !before.truncated) {
    const afterKeys = Object.keys(after);
    // El «después» puede ser el registro completo: se comparan los campos que había antes y los declarados.
    const keys = [...new Set([...Object.keys(before), ...changed, ...(afterKeys.length <= 12 ? afterKeys : [])])]
      .filter((key) => key in before || key in after);
    const rows = compareRows(keys.map((key) => [key, before[key], after[key]]));
    if (rows.length) return { mode: 'compare', title: 'Qué cambió', note: null, rows };
  }

  const submitted = asRec(metadata?.submittedData);
  const sources: Array<[Rec | null, string, string | null]> = [
    [submitted, failed ? 'Lo que se intentó guardar' : 'Datos enviados', 'Este registro no guardó los valores anteriores.'],
    [after, 'Datos guardados', 'Este registro no guardó los valores anteriores.'],
    [before, 'Cómo estaba antes', null],
    [details || metadata, 'Datos registrados', null],
  ];
  for (const [record, title, note] of sources) {
    if (!record) continue;
    if (record.truncated) {
      const fields = Array.isArray(record.topLevelFields) ? (record.topLevelFields as string[]).filter((key) => !HIDDEN_KEYS.has(key) && !REFERENCE_KEY.test(key)).map(auditFieldLabel) : [];
      return { mode: 'none', title, note: `La información era demasiado grande para guardarse completa.${fields.length ? ` Campos incluidos: ${fields.join(', ')}.` : ''}`, rows: [] };
    }
    const rows = valueRows(record);
    if (rows.length) return { mode: 'values', title, note, rows };
  }
  const names = changed.filter((key) => !HIDDEN_KEYS.has(key)).map(auditFieldLabel);
  return { mode: 'none', title: 'Qué cambió', note: names.length ? `Campos modificados: ${names.join(', ')}.` : 'Este registro no guardó el detalle de los campos.', rows: [] };
}

/** Copia sin secretos, para el detalle técnico. */
export function auditMaskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(auditMaskSecrets);
  const record = asRec(value);
  if (!record) return value;
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? HIDDEN_VALUE : auditMaskSecrets(item)]));
}
