import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-editor',
    rolldownOptions: { input: resolve('editor.html') },
  },
})
