import { defineConfig } from 'vite'

export default defineConfig({
  // 原生工具链会生成大量中间文件，避免它们触发 Web 页面重载。
  server: {
    watch: {
      ignored: [
        '**/src-tauri/target/**',
        '**/mobile/.local/**',
        '**/.local/**',
        '**/test-results/**',
        '**/outputs/**',
        '**/dist-*/**',
      ],
    },
  },
})
