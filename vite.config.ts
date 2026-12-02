import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { localModelStorage } from './scripts/local-model-storage.mjs'
import { hi3dProxy } from './scripts/hi3d-proxy.mjs'

export default defineConfig({
  plugins: [react(), localModelStorage()],
  preview: {
    allowedHosts: true,
    proxy: hi3dProxy,
  },
  server: {
    allowedHosts: true,
    proxy: hi3dProxy,
  },
})
