import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// PRTS 3.0 — Vite + React + Tailwind v4
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Tauri 期望固定端口并禁用 host 检查（后续集成用）
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: false,
  },
})
