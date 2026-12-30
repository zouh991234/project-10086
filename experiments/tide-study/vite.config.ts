import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url))

export default defineConfig({
  root: here('./'),
  base: './',
  publicDir: false,
  envDir: false,
  build: {
    outDir: here('../../dist-tide'),
    emptyOutDir: true,
    modulePreload: false,
    rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
  },
  plugins: [
    {
      name: 'tide-offline',
      transformIndexHtml: {
        order: 'post',
        // 本地试航和首章隔离。使用普通脚本使解压后能直接从 file: 进入。
        handler: (html) =>
          html.replace(/<script type="module"/g, '<script defer').replace(/ crossorigin/g, ''),
      },
    },
  ],
})
