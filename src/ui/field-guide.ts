import { type Combat, HZ, type Point } from '../core/types'
import type { Preview } from '../rendering/board'
import type { Viewport } from '../rendering/viewport'
import { icon, pic } from './icons'
import { type LessonMode, type LessonStep, nextLesson, reserveSpark } from './lesson'

// 只在真实手势区域旁画手套，不替玩家点击，不占画布命中区。
export const glove = `<svg class="lesson-glove" viewBox="0 0 80 90" aria-hidden="true">
  <path fill="#fffbe1" stroke="#612f16" stroke-width="4" stroke-linejoin="round" d="M41 66C32 61 27 57 21 53L9 46Q2 41 7 35Q10 31 17 33L26 37 10 15Q6 8 12 5Q19 1 24 8L37 26Q38 18 47 21L51 24Q54 18 61 23L65 28Q71 26 75 33Q80 43 72 55L66 65Z"/>
  <path fill="#f2bf70" d="M68 34Q74 42 60 50Q43 60 27 50L40 64 63 63 73 47Q77 35 68 34"/>
  <path stroke="#b37139" stroke-width="3.3" fill="none" stroke-linecap="round" d="M36 26L42 35M51 25L55 32M64 29L66 33M26 37Q35 39 33 48"/>
  <path fill="#ffce3b" stroke="#612f16" stroke-width="4" d="M34 65Q32 61 37 60L65 53Q70 52 71 56L75 68Q76 72 71 74L44 81Q39 82 38 78Z"/>
  <path fill="none" stroke="#fffcaf" stroke-width="4" stroke-linecap="round" d="M40 65L65 59"/>
  <path stroke="#6d3621" stroke-width="2.5" fill="#f3583b" d="M54 58L63 65 57 75 48 68Z"/>
</svg>`

export function lessonLayer() {
  return `<div id="lesson" hidden>
    <div class="lesson-ring" aria-hidden="true">${glove}</div>
    <span class="spark-trail" aria-hidden="true"></span>
    <span class="spark-landing" aria-hidden="true"><b>松手</b></span>
    <span class="spark-tour" aria-hidden="true">${pic('spark')}${glove}</span>
    <aside class="lesson-note">
      ${pic('hero', 'lesson-speaker')}
      <div role="status" aria-atomic="true"><b></b><small></small></div>
      <button type="button" data-act="skip-lesson" aria-label="跳过指引" title="跳过指引">${icon('close')}<span>跳过</span></button>
    </aside>
  </div>`
}

type Box = { left: number; top: number; width: number; height: number }
const bound = (n: number, max: number) => Math.max(7, Math.min(n, max - 7))
function overlap(a: Box, b: Box, pad = 0) {
  return (
    Math.max(0, Math.min(a.left + a.width + pad, b.left + b.width) - Math.max(a.left - pad, b.left)) *
    Math.max(0, Math.min(a.top + a.height + pad, b.top + b.height) - Math.max(a.top - pad, b.top))
  )
}

// 文字靠近目标，先保留真实点按区域，再避开邻台。指引移动不会重排塔章、底栏或地图。
function place(
  root: HTMLElement,
  bubble: HTMLElement,
  spot: HTMLElement,
  board: Viewport,
  step: LessonStep,
  game: Combat,
  selectedSite: number | null,
) {
  const zone = root.getBoundingClientRect()
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect()
    return { left: r.left - zone.left, top: r.top - zone.top, width: r.width, height: r.height }
  }
  const box = rect(spot)
  const ring = root.querySelector('.lesson-ring') as HTMLElement
  const raised = spot.hasAttribute('data-site') && step.id !== 'site'
  const centerX = box.left + box.width / 2
  const centerY = box.top + box.height * (raised ? 0.35 : 0.5)
  const rimWidth = Math.min(box.width + (step.id === 'seed' ? 1 : 8), board.width - 4)
  const rimHeight = box.height + (raised ? 14 : 7)
  ring.style.left = `${centerX - rimWidth / 2}px`
  ring.style.top = `${centerY - rimHeight / 2}px`
  ring.style.width = `${rimWidth}px`
  ring.style.height = `${rimHeight}px`
  const goal = step.tower === undefined ? undefined : board.project(game.level.sites[step.tower])
  const tour = root.querySelector('.spark-tour') as HTMLElement
  if (goal) {
    const dx = goal.x - centerX
    const dy = goal.y - 22 * board.scale - centerY
    const trail = root.querySelector('.spark-trail') as HTMLElement
    const start = Math.max(box.width, box.height) / 2 + 13
    trail.style.left = `${centerX}px`
    trail.style.top = `${centerY}px`
    trail.style.width = `${Math.max(0, Math.hypot(dx, dy) - start - Math.max(22, 78 * board.scale))}px`
    trail.style.transform = `rotate(${Math.atan2(dy, dx)}rad) translateX(${start}px)`
    const landing = root.querySelector('.spark-landing') as HTMLElement
    const diameter = Math.max(38, board.scale * 128)
    landing.style.left = `${goal.x}px`
    landing.style.top = `${centerY + dy}px`
    landing.style.width = `${diameter}px`
    // 入口侧的木台离顶栏近，把松手标记放在远离顶栏的一侧。
    landing.classList.toggle('below', centerY + dy - diameter / 2 < Math.max(93, board.height * 0.18))
    tour.style.removeProperty('--flip-x')
    tour.style.left = `${centerX}px`
    tour.style.top = `${centerY}px`
    tour.style.setProperty('--to-x', `${dx}px`)
    tour.style.setProperty('--to-y', `${dy}px`)
  }
  const controls = Array.from(
    document.querySelectorAll(
      '.hud button:not([data-act=skip-lesson]), .resource-bar, .wave-plaque, #medal-watch, #announcements:not([hidden]):not(:empty)',
    ),
  )
    .map(rect)
    .filter((r) => r.width && r.height)
  // 奖励条与点灯指引在同一帧出现。入场时透明度为零也必须预留它的位置。
  const captions = Array.from(document.querySelectorAll('#tip,#shop'))
    .filter((el) => getComputedStyle(el).opacity !== '0')
    .map(rect)
    .filter((r) => r.width && r.height)
  const sites = Array.from(document.querySelectorAll('#targets [data-site]')).map(rect)
  const gates: Box[] = []
  if (goal && root.matches('[data-hold], [data-tap]')) {
    const label = root.querySelector('.spark-landing b') as HTMLElement
    label.style.translate = ''
    const tag = rect(label)
    const nearSite = (box: Box, gap: number) =>
      sites.some((site, i) => i !== step.tower && overlap(box, site, gap))
    // 邻台与标签之间要留一行破晶收益。放不下时把标签贴在亮圈侧面，避开拖动箭头。
    if (nearSite(tag, tag.height)) {
      const rim = rect(label.parentElement as HTMLElement)
      const left = goal.x > centerX ? rim.left + rim.width - 2 : rim.left - tag.width + 2
      const top = goal.y - tag.height / 2
      const side = { ...tag, left, top }
      if (
        left >= 3 &&
        left + tag.width <= board.width - 3 &&
        !nearSite(side, 0) &&
        ![...controls, ...captions].some((box) => overlap(side, box, 2))
      ) {
        label.style.translate = `${left - tag.left}px ${top - tag.top}px`
        // 手套落到塔上时，从标签另一侧指向塔心。
        if (goal.x > centerX) tour.style.setProperty('--flip-x', '-1')
        gates.push(side)
      }
    }
  }
  // 轻点后的手势沿用原提示条，不摆教学气泡和跳过按钮。
  if (root.hasAttribute('data-tap')) return
  const centers = (obstacle: Box) => ({
    left: obstacle.left + obstacle.width / 2 - 5,
    top: obstacle.top + obstacle.height / 2 - 5,
    width: 10,
    height: 10,
  })
  // 终点英雄和入口不是 DOM 按钮，按战场投影避开。只在步骤或布局变化时取样。
  for (const path of game.level.paths) {
    const start = board.project(path[0])
    const size = Math.max(22, board.scale * 62)
    gates.push({ left: start.x - size, top: start.y - size, width: 2 * size, height: 2 * size })
  }
  const path = game.level.paths[0]
  const end = board.project(path[path.length - 1])
  const u = board.scale
  gates.push({ left: end.x - 90 * u, top: end.y - 155 * u, width: 180 * u, height: 202 * u })
  // 只在手势出现或布局变化时避开已有小兽，不能每帧追着移动的队伍挪提示。
  if (step.id === 'spark') {
    const radius = Math.max(15, 48 * u)
    for (const enemy of game.enemies) {
      const p = board.project(enemy)
      gates.push({ left: p.x - radius, top: p.y - 1.5 * radius, width: radius * 2, height: radius * 2 })
    }
  }
  const controlCenters = controls.map(centers)
  const siteCenters = sites.map(centers)
  const openSite = step.id === 'seed' && selectedSite !== null ? siteCenters[selectedSite] : undefined
  // 取整个气泡的布局尺寸，内部头像和台词入场时不移动跳过按钮。
  const width = bubble.offsetWidth
  const height = bubble.offsetHeight
  const gap = board.height < 420 ? 13 : 21
  const left = bound(centerX - width / 2, board.width - width)
  const top = bound(centerY - height / 2, board.height - height)
  let pick = { cost: Infinity, x: 0, y: 0 }
  const tryAt = (x: number, y: number) => {
    x = bound(x, board.width - width)
    y = bound(y, board.height - height)
    const label = { left: x, top: y, width, height }
    const skip = { left: x + width - 52, top: y, width: 52, height }
    let cost = Math.hypot(x + width / 2 - centerX, y + height / 2 - centerY)
    cost += overlap(label, box, 10) * 700
    // 即使很挤也不能让跳过按钮落在可交互的中心。其他空间只按遮挡面积计分。
    for (const center of controlCenters) if (overlap(label, center)) cost += 3000000
    for (const center of siteCenters) if (overlap(label, center)) cost += 800000
    // 再点原木台可收起塔章。触屏会吸附到附近的“跳过”，中心两侧各留 15px。
    if (openSite && overlap(skip, openSite, 10)) cost += 3000000
    if (cost >= pick.cost) return
    for (const obstacle of controls)
      cost += 12 * overlap(label, obstacle, 3) + 120 * overlap(skip, obstacle, 2)
    for (const site of sites) cost += overlap(label, site, 1) * 0.6 + overlap(skip, site, 2) * 24
    for (const gate of gates) cost += overlap(label, gate) * 14 + overlap(skip, gate) * 70
    if (goal) {
      // 尽量让出手套从图标飞往炮塔的路径。
      for (let i = 1; i <= 9; i++) {
        const dx = centerX + ((goal.x - centerX) * i) / 10
        const dy = centerY + ((goal.y - centerY) * i) / 10
        cost += overlap(label, { left: dx - 13, top: dy - 18, width: 26, height: 36 }) * 3
      }
    }
    for (const caption of captions) cost += overlap(label, caption) * 2
    if (cost < pick.cost) pick = { x, y, cost }
  }
  // 竖屏优先用地图下沿和波次牌之间的留白，避免小兽刚好从提示下经过。
  if (board.vertical && (goal || step.id === 'reserve')) {
    const dock = rect(document.querySelector('.wave-plaque') as HTMLElement)
    if (dock.top > board.height / 2) {
      for (const x of [(board.width - width) / 2, left]) tryAt(x, dock.top - height - 6)
    }
  }
  for (const r of [0, -0.26, 0.26, -0.44, 0.44]) {
    tryAt(left + r * width, centerY - rimHeight / 2 - gap - height)
    tryAt(left + r * width, centerY + rimHeight / 2 + gap)
    tryAt(centerX + rimWidth / 2 + gap, top + r * height)
    tryAt(centerX - rimWidth / 2 - gap - width, top + r * height)
  }
  if (pick.cost > board.width) {
    const grid = [0, 0.25, 0.5, 0.75, 1].map((part) => part * (board.width - width))
    for (const x of grid) for (let y = 7; y + height < board.height; y += 8) tryAt(x, y)
    // 小方屏只剩一条窄缝时，优先放在相邻两排中心之间。
    if (pick.cost > 4000)
      for (const site of [...sites, ...controls])
        for (const x of grid) {
          tryAt(x, site.top + site.height / 2 + 5)
          tryAt(x, site.top + site.height / 2 - 5 - height)
        }
  }
  bubble.style.left = `${Math.round(pick.x)}px`
  bubble.style.top = `${Math.round(pick.y)}px`
  // 选手指朝向时也避开卡片价签和说明。
  let best = Infinity
  for (const x of [1, -1])
    for (const y of [1, -1]) {
      const size = Math.min(57, Math.max(34, board.height * 0.07))
      const finger = {
        left: centerX + x * rimWidth * 0.23 - (x === 1 ? 0 : size),
        top: centerY + y * rimHeight * 0.23 - (y === 1 ? 0 : size),
        width: size,
        height: size,
      }
      let cost =
        overlap(finger, { left: pick.x, top: pick.y, width, height }) * 2 +
        100 *
          (size * size -
            overlap(finger, { left: 4, top: 4, width: board.width - 8, height: board.height - 8 }))
      for (const other of controls) cost += overlap(finger, other)
      if (cost >= best) continue
      best = cost
      ring.style.setProperty('--flip-x', String(x))
      ring.style.setProperty('--flip-y', String(y))
    }
}

export class FieldGuide {
  private readonly root = document.getElementById('lesson') as HTMLElement
  private readonly note = this.root.querySelector('.lesson-note') as HTMLElement
  private stamp = ''
  private view?: Viewport
  private meter = ''
  private activeUntil = 0
  private nextExpiry = Infinity
  private focusLeft = 0
  private assisted = false
  private reviewWave = 0
  private tapTimer = 0
  private showHold = false
  private mode: LessonMode

  constructor(
    game: Combat,
    private learned: boolean,
  ) {
    this.mode = learned || game.level.id !== 'meadow' ? 'off' : 'begin'
    for (const tower of game.towers) this.activeUntil = Math.max(this.activeUntil, tower.litUntil)
  }

  // 第一次拖动时留出看清范围的时间。慢放只分配前台时间，不改战斗步和存档速度。
  beginFocus(game: Combat, tracking?: string) {
    if (
      this.assisted ||
      this.learned ||
      tracking ||
      !game.sparks ||
      game.level.id !== 'meadow' ||
      game.phase !== 'active' ||
      reserveSpark(game)
    )
      return
    this.assisted = true
    this.focusLeft = 8000
    this.root.dataset.slow = 'true'
  }

  endFocus() {
    if (!this.focusLeft) return
    this.focusLeft = 0
    delete this.root.dataset.slow
  }

  battleTime(delta: number) {
    if (!this.focusLeft) return delta
    const part = Math.min(delta, this.focusLeft)
    if (part === this.focusLeft) this.endFocus()
    else this.focusLeft -= part
    return delta - part * 0.75
  }

  stop() {
    this.learned = true
    this.showHold = false
    this.mode = 'off'
    this.hide()
  }

  review(mode: 'begin' | 'lamp', wave: number) {
    this.mode = mode
    this.reviewWave = wave
  }

  get teaching() {
    return !this.root.hidden && !this.tapTimer
  }

  get running() {
    return this.activeUntil > 0
  }

  cancelTap() {
    if (this.tapTimer) this.hide()
  }

  private hide(dragging = false) {
    if (!dragging) this.endFocus()
    if (this.tapTimer) {
      window.clearTimeout(this.tapTimer)
      this.tapTimer = 0
      delete this.root.dataset.tap
    }
    if (this.root.hidden) return
    this.stamp = ''
    this.root.hidden = true
    delete this.root.dataset.step
    delete this.root.dataset.hold
  }

  update(game: Combat, choice: Preview, board: Viewport, sell: boolean, tracking?: string, tapped = false) {
    // 暂停时已撤销拖动。若期间转屏，等恢复后按最新投影摆放手势。
    if (game.paused && !tracking) return
    const mode = this.mode === 'off' && !this.learned && game.sparks ? 'lamp' : this.mode
    let step = tracking ? undefined : nextLesson(game, choice, mode, sell)
    if (step?.id === 'spark' || step?.id === 'reserve') {
      // 包括波间首次破晶。连续游玩和续局都从同一波计时，只有主动重看才重新演示。
      const since = Math.max(game.stats.firstClearWave, this.reviewWave)
      if (game.wave > since + 1 || (step.id === 'reserve' && game.wave > since)) step = undefined
    }
    // 主动轻点只演示一轮。点塔时跟随新选择，不延长教学波次或重置慢放。
    if (step) {
      this.cancelTap()
      // 第一次点完就松手时，改教连续拖动。随后点塔只改变示范落点，不代替玩家消耗萤火。
      if (step.id === 'spark') {
        if (tapped) this.showHold = true
        if (this.showHold) {
          step.action = '按住萤火，先别松手'
          step.benefit =
            choice.site === step.tower ? '拖到这座塔再松手 · 射速翻倍' : '拖到塔上再松手 · 射速翻倍'
        }
      }
    } else if ((tapped || this.tapTimer) && !tracking) {
      const cue = nextLesson(game, choice, 'lamp', sell)
      if (cue?.id === 'spark') {
        step = cue
        if (!this.tapTimer) {
          this.root.dataset.tap = ''
          this.tapTimer = window.setTimeout(() => this.hide(), 2200)
        }
      }
    }
    if (!step) return this.hide(choice.lighting)
    this.endFocus()
    const signature = [
      step.id,
      step.anchor,
      step.tower,
      step.benefit,
      game.phase,
      game.towers.length,
      game.crystals.length,
      choice.site,
      game.focus?.type,
    ].join('/')
    if (this.view === board && signature === this.stamp) return
    const spot = document.querySelector<HTMLElement>(step.anchor)
    if (!spot || spot.hidden) return this.hide()
    this.view = board
    this.stamp = signature
    this.root.hidden = false
    this.root.dataset.step = step.id
    this.root.toggleAttribute('data-hold', step.id === 'spark' && this.showHold && !this.tapTimer)
    this.root.classList.toggle('before-battle', game.phase === 'ready')
    ;(this.note.querySelector('b') as HTMLElement).textContent = step.action
    ;(this.note.querySelector('small') as HTMLElement).textContent = step.benefit
    place(this.root, this.note, spot, board, step, game, choice.site)
  }

  gain(from: Point, board: Viewport, reduced: boolean) {
    const button = document.getElementById('wings') as HTMLElement
    if (reduced) return
    const start = board.project(from)
    const target = button.getBoundingClientRect()
    const layer = document.querySelector('.hud') as HTMLElement
    const bounds = layer.getBoundingClientRect()
    const end = {
      x: target.left + target.width / 2 - bounds.left,
      y: target.top + target.height / 2 - bounds.top,
    }
    const flight = document.createElement('span')
    flight.className = 'spark-flight'
    flight.innerHTML = pic('spark')
    const point = (x: number, y: number, zoom: number) =>
      `translate(${x}px,${y}px) translate(-50%,-50%) scale(${zoom})`
    layer.append(flight)
    flight.animate(
      [
        { transform: point(start.x, start.y, 0.45), opacity: 0.4 },
        { transform: point(start.x, start.y - 18, 1.25), opacity: 1, offset: 0.24 },
        {
          transform: point((start.x + end.x) / 2, Math.max(44, (start.y + end.y) / 2 - 50), 1.04),
          opacity: 1,
          offset: 0.65,
        },
        { transform: point(end.x, end.y, 0.6), opacity: 0.8 },
      ],
      { duration: 680, easing: 'ease-in-out' },
    ).onfinish = () => flight.remove()
  }

  light(game: Combat) {
    this.activeUntil = Math.max(...game.towers.map((t) => t.litUntil))
    this.stop()
    this.clock(game, true)
  }

  clock(game: Combat, force = false) {
    if (!this.activeUntil || (!force && game.tick < this.nextExpiry)) return
    this.nextExpiry = Infinity
    let count = 0
    let until = 0
    for (const t of game.towers)
      if (t.litUntil > game.tick) {
        count++
        until = Math.max(t.litUntil, until)
        this.nextExpiry = Math.min(this.nextExpiry, t.litUntil)
      }
    this.activeUntil = until
    if (until) this.nextExpiry = Math.min(this.nextExpiry, game.tick + 1 + ((until - game.tick - 1) % HZ))
    const text = count ? `×2 ${Math.ceil((until - game.tick) / HZ)}s` : ''
    const stamp = `${count}/${text}`
    if (stamp === this.meter) return
    this.meter = stamp
    const label = document.getElementById('light-time') as HTMLElement
    label.hidden = !text
    label.dataset.count = String(count)
    label.textContent = text
    label.title = count ? `${count} 座塔正在加速` : ''
  }
}
