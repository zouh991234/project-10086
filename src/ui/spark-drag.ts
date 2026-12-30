import { type Combat, HZ, LIGHT, type Point } from '../core/types'
import type { Preview } from '../rendering/board'
import { aimSpark, type SparkAim } from '../rendering/spark-aim'
import type { Viewport } from '../rendering/viewport'

const seconds = LIGHT.ticks / HZ

/** 从萤火键发起的独立瞄准。只读战场，松手时把至多一个有效塔位交给战斗。 */
export class SparkDrag {
  private readonly button = document.getElementById('wings') as HTMLButtonElement
  private readonly tip = document.getElementById('spark-drag') as HTMLElement
  private readonly cancel = document.getElementById('spark-cancel') as HTMLElement
  private readonly prompt = this.cancel.querySelector('span') as HTMLElement
  private readonly title = this.tip.querySelector('b') as HTMLElement
  private readonly effect = this.tip.querySelector('small') as HTMLElement
  private readonly boosts = this.tip.querySelector('.spark-boosts') as HTMLElement
  private origin!: DOMRect
  private bounds!: DOMRect
  private from?: { id: number; x: number; y: number }
  private away = false
  private lastKey = ''
  private lastPoint?: Point
  private view!: Viewport
  preview?: Preview

  constructor(
    private readonly game: Combat,
    private readonly canvas: HTMLCanvasElement,
  ) {}

  get pointerId() {
    return this.from?.id
  }

  get keyboard() {
    return !!this.preview && !this.from
  }

  get moved() {
    return this.away
  }

  begin(view: Viewport, site: number | null, event?: PointerEvent) {
    const { game } = this
    if (this.preview || game.paused || !game.sparks) return false
    const eligible = game.towers.filter((tower) => tower.kind !== 'fan')
    if (!eligible.length) return false
    this.view = view
    this.bounds = this.canvas.getBoundingClientRect()
    this.origin = this.button.getBoundingClientRect()
    this.away = false
    this.preview = { site: null, kind: null, lighting: true }
    this.tip.hidden = false
    this.cancel.hidden = false
    if (event) {
      this.from = { id: event.pointerId, x: event.clientX, y: event.clientY }
      this.button.setPointerCapture(event.pointerId)
      this.move(event)
    } else {
      const first = eligible.find((tower) => tower.site === site) ?? eligible[0]
      this.button.focus({ preventScroll: true })
      this.place(view.project(first))
    }
    return true
  }

  move(event: PointerEvent) {
    const from = this.from
    if (!from || event.pointerId !== from.id) return
    const { clientX: x, clientY: y } = event
    if (Math.hypot(x - from.x, y - from.y) > 8) this.away = true
    const r = this.origin
    const overButton = x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6
    const point = { x: x - this.bounds.left, y: y - this.bounds.top }
    // 捕获指针后 event.target 一直是萤火键。重查指下的真实控件，不能穿透血条或操作栏。
    if (!this.away || overButton || document.elementFromPoint(x, y) !== this.canvas) {
      this.lastPoint = undefined
      this.show(point)
    } else this.place(point)
  }

  navigate(key: string) {
    const current = this.preview?.spark?.site
    if (!this.keyboard || current == null) return
    const start = this.view.project(this.game.level.sites[current])
    const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
    const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
    let pick: Point | undefined
    let closest = Infinity
    for (const tower of this.game.towers) {
      if (tower.kind === 'fan' || tower.site === current) continue
      const point = this.view.project(tower)
      const x = point.x - start.x
      const y = point.y - start.y
      const forward = x * dx + y * dy
      const score = forward + 2 * Math.abs(x * dy - y * dx)
      if (forward > 0 && score < closest) {
        pick = point
        closest = score
      }
    }
    if (pick) this.place(pick)
  }

  // 松手前再算一次。手指不动时，先前的余光也可能已到期。
  refresh() {
    if (this.lastPoint) this.place(this.lastPoint)
  }

  private place(point: Point) {
    this.lastPoint = point
    this.show(point, aimSpark(this.game, this.view, point))
  }

  private show(point: Point, aim?: SparkAim) {
    if (!this.preview) return
    this.preview.spark = aim
    const state = aim?.state ?? (this.away ? 'cancel' : 'held')
    const links = aim?.targets ?? []
    const count = links.filter((link) => !link.from).length
    const relay = links.length - count
    const waiting = this.game.phase === 'break' && !this.game.focus
    const key = [state, aim?.site, count, relay, waiting, ...links.map(({ tower }) => tower.site)].join('/')
    if (this.lastKey !== key) {
      this.lastKey = key
      this.tip.dataset.state = state
      this.tip.dataset.count = String(count)
      this.tip.dataset.relay = String(relay)
      if (aim?.site != null) this.tip.dataset.site = String(aim.site)
      else delete this.tip.dataset.site
      // 拿起时先提示拖动。只有真正拖离图标，原位才变为可撤销的红圈。
      const lifted = state === 'held'
      if (this.cancel.classList.contains('lift') !== lifted) {
        this.cancel.classList.toggle('lift', lifted)
        this.prompt.textContent = lifted ? '拖起' : '取消'
      }
      this.cancel.classList.toggle('over', state === 'cancel')
      this.boosts.replaceChildren()
      if (state === 'aim') {
        // 和金圈共用同一次选塔结果，避免圈缘的塔看起来也能获得加速。
        const u = this.view.scale
        for (const { tower, from } of links) {
          const target = this.view.project(tower)
          const badge = document.createElement('span')
          badge.dataset.boostSite = String(tower.site)
          if (from) badge.className = 'relay'
          // 主塔还要避开指尖上方的萤火，小屏不能只按世界比例缩放。
          const dx =
            tower.site === aim?.site
              ? Math.max(33, 54 * u, Math.min(62, Math.min(this.view.width, this.view.height) * 0.07))
              : 46 * u
          const side = target.x + dx + 24 > this.view.width ? -1 : 1
          badge.style.left = `${target.x + side * dx}px`
          badge.style.top = `${target.y - 78 * u}px`
          badge.textContent = '×2'
          this.boosts.append(badge)
        }
        const release = this.keyboard ? `${(aim?.site ?? 0) + 1} 号塔 · 回车点灯` : '松手点灯'
        this.title.textContent = waiting ? `${release} · 记得开波` : release
        this.effect.textContent = `${count} 座塔 · 双倍射速 ${seconds} 秒${relay ? ` · 余光 +${relay}` : ''}`
      } else if (state === 'blocked') {
        this.title.textContent = links.length ? '这些塔已点亮' : '风车苔无需点灯'
        this.effect.textContent = '换一座攻击塔'
      } else if (state === 'cancel') {
        this.title.textContent = '松手取消'
        this.effect.textContent = '保留这枚萤火'
      } else if (state === 'held') {
        this.title.textContent = '拖到发光的塔上'
        this.effect.textContent = '松手后射速翻倍'
      } else {
        this.title.textContent = '拖到攻击塔上'
        this.effect.textContent = '拖回红圈取消'
      }
    }
    // 说明留在控制栏，只有萤火和准星跟手。
    const x = Math.max(0, Math.min(this.view.width, point.x))
    const y = Math.max(0, Math.min(this.view.height, point.y))
    this.tip.style.setProperty('--aim-x', `${x}px`)
    this.tip.style.setProperty('--aim-y', `${y}px`)
  }

  close() {
    if (!this.preview) return
    const id = this.pointerId
    this.preview = undefined
    this.from = undefined
    this.lastPoint = undefined
    this.lastKey = ''
    this.tip.hidden = true
    this.boosts.replaceChildren()
    this.cancel.hidden = true
    delete this.tip.dataset.site
    if (id !== undefined && this.button.hasPointerCapture(id)) this.button.releasePointerCapture(id)
  }
}
