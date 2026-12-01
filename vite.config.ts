import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: 'localhost',
    port: 4173,
    strictPort: true,
  },
  build: {
    target: 'esnext',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react')) return 'vendor';
          if (id.includes('node_modules/maplibre-gl')) return 'map';
          if (id.includes('node_modules/@turf') || id.includes('node_modules/@tmcw')) return 'geo';
          if (id.includes('node_modules/firebase')) return 'firebase';
        }
      }
    }
  },
})
