// 只允许补取当前构建已经登记在页面里的图鉴分块，避免整页刷新导致临时游客丢档。
type BookModule = typeof import('./fieldbook')

let attempt = 0
let active: Promise<BookModule> | undefined

function linkedChunk(ext: 'js' | 'css') {
  const root = new URL(/* @vite-ignore */ '.', import.meta.url).href
  for (const link of document.head.querySelectorAll<HTMLLinkElement>('link[href]')) {
    if (!link.href.startsWith(root)) continue
    const name = link.href.slice(root.length)
    if (!/^fieldbook-[\w-]+\.(js|css)$/.test(name) || !name.endsWith(`.${ext}`)) continue
    if (ext === 'css' ? link.rel === 'stylesheet' : link.as === 'script' || link.rel === 'modulepreload')
      return link
  }
}

// 首次加载一直不返回时，用户可以主动补取。旧请求由浏览器自行结束。
async function retrySlowBook(script: HTMLLinkElement, style: HTMLLinkElement): Promise<BookModule> {
  const suffix = `?retry=${++attempt}`
  const styles = style.sheet?.cssRules.length ? undefined : new Promise<void>((resolve, reject) => {
    const replacement = document.createElement('link')
    replacement.rel = 'stylesheet'
    replacement.href = style.href + suffix
    replacement.onload = () => resolve()
    replacement.onerror = () => {
      replacement.remove()
      reject(new Error('图鉴样式加载失败'))
    }
    document.head.appendChild(replacement)
  })
  const [book] = await Promise.all([import(/* @vite-ignore */ script.href + suffix), styles])
  return book
}

async function fetchBook(): Promise<BookModule> {
  try {
    return await import('./fieldbook')
  } catch (error) {
    // 正常重试仍失败且样式已就绪，才为旧浏览器绕开失败记录。
    if (!import.meta.env.PROD || !attempt || !(error instanceof TypeError)) throw error
    if (!linkedChunk('css')?.sheet?.cssRules.length) throw error
    const chunk = linkedChunk('js')
    if (!chunk) throw error
    return import(/* @vite-ignore */ `${chunk.href}#retry-${attempt}`)
  }
}

export function loadBook(renew = false) {
  if (active && !renew) return active
  const script = renew && linkedChunk('js')
  const style = renew && linkedChunk('css')
  const request = script && style ? retrySlowBook(script, style) : fetchBook()
  active = request
  void request.catch(() => {
    if (active !== request) return
    active = undefined
    attempt++
  })
  return request
}
