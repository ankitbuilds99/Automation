import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

declare const process: { cwd(): string }

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return { plugins: [react()], server: { proxy: { '/api': env.DASHBOARD_API_PROXY || 'http://localhost:8787' } } }
})
