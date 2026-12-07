// Genera el mapa y luego corre las revisiones al mismo tiempo que Vite, para no sumar sus tiempos.
// Si cualquiera falla, el despliegue falla igual que antes.
import { spawn } from 'node:child_process';

const run = (name, args) => new Promise((resolve, reject) => {
  const started = Date.now();
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  child.on('error', reject);
  child.on('exit', (code) => {
    console.log(`[build] ${name}: ${Math.round((Date.now() - started) / 1000)} s`);
    if (code === 0) resolve(); else reject(new Error(`${name} terminó con código ${code}`));
  });
});

try {
  await run('mapa', ['scripts/build-force-sales-map.mjs']);
  const results = await Promise.allSettled([
    run('check:names', ['scripts/check-undefined-names.mjs']),
    run('check:init', ['scripts/check-use-before-init.mjs']),
    run('vite', ['--max-old-space-size=4096', './node_modules/vite/bin/vite.js', 'build']),
  ]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
