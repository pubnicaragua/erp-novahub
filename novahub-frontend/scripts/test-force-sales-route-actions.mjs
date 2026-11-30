import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

class FakeRequest {
  result = undefined;
  onsuccess = null;
  onerror = null;
}

class FakeStore {
  constructor(transaction, store) {
    this.transaction = transaction;
    this.store = store;
  }

  add(value) {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      const queueId = this.store.nextId++;
      const stored = { ...structuredClone(value), queueId };
      this.store.records.set(queueId, stored);
      request.result = queueId;
      request.onsuccess?.({ target: request });
    });
    return request;
  }

  get(key) {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      request.result = structuredClone(this.store.records.get(key));
      request.onsuccess?.({ target: request });
    });
    return request;
  }

  put(value) {
    this.transaction.enqueue(() => this.store.records.set(value.queueId, structuredClone(value)));
    return new FakeRequest();
  }

  delete(key) {
    this.transaction.enqueue(() => this.store.records.delete(key));
    return new FakeRequest();
  }

  index(name) {
    assert.equal(name, 'byIdentity');
    return {
      getAll: (range) => {
        const request = new FakeRequest();
        this.transaction.enqueue(() => {
          request.result = [...this.store.records.values()]
            .filter((record) => record.identityKey === range.value)
            .sort((a, b) => a.queueId - b.queueId)
            .map((record) => structuredClone(record));
          request.onsuccess?.({ target: request });
        });
        return request;
      },
    };
  }
}

class FakeTransaction {
  operations = [];
  oncomplete = null;
  onabort = null;
  onerror = null;
  error = null;

  constructor(database, storeNames) {
    this.database = database;
    this.storeNames = Array.isArray(storeNames) ? storeNames : [storeNames];
    setTimeout(() => this.database.enqueueTransaction(this), 0);
  }

  objectStore(name) {
    assert.ok(this.storeNames.includes(name), `Store ${name} must belong to this transaction`);
    return new FakeStore(this, this.database.stores.get(name));
  }

  enqueue(operation) { this.operations.push(operation); }

  run() {
    while (this.operations.length) this.operations.shift()();
    this.oncomplete?.({ target: this });
  }
}

class FakeDatabase {
  stores = new Map();
  transactions = [];
  draining = false;

  constructor(name, version = 0) {
    this.name = name;
    this.version = version;
    this.objectStoreNames = { contains: (storeName) => this.stores.has(storeName) };
  }

  createObjectStore(name, { keyPath, autoIncrement }) {
    this.stores.set(name, { keyPath, autoIncrement, nextId: 1, records: new Map() });
    return { createIndex: () => undefined };
  }

  transaction(names) { return new FakeTransaction(this, names); }
  close() {}

  enqueueTransaction(transaction) {
    this.transactions.push(transaction);
    if (this.draining) return;
    this.draining = true;
    queueMicrotask(() => {
      try {
        while (this.transactions.length) this.transactions.shift().run();
      } finally {
        this.draining = false;
      }
    });
  }
}

const databases = new Map();
const indexedDB = {
  open(name, version) {
    const request = new FakeRequest();
    setTimeout(() => {
      let database = databases.get(name);
      if (!database) {
        database = new FakeDatabase(name);
        databases.set(name, database);
      }
      request.result = database;
      if (version > database.version) {
        const oldVersion = database.version;
        database.version = version;
        request.onupgradeneeded?.({ oldVersion, newVersion: version, target: request });
      }
      request.onsuccess?.({ target: request });
    }, 0);
    return request;
  },
};

const html = await readFile(new URL('../public/maps/diseñoui_mapas_freelancers.html', import.meta.url), 'utf8');
assert.match(html, /force-sales-quick-route/, 'El resumen del mapa puede abrir la ruta asignada con una acción rápida');
assert.match(html, /function forceSalesQuickRouteAction\(\)/, 'El acceso rápido prioriza rutas en curso y rutas planificadas para hoy');
assert.match(html, /Hoy no se hará la ruta/, 'El seguimiento ofrece marcar que hoy no se realizará la ruta');
assert.match(html, /routeSkipReason[\s\S]*?maxlength="500"[\s\S]*?required/, 'Posponer la ruta exige un motivo de hasta 500 caracteres');
assert.match(html, /status:'CANCELLED',reason/, 'El motivo se envía al endpoint al marcar la ruta como no realizada');
assert.match(html, /customerDebtHtml\(business,\{forRoute:true\}\)/, 'El seguimiento de ruta integra la ficha de deuda del próximo cliente');
assert.match(html, /Marcar visita realizada · sin abono/, 'La visita se puede registrar sin que exista un pago');
assert.match(html, /data-customer-general-balance-pay/, 'El abono del saldo importado conserva el diálogo de pago con ticket');
assert.match(html, /id="routeFinish"/, 'El panel debe permitir terminar una ruta en curso de forma explícita');
assert.match(html, /id="routeFinishQuick"/, 'El menú móvil debe ofrecer terminar la ruta sin cerrar su acceso de continuación');
assert.match(html, /function closeRoutePanel\(\)[\s\S]*?route-map-focused/, 'Cerrar el panel debe conservar la vista amplia del mapa de la ruta');
assert.match(html, /shouldShowRouteMarkers/, 'Los puntos de una ruta en curso deben permanecer visibles con la capa apagada');
const helperSource = html.match(/<script\s+id="nova-force-sales-route-action-queue">([\s\S]*?)<\/script>/i)?.[1];
assert.ok(helperSource, 'El mapa debe incluir una cola persistente aislada para operaciones de ruta');

const sandbox = {
  window: { NovaForceSalesOfflineIdentity: {
    normalizedIdentity: (identity = {}) => ({ tenantId: String(identity?.tenantId || '').trim(), userId: String(identity?.userId || '').trim() }),
    scopeKey: (identity = {}) => identity?.tenantId && identity?.userId ? `${encodeURIComponent(identity.tenantId)}:${encodeURIComponent(identity.userId)}` : '',
  } },
  indexedDB,
  IDBKeyRange: { only: (value) => ({ value }) },
  structuredClone,
  Date,
  Promise,
  Map,
  Error,
  setTimeout,
  queueMicrotask,
};
vm.runInNewContext(helperSource, sandbox, { filename: 'force-sales-route-action-queue.js' });
const queue = sandbox.window.NovaForceSalesRouteActionQueue;
assert.ok(queue, 'La cola de acciones de ruta debe exponerse al mapa');

const identityA = { tenantId: 'tenant-1', userId: 'seller-1' };
const identityB = { tenantId: 'tenant-1', userId: 'seller-2' };
const identityOtherTenant = { tenantId: 'tenant-2', userId: 'seller-1' };
const startId = await queue.enqueue(identityA, {
  actionId: 'start-action', type: 'START_ROUTE', routeId: 'route-1',
  routeName: 'Ruta Centro', idempotencyKey: 'route-start-key', accessToken: 'must-not-persist',
  payload: { status: 'IN_PROGRESS', startedAt: '2026-11-03T16:00:00.000Z', accessToken: 'must-not-persist' },
});
const visitId = await queue.enqueue(identityA, {
  actionId: 'visit-action', type: 'COMPLETE_STOP', routeId: 'route-1', stopId: 'stop-1',
  routeName: 'Ruta Centro', stopName: 'Tienda Uno', idempotencyKey: 'route-visit-key',
  payload: { lat: 12.1, lng: -86.2, notes: 'Cliente atendido', occurredAt: '2026-11-03T16:10:00.000Z', accessToken: 'must-not-persist' },
});
const finishId = await queue.enqueue(identityA, {
  actionId: 'finish-action', type: 'END_ROUTE', routeId: 'route-1',
  routeName: 'Ruta Centro', idempotencyKey: 'route-finish-key',
  payload: { status: 'COMPLETED', completedAt: '2026-11-03T17:00:00.000Z', accessToken: 'must-not-persist' },
});

assert.deepEqual(
  (await queue.list(identityA)).map((item) => item.actionId),
  ['start-action', 'visit-action', 'finish-action'],
  'La cola debe conservar el orden de inicio y visitas',
);
assert.deepEqual(await queue.list(identityB), [], 'Otro usuario del tenant no puede leer la cola');
assert.deepEqual(await queue.list(identityOtherTenant), [], 'El mismo usuario en otro tenant no puede leer la cola');
assert.equal((await queue.list(identityA))[0].accessToken, undefined, 'La cola nunca conserva el bearer token');
assert.equal((await queue.list(identityA))[0].payload.startedAt, '2026-11-03T16:00:00.000Z', 'El inicio conserva su hora original mientras espera conexión');
assert.equal((await queue.list(identityA))[0].payload.accessToken, undefined, 'El payload de inicio descarta tokens');
assert.equal((await queue.list(identityA))[1].payload.accessToken, undefined, 'La cola descarta tokens aunque lleguen dentro del payload');
assert.equal((await queue.list(identityA))[1].payload.occurredAt, '2026-11-03T16:10:00.000Z', 'La visita conserva su hora original mientras espera conexión');
assert.equal((await queue.list(identityA))[1].routeName, 'Ruta Centro', 'La acción bloqueada conserva el nombre seguro de la ruta para verla después de una reasignación');
assert.equal((await queue.list(identityA))[1].stopName, 'Tienda Uno', 'La acción bloqueada conserva el nombre seguro de la parada');
assert.deepEqual(JSON.parse(JSON.stringify((await queue.list(identityA))[2].payload)), { status: 'COMPLETED' }, 'El cierre offline solo conserva el estado final permitido');

await queue.markBlocked(identityA, visitId, 'La ruta ya no está asignada a este usuario.');
assert.equal((await queue.list(identityA))[1].status, 'BLOCKED', 'Los conflictos deben permanecer visibles para resolverlos');
await queue.retry(identityA, visitId);
assert.equal((await queue.list(identityA))[1].status, 'PENDING', 'La persona puede reintentar después de resolver el conflicto');

const routeToolsSource = html.match(/<script\s+id="nova-force-sales-route-tools">([\s\S]*?)<\/script>/i)?.[1];
assert.ok(routeToolsSource, 'El mapa debe exponer funciones comprobables para navegación y siguiente parada');
const routeToolsSandbox = { window: {} };
vm.runInNewContext(routeToolsSource, routeToolsSandbox, { filename: 'force-sales-route-tools.js' });
const routeTools = routeToolsSandbox.window.NovaForceSalesRouteTools;
assert.equal(routeTools.shouldShowRouteMarkers({ executingRoute: true }), true, 'Los puntos de ejecución siguen visibles aunque la capa se apague y el panel se cierre');
assert.equal(routeTools.shouldShowRouteMarkers({ plannedRoutes: true }), true, 'La capa Rutas planificadas conserva su visibilidad habitual');
assert.equal(routeTools.shouldShowRouteMarkers({}), false, 'Las rutas inactivas siguen obedeciendo la capa del mapa');
assert.equal(routeTools.nextPendingStopIndex([
  { id: 'stop-1', status: 'COMPLETED' },
  { id: 'stop-2', status: 'PENDING' },
  { id: 'stop-3', status: 'PENDING' },
], ['stop-2']), 2, 'El vendedor avanza más allá de visitas completadas localmente pendientes de sincronización');
assert.deepEqual(JSON.parse(JSON.stringify(routeTools.navigationUrls({
  name: 'Tienda Uno', address: 'Calle Central', lat: 12.1, lng: -86.2,
}))), {
  waze: 'https://waze.com/ul?ll=12.1%2C-86.2&navigate=yes&utm_source=novahub',
  googleMaps: 'https://www.google.com/maps/dir/?api=1&destination=12.1%2C-86.2&travelmode=driving',
}, 'Ambos navegadores deben recibir las coordenadas exactas de la parada, sin un texto de búsqueda que Waze pueda interpretar como otro lugar');
assert.doesNotMatch(routeTools.navigationUrls({ name: 'Tienda Uno', address: 'Calle Central', lat: 12.1, lng: -86.2 }).waze, /[?&]q=/, 'Waze no recibe «q»: con texto de búsqueda ignora las coordenadas');
const fullRoute = routeTools.googleMapsRouteUrl([
  { lat: 12.1, lng: -86.2 }, { lat: 12.2, lng: -86.3 }, { lat: 12.3, lng: -86.4 }, { lat: null, lng: null },
]);
assert.equal(fullRoute.url, 'https://www.google.com/maps/dir/?api=1&destination=12.3%2C-86.4&waypoints=12.1%2C-86.2%7C12.2%2C-86.3&travelmode=driving', 'La ruta completa lleva las paradas pendientes como puntos intermedios y la última como destino; ignora las que no tienen GPS');
assert.equal(fullRoute.used, 3, 'Se informan las paradas incluidas');
const roundTrip = routeTools.googleMapsRouteUrl([{ lat: 12.1, lng: -86.2 }, { lat: 12.2, lng: -86.3 }], { origin: { lat: 12, lng: -86 }, roundTrip: true });
assert.equal(roundTrip.url, 'https://www.google.com/maps/dir/?api=1&origin=12%2C-86&destination=12%2C-86&waypoints=12.1%2C-86.2%7C12.2%2C-86.3&travelmode=driving', 'Ida y vuelta: el destino es el punto de partida y todas las paradas van como intermedias');
assert.equal(routeTools.googleMapsRouteUrl([{ lat: 12.1, lng: -86.2 }], { roundTrip: true }).url, '', 'Sin punto de partida no hay ida y vuelta');
const manyStops = routeTools.googleMapsRouteUrl(Array.from({ length: 14 }, (_, index) => ({ lat: 12 + index / 100, lng: -86 })));
assert.equal(manyStops.omitted, 4, 'Google admite 9 puntos intermedios: las demás paradas se informan como omitidas');
assert.equal(routeTools.googleMapsRouteUrl([]).url, '', 'Sin paradas no hay enlace');
assert.deepEqual(JSON.parse(JSON.stringify(routeTools.navigationUrls({ name: 'Sin GPS', lat: null, lng: null }))), { waze: '', googleMaps: '' }, 'Sin GPS, la navegación se deshabilita en ambos proveedores');
assert.match(html, /id="routeStart"/, 'La ruta persistida debe ofrecer el inicio explícito');
assert.match(html, /id="routeOpenGoogleMaps"/, 'La parada siguiente debe poder abrirse en Google Maps');
assert.match(html, /startedAt/, 'El catálogo administrativo debe mostrar cuándo inició la ruta');
assert.match(html, /Idempotency-Key/, 'El replay offline debe conservar la clave idempotente del evento');
assert.match(html, /id="routeSyncNotice"/, 'Las acciones bloqueadas deben mostrarse fuera del catálogo de rutas');
assert.match(html, /ROUTE_VISIT_DRAFTS_STORAGE_KEY/, 'Las notas no enviadas se asocian al usuario, la ruta y la parada');
assert.match(html, /acciones pendientes/, 'El aviso global separa correctamente el plural de acción');
assert.match(html, /acciones requieren/, 'El aviso global usa el plural correcto para acciones bloqueadas');
assert.match(html, /occurredAt:new Date\(\)\.toISOString\(\)/, 'La hora de visita se captura al confirmar, antes de sincronizar');

await queue.remove(identityB, startId);
assert.equal((await queue.list(identityA)).length, 3, 'Otra identidad no puede eliminar una acción pendiente');
await queue.remove(identityA, startId);
await queue.remove(identityA, finishId);
assert.deepEqual((await queue.list(identityA)).map((item) => item.actionId), ['visit-action']);

console.log('force-sales route actions: ordered offline queue, tenant/user isolation, visible conflicts, and token-free persistence passed');
