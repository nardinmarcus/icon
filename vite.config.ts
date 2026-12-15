import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import { FONT_ASSET_CACHE_NAME } from './src/pwa/font-cache'

const packageMetadata = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: unknown }
if (typeof packageMetadata.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(packageMetadata.version)) {
  throw new Error('package.json version must be a stable semantic version.')
}

export default defineConfig({
  build: {
    manifest: true,
  },
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        name: 'Icon',
        short_name: 'Icon',
        description: 'A local-first workbench for compiling and validating app icon assets.',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: '/favicon.ico', type: 'image/x-icon', sizes: '16x16 32x32' },
          { src: '/icon-192.png', type: 'image/png', sizes: '192x192' },
          { src: '/icon-512.png', type: 'image/png', sizes: '512x512' },
          { src: '/icon-192-maskable.png', type: 'image/png', sizes: '192x192', purpose: 'maskable' },
          { src: '/icon-512-maskable.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: [
          '**/*.{js,css,html,txt,wasm}',
          'catalog/offline-core/**/*.json',
        ],
        globIgnores: ['**/*.ttf'],
        skipWaiting: false,
        clientsClaim: false,
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.endsWith('.ttf'),
          handler: 'CacheFirst',
          options: {
            cacheName: FONT_ASSET_CACHE_NAME,
            cacheableResponse: { statuses: [200] },
            expiration: {
              maxEntries: 17,
              purgeOnQuotaError: true,
            },
          },
        }],
      },
    }),
  ],
  test: {
    css: true,
    environment: 'jsdom',
    // Node 25+ ships a global localStorage that shadows jsdom's and breaks Storage-backed tests.
    execArgv: ['--no-experimental-webstorage'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
})
