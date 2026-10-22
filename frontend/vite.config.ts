import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The backend listens on 127.0.0.1:API_PORT, read from backend/.env like the backend does
  const { API_PORT = '8000' } = loadEnv(mode, `${import.meta.dirname}/../backend`, '')
  const backend = `127.0.0.1:${API_PORT}`

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      proxy: {
        '/api': `http://${backend}`,
        '/ws': { target: `ws://${backend}`, ws: true },
      },
    },
  }
})
