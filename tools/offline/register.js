// 只在独立试玩子目录启用。直接打开普通构建、根站或其他入口时不接管页面。
const scope = new URL('./', import.meta.url)
function report(text) {
  document.documentElement.dataset.offline = text
  document.dispatchEvent(new Event('offline-status'))
}

function watch(registration) {
  const apply = document.createElement('button')
  apply.className = 'wood'
  apply.id = 'offline-apply'
  apply.type = 'button'
  apply.textContent = '立即更新'
  let pending
  let timeout
  function addControl() {
    const label = document.querySelector('#game.camp #offline-status')
    if (label && registration.waiting && !pending && !label.contains(apply)) label.append(' ', apply)
    if (!registration.waiting) apply.remove()
  }
  function keepSettingsOpen(event) {
    if (!pending) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function stop(text) {
    clearTimeout(timeout)
    pending = undefined
    report(text)
    addControl()
  }
  apply.addEventListener('click', () => {
    if (pending || !registration.waiting || !document.querySelector('#game.camp #offline-status')) return
    pending = registration.waiting
    report('正在切换新版…')
    timeout = setTimeout(() => stop('新版已就绪，关闭所有游戏页面后重开即可更新'), 6000)
    try {
      pending.postMessage('update-from-camp')
    } catch {
      stop('更新状态已变化，请关闭游戏窗口后重开')
    }
  })
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.source === pending && event.data === 'other-game-open')
      stop('请先关闭其他游戏页面，再点更新')
  })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!pending || navigator.serviceWorker.controller !== pending) return
    if (document.querySelector('#game.camp')) location.reload()
    else stop('新版已就绪，回到营地后重开即可更新')
  })
  // 设置由游戏在每次打开时重建，桌面版和普通网页不载入此模块。
  const panel = document.querySelector('#panel')
  if (panel) {
    // 换包期间不让「完成」、点空白处或 Esc 提前返回旧营地。其他窗口占用或超时后恢复操作。
    panel.addEventListener('cancel', keepSettingsOpen, true)
    panel.addEventListener('click', keepSettingsOpen, true)
    new MutationObserver(addControl).observe(panel, { childList: true })
  }
  function showStatus() {
    if (pending) return
    if (registration.waiting) report('新版已就绪')
    else if (registration.installing && registration.active) report('正在下载新版，可继续游玩')
    else if (registration.active?.state === 'activated') report('已可离线游玩')
    else if (registration.installing || registration.active) report('正在准备离线关卡…')
    else report('离线包未就绪，请联网重开')
    addControl()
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
        console.warn('未能启用离线关卡', error)
      })
  })
}
