import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const theme = read('../src/styles/theme.css');
const styles = read('../src/styles/index.css');
const formattedNumericInput = read('../src/app/components/ui/FormattedNumericInput.tsx');
const sharedInput = read('../src/app/components/ui/input.tsx');
const inputStyles = read('../src/app/components/ui/inputStyles.ts');

assert.match(theme, /--input-border\s*:/, 'el tema debe definir un token de borde visible para campos');
assert.match(styles, /@layer base[\s\S]*:where\([\s\S]*input:not\([\s\S]*textarea[\s\S]*select/, 'los controles nativos deben recibir un borde base');
assert.match(inputStyles, /border-\[var\(--input-border\)\]/, 'el estilo compartido debe usar el token de borde con contraste');
assert.match(formattedNumericInput, /inputBaseClassName/, 'los campos numéricos deben usar el estilo compartido de Input');
assert.match(sharedInput, /inputBaseClassName/, 'Input debe usar el estilo compartido');

console.log('Bordes base de controles y campos numéricos verificados.');
