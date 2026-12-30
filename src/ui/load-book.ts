// 较早的 WebView 会记住首次失败的模块请求。再次翻书时用同一构建的分块，
// 只改变页内片段，实际请求地址与离线缓存键保持不变，不刷新游客的临时小队。
type BookModule = typeof import('./fieldbook')

let attempt = 0
let active: Promise<BookModule> | undefined

function linkedChunk(ext: 'js' | 'css') {
  const root = new URL(/* @vite-ignore */ '.', import.meta.url).href
  for (const link of document.head.querySelectorAll<HTMLLinkElement>('link[href]')) {
    if (!link.href.startsWith(root)) continue
    const name = link.href.slice(root.length)
    if (!/^fieldbook-[\w-]+\.(js|css)$/.test(name) || !name.endsWith(`.${ext}`)) continue
    if (ext === 'css' ? link.sheet?.cssRules.length : link.as === 'script' || link.rel === 'modulepreload')
      return link.href
  }
}

async function fetchBook(): Promise<BookModule> {
  try {
    return await import('./fieldbook')
  } catch (error) {
    // 正常重试仍失败且样式已就绪，才为旧浏览器绕开失败记录。
    if (!import.meta.env.PROD || !attempt || !(error instanceof TypeError) || !linkedChunk('css'))
      throw error
    const chunk = linkedChunk('js')
    if (!chunk) throw error
    return import(/* @vite-ignore */ `${chunk}#retry-${attempt}`)
  }
}

export function loadBook() {
  active ??= fetchBook().catch((error: unknown) => {
    active = undefined
    attempt++
    throw error
  })
  return active
}
