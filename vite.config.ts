import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// On GitHub Pages the app lives at https://<user>.github.io/calorie-tracker/,
// so production builds use that sub-path. Locally it's served from '/'.
const base = process.env.GITHUB_PAGES ? '/calorie-tracker/' : '/';

export default defineConfig({
  base,
  plugins: [
    preact(),
    VitePWA({
      // The service worker caches the whole app so it works offline, and quietly
      // updates itself the next time you open the app after a new version is published.
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Calorie Tracker',
        short_name: 'Calories',
        description: 'Calorie and weight tracker that learns your real maintenance calories.',
        lang: 'en-GB',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0f172a',
        theme_color: '#0f172a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm}'],
      },
    }),
  ],
  build: {
    // The UK food database is one ~540 kB file, loaded only when you first search (and cached offline).
    chunkSizeWarningLimit: 600,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
