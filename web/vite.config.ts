import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'

// "7822b8d" or "7822b8d+" (uncommitted changes) plus the build date, shown in the footer so anyone can see which
// version they are running. Falls back to "dev" outside a git checkout.
function appVersion(): string {
  try {
    const run = (c: string) => execSync(c, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    const dirty = run('git status --porcelain --untracked-files=no') ? '+' : ''
    return `${run('git rev-parse --short HEAD')}${dirty} · ${new Date().toISOString().slice(0, 10)}`
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-32.png', 'favicon-48.png', 'brand/rwa-logo-96.png', 'brand/rwa-logo-192.png'],
      manifest: {
        name: 'NB 14th Block RWA',
        short_name: 'RWA',
        description: 'Residents’ welfare association: houses, notices and fees',
        theme_color: '#1f5f8b',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache the built shell only. Never cache Supabase or any API response.
        runtimeCaching: [],
      },
    }),
  ],
})
