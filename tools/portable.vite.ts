import { fileURLToPath } from 'node:url'
import { defineConfig, normalizePath } from 'vite'

const bookLoader = normalizePath(fileURLToPath(new URL('../src/ui/load-book.ts', import.meta.url)))

export default defineConfig({
  mode: 'portable',
  envDir: false,
  base: './',
  build: {
    outDir: 'dist-portable',
    modulePreload: false,
    cssCodeSplit: false,
    rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
  },
  plugins: [
    {
      name: 'portable-offline',
      configResolved({ mode }) {
        // 防止命令行误选 guest，刷新后丢失本机进度。
        if (mode !== 'portable') throw new Error('便携版只允许使用 portable 模式')
      },
      load(id) {
        // 图鉴和样式随入口加载。网页版重试分块需要的 import.meta.url 在普通脚本里不可用。
        if (id === bookLoader) {
          return `import * as book from './fieldbook'
            export const loadBook = () => Promise.resolve(book)`
        }
      },
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          if (/\bgame-api\b/i.test(html)) throw new Error('便携版入口不能接入账号服务')
          // file: 下使用普通脚本和样式，避免浏览器按跨源模块请求本地文件。
          return html.replace(/<(?:script|link)\b[^>]*>/g, (tag) =>
            tag.replace(' type="module"', ' defer').replace(' crossorigin', ''),
          )
        },
      },
    },
  ],
})
