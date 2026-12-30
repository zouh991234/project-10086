import { lightTargets } from '../core/abilities'
import { TOWERS } from '../core/content'
import { HZ, LIGHT, type Tower } from '../core/types'
import { icon, pic } from './icons'
import { frame } from './menu'

// 相邻两座在半径内，两端则互相够不到。只把示例塔交给正式选塔规则，不持有玩家的对局。
const spacing = 320
const towers: Tower[] = (['pod', 'nut', 'bell'] as const).map((kind, site) => ({
  kind,
  site,
  x: site * spacing,
  y: 0,
  grade: 1,
  spent: TOWERS[kind].ranks[0].cost,
  cooldown: 0,
  litUntil: 0,
  lastShot: -HZ,
  aim: null,
  born: 0,
}))
const intro = '按住萤火，拖到中间的塔再松手'
const rule = '看落点，金线相连的塔一起加速'
const center = (site: number) => `${((site + 0.5) / towers.length) * 100}%`

export function practicePanel() {
  const rows = towers
    .map(({ kind, site }) => `<span data-drill="${site}">${pic(kind)}<b>×2</b></span>`)
    .join('')
  return frame(
    '萤火点灯',
    `<div class="spark-board" data-state="idle" style="--reach:${((2 * LIGHT.reach) / (spacing * towers.length)) * 100}%">
      <div class="practice-paint" aria-hidden="true" style="background-image:url('./art/thumbs/meadow.webp')"></div>
      <i class="practice-reach"></i><i class="practice-link"></i>
      <div class="drill-sites" aria-hidden="true">${rows}</div>
      <button id="practice-spark" type="button" aria-describedby="practice-tip" aria-label="练习点灯，拖到塔上松手。键盘左右键选塔，回车点亮。">
        ${pic('spark')}<b>拖萤火</b>
      </button>
      <div class="practice-fly" hidden>${pic('spark')}</div>
    </div>
    <div class="practice-guide">
      <div id="practice-tip" role="status" aria-atomic="true"><strong>${intro}</strong><span>${rule}</span></div>
      <p class="practice-safe">${icon('pause')}战斗已暂停 · 练习不消耗萤火</p>
      <div class="menu-row">
        <button class="wood" data-act="close">返回暂停</button>
        <button class="primary" data-act="practice-follow">${icon('play')}回战场跟练</button>
      </div>
    </div>`,
    'close',
    'spark-school',
  )
}

/** 指针只属于练习键。鼠标抬起、触摸结束、取消和键盘确认均不产生战斗命令。 */
export function mountPractice(panel: HTMLElement, chime: () => void) {
  const field = panel.querySelector('.spark-board') as HTMLElement
  const key = field.querySelector('#practice-spark') as HTMLButtonElement
  const fly = field.querySelector('.practice-fly') as HTMLElement
  const pads = Array.from(field.querySelectorAll<HTMLElement>('[data-drill]'))
  const title = panel.querySelector('#practice-tip strong') as HTMLElement
  const hint = panel.querySelector('#practice-tip span') as HTMLElement
  let pointer: number | undefined
  let site = -1

  function paint(at: number, state: 'idle' | 'cancel' | 'aim' | 'done') {
    if (site === at && field.dataset.state === state) return
    site = at
    field.dataset.state = state
    const links = lightTargets(towers, at, 0).map(({ tower }) => tower.site)
    for (const [i, pad] of pads.entries()) {
      pad.classList.toggle('lit', links.includes(i))
      pad.classList.toggle('origin', i === site)
    }
    if (state === 'idle' || state === 'cancel') {
      title.textContent = state === 'idle' ? intro : '继续按住，移到塔上'
      hint.textContent = state === 'idle' ? rule : '拖回红圈松手可取消'
      return
    }
    field.style.setProperty('--from', center(at))
    field.style.setProperty('--left-site', center(Math.min(...links)))
    field.style.setProperty('--right-site', center(Math.max(...links)))
    const count = links.length
    title.textContent =
      state === 'aim'
        ? `${TOWERS[towers[at].kind].name} · ${pointer === undefined ? '回车' : '松手'}点亮 ${count} 座`
        : `点亮 ${count} 座 · 射速翻倍 ${LIGHT.ticks / HZ} 秒`
    hint.textContent =
      state === 'aim'
        ? '标有 ×2 的塔会一起亮起'
        : count === 3
          ? '试试两边，比较能连到几座塔'
          : '再试试中间，能连到两边'
    if (state === 'done') chime()
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    const { clientX: x, clientY: y } = event
    const rect = field.getBoundingClientRect()
    const pointed = document.elementFromPoint(x, y)
    const node = pointed?.closest<HTMLElement>('[data-drill]')
    const target = node ? pads.indexOf(node) : -1
    const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    fly.hidden = !inside || key.contains(pointed)
    if (!fly.hidden) {
      fly.style.left = `${x - rect.left}px`
      fly.style.top = `${y - rect.top}px`
    }
    paint(target, target < 0 ? 'cancel' : 'aim')
  }

  function cancel() {
    // 转屏时保留捕获直到手指抬起，避免收尾点击落进弹层外侧。
    pointer = undefined
    field.removeAttribute('data-dragging')
    fly.hidden = true
    paint(-1, 'idle')
  }

  key.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary || pointer !== undefined) return
    pointer = event.pointerId
    field.setAttribute('data-dragging', '')
    key.setPointerCapture(pointer)
    move(event)
  }
  // 触屏拖放结束后的第一击可直接退出练习，避免被当作惯性滚动的制动手势。
  key.addEventListener(
    'touchmove',
    (event) => {
      if (event.cancelable) event.preventDefault()
    },
    { passive: false },
  )
  key.onpointermove = move
  key.onpointerup = (event) => {
    if (event.pointerId !== pointer) return
    move(event)
    pointer = undefined
    field.removeAttribute('data-dragging')
    fly.hidden = true
    if (site < 0) cancel()
    else paint(site, 'done')
  }
  key.onpointercancel = key.onlostpointercapture = (event) => {
    if (pointer === event.pointerId) cancel()
  }
  key.oncontextmenu = (event) => event.preventDefault()
  key.onkeydown = (event) => {
    if (pointer !== undefined || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const start = site < 0 ? 1 : site
      paint(Math.max(0, Math.min(2, start + (event.key === 'ArrowLeft' ? -1 : 1))), 'aim')
    }
  }
  key.onclick = (event) => {
    if (event.detail === 0 && pointer === undefined) paint(site < 0 ? 1 : site, 'done')
  }
  key.focus({ preventScroll: true })
  return cancel
}
