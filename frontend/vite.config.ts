import { randomUUID } from 'node:crypto'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: '/IAMS/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'iams-release',
      apply: 'build',
      transformIndexHtml() {
        return [{
          tag: 'meta',
          attrs: { name: 'iams-release', content: randomUUID() },
          injectTo: 'head',
        }]
      },
    },
  ],
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/IAMS/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
