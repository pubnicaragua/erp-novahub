import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const quantityPath = fileURLToPath(new URL('../src/app/utils/purchaseOrderQuantity.ts', import.meta.url));
assert.ok(existsSync(quantityPath), 'debe existir el normalizador de cantidad para órdenes de compra');

const ts = require('typescript');
const source = readFileSync(quantityPath, 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const { normalizePurchaseOrderQuantity } = mod.exports;

assert.equal(normalizePurchaseOrderQuantity(0, false), 1, 'la cantidad mínima es uno');
assert.equal(normalizePurchaseOrderQuantity(0.5, true), 1, 'las fracciones tampoco pueden bajar de uno');
assert.equal(normalizePurchaseOrderQuantity(1.75, true), 1.75, 'se conservan cantidades fraccionarias permitidas');
assert.equal(normalizePurchaseOrderQuantity(1.75, false), 1, 'las unidades enteras no conservan fracciones');
const orderView = readFileSync(`${root}src/app/components/compras/OrdenesCompraView.tsx`, 'utf8');
const numericInput = readFileSync(`${root}src/app/components/ui/FormattedNumericInput.tsx`, 'utf8');
const backendDto = readFileSync(fileURLToPath(new URL('../../../Backend/src/purchases/dto/purchases.dto.ts', import.meta.url)), 'utf8');
assert.ok(/data-testid="purchase-order-item-quantity"[\s\S]*?min="1"/.test(orderView), 'la cantidad visible en la orden debe declarar mínimo uno');
assert.ok(/aria-label="Aumentar cantidad"/.test(numericInput), 'la cantidad debe exponer el botón para subir');
assert.ok(/aria-label="Disminuir cantidad"/.test(numericInput), 'la cantidad debe exponer el botón para bajar');
assert.ok(/Math\.max\(Number\.isFinite\(minimum\)\s*\?\s*minimum!\s*:\s*-Infinity/.test(numericInput), 'el botón de bajar debe respetar el mínimo del campo');
assert.ok(/class CreatePurchaseOrderItemDto[\s\S]*?@Min\(1\)[\s\S]*?quantity:\s*number/.test(backendDto), 'la API debe aplicar el mismo mínimo');

for (const relativePath of [
  '../src/app/components/inventory/AddProductsModal.tsx',
  '../src/app/components/inventory/LabelPrintModal.tsx',
  '../src/app/components/hospedaje/HotelRoomsView.tsx',
  '../src/app/components/configuracion/ConfiguracionProyectosView.tsx',
  '../src/app/components/flota/ExtraSupplierOrders.tsx',
  '../src/app/components/tracking/Reception.tsx',
  '../src/app/components/tracking/BatchReception.tsx',
  '../src/app/components/manager/ManagerInventoryModule.tsx',
]) {
  const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
  assert.ok(/showStepper/.test(source), `${relativePath} debe usar flechas en sus campos de cantidad`);
}

console.log('Cantidad mínima, fracciones y controles de orden de compra verificados.');
