import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  // Tailwind v4 is integrated through its official Vite plugin; no separate
  // tailwind.config.js file is required (theme tokens live in src/index.css).
  plugins: [react(), tailwindcss()],
})
