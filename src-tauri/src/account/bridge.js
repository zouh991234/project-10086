// 只有带账号入口的 Windows 包会注入。凭据与 HTTP 头只由原生宿主管理。
;(() => {
  if (window !== window.top || location.origin !== 'https://tauri.localhost') return
  const request = async (action, body = null, playerId = null) =>
    window.__TAURI_INTERNALS__.invoke('account_request', { action, body, playerId })
  Object.defineProperty(window, 'yadengAccount', {
    value: Object.freeze({ request }),
    writable: false,
    configurable: false,
  })
})()
