import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // The app's index.html and public/ live in code/ui.
  root: 'code/ui',
  // Relative base so the build works from any host path (e.g. GitHub Pages /knitter/).
  base: './',
  build: {
    outDir: '../../dist', // relative to root, i.e. Knitter/dist
    emptyOutDir: true,
  },
  server: { host: true },
  preview: { host: true },
  plugins: [
    VitePWA({
      // 'prompt': a new version waits until she taps "Update" (never reloads mid-row).
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'Knitter',
        short_name: 'Knitter',
        description: 'Trasforma le foto in schemi a maglia.',
        lang: 'it',
        theme_color: '#8e3b46',
        background_color: '#fbf7f2',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything the app needs, so it runs fully offline after the first visit.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wgsl,woff2}'],
      },
      // Off by default: test offline + updates with `npm run build && npm run preview`.
      devOptions: { enabled: false },
    }),
  ],
});
