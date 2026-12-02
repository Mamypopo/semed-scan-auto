import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'
import { readFileSync } from 'fs'

const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'))

export default defineConfig({
  plugins: [vue()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  base: './',
  build: {
    outDir: '../../out/renderer',
    emptyOutDir: true
  },
  // ฟอนต์อยู่ที่ assets/fonts (นอก src/renderer) — ให้ dev server อ่านได้
  server: {
    fs: { allow: [path.resolve(__dirname, '../..')] }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
})
