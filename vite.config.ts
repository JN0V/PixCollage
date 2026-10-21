import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative base: works both under GitHub Pages (/PixCollage/) and in the Capacitor WebView
  base: './',
})
