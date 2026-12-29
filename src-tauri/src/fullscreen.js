// 全屏时先让 Esc 退出全屏，避免同一次按键又取消选塔或暂停战斗。
window.addEventListener('keydown', async event => {
  const fullscreen = document.fullscreenElement !== null
  if (event.key !== 'F11' && !(event.key === 'Escape' && fullscreen)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.repeat) return
  try {
    if (fullscreen) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch (error) {
    console.error('切换全屏失败', error)
  }
}, true)
