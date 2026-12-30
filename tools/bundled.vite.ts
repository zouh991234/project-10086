import { fileURLToPath } from 'node:url'
import { defineConfig, normalizePath } from 'vite'

const loader = normalizePath(fileURLToPath(new URL('../src/ui/load-book.ts', import.meta.url)))

// 便携目录不能请求本地模块。现有试玩站也只提供入口脚本和样式。
// 保留普通 Web 的按需图鉴，仅这两种构建将图鉴及其样式并入入口。
export default defineConfig(({ mode }) => {
  if (mode !== 'site' && mode !== 'portable') throw new Error('请选择 site 或 portable 模式')
  const portable = mode === 'portable'
  return {
    envDir: false,
    base: './',
    build: {
      outDir: `dist-${mode}`,
      modulePreload: !portable,
      cssCodeSplit: !portable,
      rolldownOptions: { output: { format: portable ? 'iife' : 'es', codeSplitting: false } },
    },
    plugins: [
      {
        name: 'embedded-fieldbook',
        load(id) {
          if (id === loader)
            return `import * as book from './fieldbook'
              export const loadBook = () => Promise.resolve(book)`
        },
        generateBundle(_, bundle) {
          if (portable) return
          // 任何未能从原地址下载的分块都会导致离线安装整体失败。
          const files = Object.keys(bundle).filter((name) => name.startsWith('assets/'))
          if (
            files.length !== 2 ||
            !files.some((name) => /^assets\/index-[\w-]+\.js$/.test(name)) ||
            !files.some((name) => /^assets\/index-[\w-]+\.css$/.test(name))
          )
            this.error(`试玩站只接受一对入口脚本和样式，实际输出 ${files.join('、')}`)
        },
        transformIndexHtml: {
          order: 'post',
          handler(html) {
            if (!portable) return html
            if (/\bgame-api\b/i.test(html)) throw new Error('便携版入口不能接入账号服务')
            // file: 下使用普通脚本和样式，避免浏览器按跨源模块请求本地文件。
            return html.replace(/<(?:script|link)\b[^>]*>/g, (tag) =>
              tag.replace(' type="module"', ' defer').replace(' crossorigin', ''),
            )
          },
        },
      },
    ],
  }
})
