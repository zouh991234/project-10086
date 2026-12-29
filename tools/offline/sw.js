// 构建时在文件头写入 release 和 entries。缓存名称同时区分目录和版本。
const scope = self.registration.scope
if (scope === `${self.location.origin}/` || scope !== new URL('./', self.location.href).href) {
  throw new Error('离线试玩只支持独立子目录')
}
const prefix = `yadeng-offline:${encodeURIComponent(scope)}:`
const cacheName = prefix + release
const resources = new Map(entries.map(([name, integrity]) => [new URL(name, scope).href, integrity]))

async function install() {
  const requests = Array.from(
    resources,
    ([url, integrity]) =>
      new Request(url, {
        mode: 'same-origin',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        integrity,
      }),
  )
  // 回退时同名缓存可能仍在使用。失败只回收新建的空缓存。
  const existing = await caches.has(cacheName)
  const cache = await caches.open(cacheName)
  try {
    await cache.addAll(requests)
  } catch (error) {
    if (!existing) await caches.delete(cacheName)
    throw error
  }
}

self.addEventListener('install', (event) => event.waitUntil(install()))

// 保留浏览器的等待阶段。旧版的所有游戏页面关闭后再换包。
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
  const url = request.mode === 'navigate' && request.url === scope ? `${scope}index.html` : request.url
  if (resources.has(url)) event.respondWith(serve(url, request))
})
