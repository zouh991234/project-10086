// 构建时在文件头写入 release 和 entries。缓存名称同时区分目录和版本。
const scope = self.registration.scope
if (scope === `${self.location.origin}/` || scope !== new URL('./', self.location.href).href) {
  throw new Error('离线游戏只支持独立子目录')
}
const prefix = `yadeng-offline:${encodeURIComponent(scope)}:`
const cacheName = prefix + release
const resources = new Map(entries.map(([name, integrity]) => [new URL(name, scope).href, integrity]))

// 仅从同一试玩目录的旧包复用图片。旧缓存和 HTTP 缓存都不能代替当前清单的完整性校验。
async function previousImage(previous, request) {
  if (!previous || !self.crypto?.subtle) return
  const response = await caches.match(request.url, { cacheName: previous })
  if (response?.status !== 200 || response.redirected || response.url !== request.url) return
  const bytes = await response.clone().arrayBuffer()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (`sha256-${btoa(String.fromCharCode(...hash))}` === request.integrity) return response
}

async function prepareImages(cache, previous, images) {
  let next = 0
  let failed = false
  const download = async () => {
    while (!failed && next < images.length) {
      const request = images[next++]
      try {
        const image = await previousImage(previous, request).catch(() => {
          // 旧缓存本身不可读时仍能用网络修复。新响应的完整性或落盘失败必须阻止切换。
          console.warn('旧版插画读取失败，正在重新下载并校验')
          return undefined
        })
        if (image) {
          await cache.put(request, image)
        } else if (previous) {
          await cache.add(request)
        } else {
          // 首次安装时，营地和当前关卡可能已下载。内容过期则按清单另取一份。
          try {
            await cache.add(new Request(request, { cache: 'force-cache' }))
          } catch {
            await cache.add(request)
          }
        }
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  // 给前台操作留出下载空间，控制同时校验的图像数。写入全部结束后才能回收未完成的候选包。
  const tasks = await Promise.allSettled(Array.from({ length: 3 }, download))
  const failure = tasks.find((item) => item.status === 'rejected')
  if (failure) throw failure.reason
}

async function install() {
  const shell = []
  const images = []
  for (const [url, integrity] of resources) {
    const request = new Request(url, {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', integrity, priority: 'low',
    })
    if (/\.(?:webp|png|svg)$/.test(url)) images.push(request)
    else shell.push(request)
  }
  // 第一次安装时，带内容指纹的 JS 和 CSS 刚由页面加载过。沿用请求上的完整性校验；
  // 页面、注册脚本、清单以及版本升级始终访问服务器，保留当前响应策略。
  const names = await caches.keys()
  const previous = names.filter((name) => name.startsWith(prefix) && name !== cacheName).at(-1)
  const cache = await caches.open(cacheName)
  try {
    if (previous) await cache.addAll(shell)
    else {
      const initial = shell.map((request) =>
        /\/assets\/index-[\w-]+\.(js|css)$/.test(request.url)
          ? new Request(request, { cache: 'force-cache' })
          : request,
      )
      try {
        await cache.addAll(initial)
      } catch {
        // addAll 整批提交。浏览器缓存里有损坏的同名资源时，用联网原文重试一次。
        await cache.addAll(shell)
      }
    }
    await prepareImages(cache, previous, images)
  } catch (error) {
    if (!names.includes(cacheName)) await caches.delete(cacheName)
    throw error
  }
}

self.addEventListener('install', (event) => event.waitUntil(install()))

// 允许玩家在营地手动更新。另一试玩窗口可能仍在战斗，不能统一强制换包。
self.addEventListener('message', (event) => {
  if (event.data !== 'update-from-camp' || !event.source?.url.startsWith(scope)) return
  const caller = event.source
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    if (clients.some((client) => client.id !== caller.id && client.url.startsWith(scope))) {
      caller.postMessage('other-game-open')
      return
    }
    await self.skipWaiting()
  })())
})

// 未手动更新时沿用浏览器的等待阶段，旧版所有游戏页面关闭后再换包。
async function activate() {
  await self.clients.claim()
  const names = await caches.keys()
  const old = names.filter((name) => name.startsWith(prefix) && name !== cacheName)
  await Promise.all(old.map((name) => caches.delete(name)))
}

self.addEventListener('activate', (event) => event.waitUntil(activate()))

async function serve(url, request) {
  try {
    const cached = await caches.match(url, { cacheName })
    if (cached) return cached
  } catch (error) {
    console.warn('读取离线资源失败', error)
  }
  return fetch(request)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('range')) return
  // 图集和图鉴手动重取时可复用已登记的同版缓存。未命中仍按原请求独立下载。
  let url = request.mode === 'navigate' && request.url === scope ? `${scope}index.html` : request.url
  if (url.startsWith(`${scope}art/`)) url = url.replace(/(\.webp)\?retry=[1-9]\d*$/, '$1')
  if (url.startsWith(`${scope}assets/fieldbook-`))
    url = url.replace(/(\.(?:js|css))\?retry=[1-9]\d*$/, '$1')
  if (resources.has(url)) event.respondWith(serve(url, request))
})
