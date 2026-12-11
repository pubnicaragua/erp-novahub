import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as colorContrast from '../src/app/utils/color-contrast.ts';

const { contrastRatio, getReadableForeground, validateContrastPairs } = colorContrast;

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const themePath = path.resolve(scriptDirectory, '../src/styles/theme.css');
const themeCss = fs.readFileSync(themePath, 'utf8');
const globalStylesPath = path.resolve(scriptDirectory, '../src/styles/index.css');
const globalStyles = fs.readFileSync(globalStylesPath, 'utf8');
const appSourcePath = path.resolve(scriptDirectory, '../src/app');
const htmlPath = path.resolve(scriptDirectory, '../index.html');
const appHtml = fs.readFileSync(htmlPath, 'utf8');
const appShellSource = fs.readFileSync(path.resolve(scriptDirectory, '../src/app/App.tsx'), 'utf8');
const hrReportSource = fs.readFileSync(path.resolve(scriptDirectory, '../src/app/components/reportes/HRReportTab.tsx'), 'utf8');
const uiPath = (name) => path.resolve(scriptDirectory, '../src/app/components/ui', name);
const tableUi = fs.readFileSync(uiPath('EditableDataTable.tsx'), 'utf8');
const multiSelectUi = fs.readFileSync(uiPath('MultiSelect.tsx'), 'utf8');
const productImageUi = fs.readFileSync(uiPath('ProductImage.tsx'), 'utf8');
const exportMenuUi = fs.readFileSync(uiPath('ExportMenu.tsx'), 'utf8');
const pdfDownloadUi = fs.readFileSync(uiPath('PdfDownloadButton.tsx'), 'utf8');

function readAppSources(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return readAppSources(entryPath);
    return /\.(?:tsx?|jsx?)$/.test(entry.name) ? [fs.readFileSync(entryPath, 'utf8')] : [];
  }).join('\n');
}

const appSource = readAppSources(appSourcePath);

const globalTextColorRule = globalStyles.match(/:where\(body\)\s*:is\(([\s\S]*?)\):not\([^{}]*\)\s*\{\s*color:\s*var\(--contrast-text\)\s*!important;\s*\}/)?.[1];
assert.ok(globalTextColorRule, 'las utilidades de color de texto deben usar el token negro/blanco del tema');
assert.doesNotMatch(globalStyles, /\[class~="text-(?:muted-foreground|foreground)\/(?:20|30|40|50|60)"\][^{]*\{[^}]*color:\s*color-mix\(/, 'el texto atenuado no debe recuperar grises mediante transparencia');
assert.match(globalStyles, /:where\(body\) \[class\*="opacity-"\][^{]*:has\([\s\S]*?\)\s*:not\(\[data-pdf-document-preview="true"\] \*\)\s*\{[^}]*opacity:\s*1\s*!important;/, 'la opacidad de un contenedor no debe volver gris su texto');
assert.match(themeCss, /select:not\(\[multiple\]\):disabled\s*\{[^}]*opacity:\s*1;/, 'los select deshabilitados deben conservar el color sólido de su texto');
assert.doesNotMatch(globalTextColorRule, /\[class\*="text-(?:black|white)"\]/, 'el texto sobre superficies de marca debe conservar el primer plano semántico');
assert.match(globalStyles, /:where\(body\)\s+\[class\*="text-white\/"\]:not\(\[data-pdf-document-preview="true"\] \*\)\s*\{\s*color:\s*#fff\s*!important;\s*opacity:\s*1\s*!important;/, 'el blanco translúcido en superficies oscuras debe permanecer blanco sólido');
const globalUtilityFamilies = [
  'text-card', 'text-popover', 'text-background', 'text-border', 'text-current', 'text-muted', 'text-foreground/',
  'text-primary', 'text-secondary', 'text-accent', 'text-destructive', 'text-success', 'text-warning', 'text-danger', 'text-info',
  'text-emerald', 'text-green', 'text-red', 'text-rose', 'text-amber', 'text-orange', 'text-yellow', 'text-lime', 'text-teal',
  'text-cyan', 'text-sky', 'text-blue', 'text-indigo', 'text-violet', 'text-purple', 'text-fuchsia', 'text-pink',
  'text-slate-', 'text-gray-', 'text-zinc-', 'text-neutral-', 'text-stone-', 'text-[#', 'text-[rgb', 'text-[hsl', 'text-[oklch',
  'text-[var(', 'text-[color:', 'text-sidebar-foreground',
];
assert.ok(globalUtilityFamilies.every((family) => globalTextColorRule.includes(`[class*="${family}"]`)), 'los colores de texto usados por los módulos deben estar cubiertos por el token de contraste');
assert.match(globalStyles, /\.recharts-tooltip-wrapper/);
assert.match(globalStyles, /\.recharts-cartesian-axis-tick-value/);
assert.match(globalStyles, /\.audit-workspace \[class\*="text-"\]/);
assert.match(globalStyles, /:where\(body\) \.recharts-tooltip-wrapper :not\(svg\)[^{]*\{\s*color:\s*var\(--contrast-text\)\s*!important;/);
assert.match(globalStyles, /:where\(body\) :is\(\.recharts-cartesian-axis-tick-value, \.recharts-polar-angle-axis-tick-value, \.recharts-text\)[^{]*\{\s*fill:\s*var\(--contrast-text\)\s*!important;/);
const hrChartTipSource = hrReportSource.match(/const ChartTip[\s\S]*?const axisTick/)?.[0];
assert.ok(hrChartTipSource, 'el tooltip de RH debe estar disponible para validar su tema');
assert.match(hrChartTipSource, /bg-popover/);
assert.match(hrChartTipSource, /text-foreground/);
assert.doesNotMatch(hrChartTipSource, /bg-\[#18181b\]|text-white|p\.color\s*\|\|\s*p\.stroke/);
assert.match(hrReportSource, /const axisTick = \{\s*fill: 'var\(--contrast-text\)'/);
assert.match(appShellSource, /background:\s*'var\(--background\)'[\s\S]*color:\s*'var\(--contrast-text\)'/, 'la pantalla de recuperación debe seguir el tema claro u oscuro');
assert.doesNotMatch(appShellSource, /#d1d5db|#9ca3af|#ff6b6b/i, 'la pantalla de recuperación no debe usar texto gris o rojo fijo');

assert.match(appHtml, /localStorage\.getItem\('novahub:manager-theme'\)/, 'el modo inicial debe leer el fallback guardado de Manager antes de React');
assert.match(appHtml, /managerTheme\.mode === 'dark'[^\n]+managerTheme\.mode === 'light'/, 'el modo inicial debe respetar dark y light del fallback guardado');
assert.doesNotMatch(tableUi, /text-primary\/[0-9]+/, 'el texto de selección de filas debe mantener contraste completo');
assert.doesNotMatch(multiSelectUi, /isSelected \? "text-primary\/[0-9]+"/, 'las opciones seleccionadas deben mantener contraste completo');
assert.doesNotMatch(productImageUi, /"text-primary\/[0-9]+"/, 'el icono alternativo del producto debe mantener contraste legible');
assert.doesNotMatch(exportMenuUi, /text-emerald-600/, 'los iconos de exportación deben usar el token primario del tema');
assert.doesNotMatch(pdfDownloadUi, /\[&_svg\]:text-emerald-600/, 'los iconos de exportación deben usar el token primario del tema');
assert.doesNotMatch(appSource, /text-primary\/[0-9]+/, 'el texto de marca no debe reducir opacidad y perder contraste en modo oscuro');

function readRule(selector) {
  const match = themeCss.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`, 's'));
  if (!match) throw new Error(`No se encontró la regla ${selector}`);
  return Object.fromEntries(
    [...match[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)]
      .map(([, name, value]) => [name, value.trim()]),
  );
}

function resolveCssVariables(value, tokens, ancestors = new Set()) {
  return value.replace(/var\(--([\w-]+)\)/g, (reference, name) => {
    const token = tokens[name];
    if (!token || ancestors.has(name)) return reference;
    return resolveCssVariables(token, tokens, new Set([...ancestors, name]));
  });
}

function readResolvedRule(selector) {
  const tokens = readRule(selector);
  return Object.fromEntries(Object.entries(tokens).map(([name, value]) => [
    name,
    resolveCssVariables(value, tokens, new Set([name])),
  ]));
}

const semanticPairs = [
  ['primary-foreground', 'primary', 'primary'],
  ['accent-foreground', 'accent', 'accent'],
  ['sidebar-foreground', 'sidebar', 'sidebar'],
  ['sidebar-primary-foreground', 'sidebar-primary', 'sidebar-primary'],
  ['sidebar-accent-foreground', 'sidebar-accent', 'sidebar-accent'],
  ['card-foreground', 'card', 'card'],
  ['popover-foreground', 'popover', 'popover'],
];

const primarySurfacePairs = [
  ['primary', 'background', 4.5],
  ['primary', 'card', 4.5],
  ['primary', 'popover', 4.5],
];

const issues = [];
const themeTokens = new Map();
for (const [selector, themeName] of [[':root', 'claro'], ['\\.dark', 'oscuro']]) {
  const tokens = readResolvedRule(selector);
  themeTokens.set(themeName, tokens);
  const pairs = semanticPairs.map(([foreground, background, name]) => ({
    name: `${themeName}:${name}`,
    foreground: tokens[foreground],
    background: tokens[background],
  }));
  issues.push(...validateContrastPairs(pairs));

  issues.push(...validateContrastPairs(primarySurfacePairs.map(([foreground, background, minRatio]) => ({
    name: `${themeName}:${foreground}-sobre-${background}`,
    foreground: tokens[foreground],
    background: tokens[background],
    minRatio,
  }))));
}

for (const token of ['foreground', 'contrast-text', 'card-foreground', 'popover-foreground', 'secondary-foreground', 'muted-foreground']) {
  assert.equal(themeTokens.get('claro')?.[token], '#000', `${token} debe ser negro puro en modo claro`);
  assert.equal(themeTokens.get('oscuro')?.[token], '#fff', `${token} debe ser blanco puro en modo oscuro`);
}

if (themeTokens.get('oscuro')?.primary === themeTokens.get('claro')?.primary) {
  issues.push({
    name: 'primario por modo',
    foreground: themeTokens.get('oscuro')?.primary || '',
    background: themeTokens.get('claro')?.primary || '',
    ratio: null,
  });
}

const configuredPalette = ['#10b981', '#f59e0b', '#8b5cf6', '#14b8a6', '#f97316'];
for (const background of configuredPalette) {
  const foreground = getReadableForeground(background);
  const ratio = contrastRatio(foreground, background);
  if (ratio === null || ratio < 4.5) {
    issues.push({
      name: `paleta configurada:${background}`,
      foreground,
      background,
      ratio,
    });
  }
}

assert.equal(typeof colorContrast.ensureReadableBrandColor, 'function', 'el tema oscuro debe poder derivar una variante de marca legible');
const darkSurfaces = ['oklch(0.205 0.005 155)', 'oklch(0.245 0.005 155)', 'oklch(0.235 0.005 155)'];
const derivedDarkPrimary = colorContrast.ensureReadableBrandColor('#01422c', darkSurfaces, 4.5);
assert.equal(derivedDarkPrimary, themeTokens.get('oscuro')?.primary, 'el fallback CSS debe coincidir con la variante dinámica de marca');
assert.equal(themeTokens.get('oscuro')?.['primary-foreground'], getReadableForeground(derivedDarkPrimary), 'el texto sobre el primario oscuro debe usar el foreground legible');
assert.equal(colorContrast.ensureReadableBrandColor('#10b981', darkSurfaces, 4.5), '#10b981', 'los colores personalizados que ya son legibles deben conservarse');
for (const background of darkSurfaces) {
  assert.ok((contrastRatio(derivedDarkPrimary, background) || 0) >= 4.5, `la variante ${derivedDarkPrimary} debe ser legible sobre ${background}`);
}

if (/color:\s*#ffffff\s*!important/.test(themeCss.match(/\.odoo-highlight\s*\{([^}]*)\}/s)?.[1] || '')) {
  issues.push({
    name: '.odoo-highlight',
    foreground: '#ffffff',
    background: 'heredado',
    ratio: null,
  });
}

if (issues.length > 0) {
  console.error('Validación de contraste fallida:');
  for (const issue of issues) {
    console.error(`- ${issue.name}: ${issue.foreground} sobre ${issue.background} (ratio ${issue.ratio ?? 'no evaluable'})`);
  }
  process.exitCode = 1;
} else {
  console.log(`Contraste de tema validado: ${(semanticPairs.length + primarySurfacePairs.length) * 2 + configuredPalette.length} combinaciones WCAG AA.`);
}
