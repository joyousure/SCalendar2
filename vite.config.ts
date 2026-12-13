import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command, mode }) => {
  const isCapacitorBuild = mode === 'capacitor';

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      ...(command === 'build' && !isCapacitorBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              includeAssets: [
                'icon.svg',
                'apple-touch-icon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-512x512.png',
              ],
              manifest: {
                id: './',
                name: '智能日历与待办 · 离线英语研习室',
                short_name: '智能日历',
                description:
                  '高颜值智能日历与全功能待办应用，内置全本地离线英语词库、新概念精讲与雅思听说读写备考实验室。',
                theme_color: '#FAFBF8',
                background_color: '#FAFBF8',
                display: 'standalone',
                start_url: './',
                scope: './',
                icons: [
                  {
                    src: 'pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: 'pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: 'pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
                maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
                navigateFallback: 'index.html',
                navigateFallbackDenylist: [/^\/api\//],
                cleanupOutdatedCaches: true,
                clientsClaim: true,
                skipWaiting: true,
              },
              devOptions: {
                enabled: false,
              },
            }),
          ]
        : []),
    ],
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: false,
      ws: false,
      forwardConsole: false,
      watch: {
        ignored: [
          '**/public/data/**',
          '**/public/k12-data/**',
          '**/server/**',
          '**/server.ts',
          '**/android/**',
          '**/ios/**',
          '**/app/**',
          '**/gradle/**',
          '**/.gradle/**',
          '**/dist/**',
          '**/services/**',
        ],
      },
    },
    build: {
      target: 'chrome79',
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons';
            }
            if (
              id.includes('src/utils/financeService') ||
              id.includes('src/utils/ratesCalculator') ||
              id.includes('src/utils/energyMarketService') ||
              id.includes('src/data/macroOfflineArchive')
            ) {
              return 'finance-core';
            }
            if (
              id.includes('src/utils/i18n') ||
              id.includes('src/utils/fabModalI18n') ||
              id.includes('src/utils/lawsExploreExtraI18n')
            ) {
              return 'i18n-pack';
            }
            if (id.includes('src/data/lawsData') || id.includes('src/data/lawsExpandedPack')) {
              return 'laws-data';
            }
            if (
              id.includes('src/data/ieltsData') ||
              id.includes('src/data/englishVaultData') ||
              id.includes('src/data/openIeltsData') ||
              id.includes('src/data/englishExpandedPack')
            ) {
              return 'explore-english-data';
            }
            if (id.includes('src/utils/lunarCalendar') || id.includes('src/utils/weatherService')) {
              return 'lunar-weather';
            }
            return undefined;
          },
        },
      },
    },
  };
});
