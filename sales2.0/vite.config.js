import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

async function operations(server) {
  const { createOperations } = await import(pathToFileURL(resolve(server.config.root,'ops/service.mjs')).href)
  const service = createOperations()
  server.middlewares.use(service.middleware)
  server.httpServer?.once('close', () => service.close())
}

// Share only the two public client settings with the browser.
function publicConfig(mode) {
  const dir = fileURLToPath(new URL('../server', import.meta.url))
  // Deployment builds contain no environment-specific credentials.
  const env = mode === 'hosted' ? {} : loadEnv(mode, dir, 'SUPABASE_')
  const key = env.SUPABASE_ANON_KEY || ''
  if (key.startsWith('sb_secret_')) throw new Error('Use the public Supabase key for Sales.')
  if (key.split('.').length === 3) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString())
    if (claims.role !== 'anon') throw new Error('Expected the Supabase anon key.')
  }
  return {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.SUPABASE_URL || ''),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(key)
  }
}

export default defineConfig(({mode}) => ({
  define: publicConfig(mode),
  plugins: [react(), { name: 'sales-operations', configureServer: operations, configurePreviewServer: operations }],
  base: '/sales2.0/',
  server: {
    port: 5180,
    proxy: {
      '^/sales/': 'http://127.0.0.1:5002',
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: (id) => /\/node_modules\/(?:react|react-dom|scheduler)\//.test(id) },
            { name: 'supabase-vendor', test: (id) => id.includes('/node_modules/@supabase/') },
            { name: 'shared-vendor', test: (id) => id.includes('/node_modules/') },
          ],
        },
      },
    },
  },
}))
