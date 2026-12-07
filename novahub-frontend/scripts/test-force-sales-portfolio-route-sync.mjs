import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [service, view, bridge, routeMap, planner, navigation, savedRoutes, generated] = await Promise.all([
  read('../src/app/services/force-sales-portfolios.service.ts'),
  read('../src/app/components/force-sales/ForceSalesPortfoliosView.tsx'),
  read('../src/app/components/FuerzaComercialPage.tsx'),
  read('../map-src/force-sales/routes/125-route-map-and-navigation.js'),
  read('../map-src/force-sales/routes/124-route-planner.js'),
  read('../map-src/force-sales/routes/123-route-actions.js'),
  read('../map-src/force-sales/routes/111-saved-routes.js'),
  read('../public/maps/diseñoui_mapas_freelancers.html'),
]);

assert.match(service, /customer-candidates/);
assert.match(service, /addCustomer:\s*\(/);
assert.match(view, /onRefreshRouteMap\(routeId\)/);
assert.match(view, /OTHER_ACTIVE_PORTFOLIO/);
assert.match(view, /window\.confirm\(`“\$\{candidate\.name\}” ya está en/);
assert.match(view, /route\.portfolioId === portfolio\.id/);
assert.match(view, /Pendiente de ubicación/);
assert.match(bridge, /force-sales-start-portfolio-route/);
assert.match(bridge, /sendToMap\('force-sales-refresh', \{ event: \{ resource: 'route', entityId: [A-Za-z]+ \} \}\)/);
assert.match(routeMap, /payload\.portfolioId=activePortfolioRouteId/);
assert.match(savedRoutes, /remoteRoutes=rows/);
assert.match(planner, /pendingPortfolioCustomers/);
assert.match(navigation, /COMPLETED','SKIPPED/);
assert.match(generated, /routePortfolioPending/);
assert.match(generated, /pendingPortfolioCustomers/);

console.log('Force Sales portfolio and route sync contract checks passed.');
