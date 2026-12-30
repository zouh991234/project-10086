import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: here('./'),
  envDir: false,
  publicDir: false,
  base: './',
  build: {
    outDir: here('../../dist-lab/'),
    emptyOutDir: true,
    modulePreload: false,
    rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
  },
  plugins: [
    {
      name: 'local-battle',
      transformIndexHtml: {
        order: 'post',
        // 独立 IIFE 和相对资源允许直接双击。file: 跨源限制会拦截模块脚本与跨源样式。
        handler: (html) =>
          html.replace(/<script type="module"/g, '<script defer').replace(/ crossorigin/g, ''),
      },
    },
  ],
})
