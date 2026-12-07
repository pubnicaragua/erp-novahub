import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'

const buildId =
  process.env.VITE_APP_BUILD_ID ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  `local-${Date.now()}`
const sentryEnabled = Boolean(process.env.SENTRY_AUTH_TOKEN)

export default defineConfig({
  define: {
    __NOVAHUB_BUILD_ID__: JSON.stringify(buildId),
  },
  plugins: [
    {
      // /version.json permite a la aplicación saber si hay una versión publicada más nueva que la suya.
      name: 'novahub-version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ buildId, builtAt: new Date().toISOString() }),
        });
      },
    },
    react(),
    tailwindcss(),
    sentryVitePlugin({
      org: 'testnova',
      project: 'javascript',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      disable: !sentryEnabled,
      telemetry: false,
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  assetsInclude: ['**/*.svg', '**/*.csv'],
  build: {
    // Solo generar mapas cuando Sentry está habilitado para consumirlos.
    sourcemap: sentryEnabled,
    // Calcular el tamaño comprimido de cada archivo solo alarga la compilación.
    reportCompressedSize: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router'],
          ui: ['@radix-ui/react-dialog', '@radix-ui/react-select', '@radix-ui/react-tabs', '@radix-ui/react-popover', '@radix-ui/react-dropdown-menu'],
          charts: ['recharts'],
          excel: ['xlsx'],
        },
      },
    },
  },
})
