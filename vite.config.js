import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'favicon.svg',
        'favicon.ico',
        'favicon-32x32.png',
        'apple-touch-icon.png',
        'og-cover.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
      ],
      manifest: {
        name: 'Mthong Study · Lớp 12',
        short_name: 'Mthong Study',
        description:
          'Kệ sách giáo khoa lớp 12 với 9 môn học, ôn tập FSRS-6, bản đồ tri thức Atlas và lịch tuần lặp lại.',
        lang: 'vi',
        start_url: '/#home',
        scope: '/',
        display: 'standalone',
        theme_color: '#06070a',
        background_color: '#06070a',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
        shortcuts: [
          {
            name: 'Luyện Tin học',
            short_name: 'Tin học',
            url: '/#subject/tin-hoc',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
          {
            name: 'Lịch hôm nay',
            short_name: 'Lịch tuần',
            url: '/#planner',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
          {
            name: 'Bản đồ tri thức',
            short_name: 'Atlas',
            url: '/#atlas',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
        ],
        file_handlers: [
          {
            action: '/#home',
            accept: { 'application/json': ['.json'] },
          },
        ],
        share_target: {
          action: '/#planner',
          method: 'GET',
          params: {
            title: 'share_title',
            text: 'share_text',
          },
        },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,ico,woff2}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
      },
    }),
  ],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          gsap: ['gsap'],
          fsrs: ['ts-fsrs'],
          'questions-bank': ['./src/data/questions.json', './src/data/extraSubjects.json'],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
});
