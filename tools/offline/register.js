// 只在独立试玩子目录启用。直接打开普通构建、根站或其他入口时不接管页面。
const scope = new URL('./', import.meta.url)
function report(text) {
  document.documentElement.dataset.offline = text
  document.dispatchEvent(new Event('offline-status'))
}

function watch(registration) {
  function showStatus() {
    if (registration.waiting) report('新版已就绪，关闭所有试玩页面后重开即可更新')
    else if (registration.active?.state === 'activated') report('已可离线游玩')
    else if (registration.installing || registration.active) report('正在准备离线关卡…')
    else report('离线包未就绪，请联网重开')
  }
  function check() {
    const worker = registration.installing ?? registration.waiting ?? registration.active
    worker?.addEventListener('statechange', showStatus)
    showStatus()
  }
  registration.addEventListener('updatefound', check)
  check()
}

if (
  'serviceWorker' in navigator &&
  scope.origin === location.origin &&
  scope.pathname !== '/' &&
  (location.pathname === scope.pathname || location.pathname === `${scope.pathname}index.html`)
) {
  window.addEventListener('load', () => {
    report('正在准备离线关卡…')
    navigator.serviceWorker
      .register(new URL('sw.js', scope), { scope: scope.href, updateViaCache: 'none' })
      .then(watch)
      .catch((error) => {
        report('离线包未就绪，请联网重开')
        console.warn('未能启用离线试玩', error)
      })
  })
}
