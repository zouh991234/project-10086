import { TOWERS } from '../../src/core/content'
import { type Point, WORLD } from '../../src/core/types'
import { drawHero, drawTower } from '../../src/rendering/actors'
import { drawSprite, frames, type Pictures, type SpriteId } from '../../src/rendering/atlas'
import { Board } from '../../src/rendering/board'
import { Effects } from '../../src/rendering/effects'
import { pickSite } from '../../src/rendering/hit'
import { Viewport } from '../../src/rendering/viewport'
import { drawBridges, drawTide } from './bridges'
import { bridges, routes, sites, type Trial } from './model'

const sources = import.meta.glob<string>(
  [
    './art/*.webp',
    '../../public/art/{actors,ranks,stride,tokens,wings,guardians,guardians-cast,guardians-hurt}.webp',
  ],
  { eager: true, query: '?url', import: 'default' },
)
const art: Pictures = {}

export async function loadHarbor() {
  await Promise.all(
    Object.entries(sources).map(async ([path, url]) => {
      const picture = new Image()
      picture.src = url
      await picture.decode()
      art[path.slice(path.lastIndexOf('/') + 1, -5)] = picture
    }),
  )
  // 正式战场用守灯人缩略图就绪状态作开关。试航只装一份原图，沿用同一入口。
  art['thumbs/guardians'] = art.guardians
}

export const icon = (id: SpriteId) => `<canvas data-sprite="${id}" aria-hidden="true"></canvas>`

export function illustrate(root: ParentNode) {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>('canvas[data-sprite]')) {
    const id = canvas.dataset.sprite as SpriteId
    if (canvas.dataset.drawn === id) continue
    const [, , , w, h] = frames[id]
    canvas.width = canvas.height = 144
    drawSprite(context(canvas), art, id, 72, 72, Math.min(144, (144 * w) / h))
    canvas.dataset.drawn = id
  }
}

function context(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('无法绘制港湾')
  return pen
}

function layer(id: string) {
  const canvas = document.querySelector<HTMLCanvasElement>(id)
  if (!canvas) throw new Error('缺少港湾画布')
  const pen = context(canvas)
  return {
    canvas,
    pen,
    resize(w: number, h: number, dpr: number) {
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
      pen.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    },
  }
}

// 触控与绘制共享地图变换。取最近的桥面，不把共用的入口和汇口作为选桥开关。
function distance(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y)))
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y)
}

export class Harbor {
  readonly water = layer('#water')
  readonly field = layer('#field')
  readonly reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private board: Board
  private v!: Viewport
  private width = 1
  private height = 1
  private trial: Trial
  private range?: number
  private painted?: Trial['choice']['bridge']
  private dpr = 0
  effects = new Effects()

  constructor(t: Trial) {
    this.trial = t
    this.board = new Board(t.battle.level, art, t.choice.hero)
    this.resize()
  }

  reset(t: Trial) {
    this.trial = t
    this.effects = new Effects()
    this.range = undefined
    this.board = new Board(t.battle.level, art, t.choice.hero)
  }

  resize() {
    const box = this.field.canvas.getBoundingClientRect()
    const width = Math.max(1, box.width)
    const height = Math.max(1, box.height)
    const dpr = Math.max(1, Math.min(devicePixelRatio, 2, Math.sqrt(4000000 / (width * height))))
    // 以整块游戏画面决定方向。开闸时收起一排按钮，不应让短手机的桥转向。
    const wholeHeight = Math.max(height, this.field.canvas.parentElement?.clientHeight ?? height)
    if (
      width === this.width &&
      height === this.height &&
      dpr === this.dpr &&
      wholeHeight === this.v.height
    ) {
      if (this.painted !== this.trial.choice.bridge) this.background()
      return
    }
    this.dpr = dpr
    this.width = width
    this.height = height
    const controls = wholeHeight - height
    this.v = new Viewport(width, wholeHeight, { top: 0, bottom: controls, landscapeBottom: controls })
    this.field.canvas.dataset.orientation = this.v.vertical ? 'portrait' : 'landscape'
    this.field.canvas.style.cursor = 'pointer'
    this.water.resize(this.width, this.height, dpr)
    this.field.resize(this.width, this.height, dpr)
    this.background()
  }

  private background() {
    const c = this.water.pen
    const v = this.v
    // 竖屏底图为同一港口的单独俯视插画。旋转栈桥，不旋转屋顶和邮筒。
    c.drawImage(v.vertical ? art.tall : art.port, 0, 0, this.width, this.height)
    c.save()
    v.place(c)
    this.painted = this.trial.choice.bridge
    drawBridges(c, routes, sites, bridges[this.painted].paths)
    c.restore()
  }

  inspect(x: number, y: number) {
    const v = this.v
    const p = v.unproject({ x, y })
    // 竖屏时地图会转向，塔仍然朝上。沿用首章按屏幕坐标选择塔身的判定。
    const { site, proximity } = pickSite(this.trial.battle, v, { x, y })
    const between = p.x > routes[0][1].x + 64 && p.x < routes[0][routes[0].length - 2].x - 60
    let closest = Math.max(64, 19 / v.scale),
      route = -1
    for (const [index, path] of routes.entries()) {
      for (let i = 2; i < path.length - 1; i++) {
        const d = distance(p, path[i - 1], path[i])
        if (d >= closest) continue
        closest = d
        route = index
      }
    }
    // 小画布会把点塔热区扩到 23 像素。塔身以外的额外热区要给可见桥面让路。
    const onBridge = between && route !== -1 && closest <= 52
    if (site >= 0 && (!onBridge || proximity <= 76 * v.scale || this.trial.battle.phase !== 'ready')) {
      this.range = this.range === site ? undefined : site
      return this.trial.battle.towers.find((tower) => tower.site === this.range)
    }
    this.range = undefined
    if (between && route !== -1) return route === 0 ? 'short' : 'long'
  }

  draw(time: number, fraction: number) {
    const { battle, choice } = this.trial
    const v = this.v
    const c = this.field.pen
    const quiet = this.reduced.matches
    const motion = quiet ? 0 : time
    c.clearRect(0, 0, this.width, this.height)
    c.save()
    v.place(c)
    drawTide(c, routes, bridges[choice.bridge].paths, motion, quiet)
    const ready = battle.phase === 'ready'
    const selected = battle.towers.find((tower) => tower.site === this.range)
    if (selected) {
      c.beginPath()
      c.arc(selected.x, selected.y, TOWERS[selected.kind].ranks[selected.grade - 1].range, 0, Math.PI * 2)
      c.fillStyle = '#ffe66240'
      c.fill()
      c.strokeStyle = '#fff6a2'
      c.lineWidth = 5
      c.stroke()
    }
    c.restore()
    if (ready) {
      // 布阵只画已开闸的方向，避免默认地图脚印把已没入水中的桥也标成通路。
      for (const tower of battle.towers) drawTower(c, art, v, tower, battle.tick, motion)
      drawHero(c, art, v, battle, motion, 0, choice.hero)
      const mouth = v.project(routes[0][0])
      const head = choice.scenario === 'escort' ? 'crown' : 'turtle'
      drawSprite(
        c,
        art,
        head,
        mouth.x,
        mouth.y - 15 * v.scale,
        (head === 'crown' ? 145 : 108) * v.scale,
        0.62,
      )
      return
    }
    const layout = this.board.draw(
      c,
      v,
      battle,
      { site: null, kind: null, lighting: false },
      motion,
      quiet ? 0 : this.effects.hurt(time),
      fraction,
    )
    this.effects.draw(c, v, art, time, quiet, v.project({ x: WORLD.width - 70, y: 70 }), layout, battle)
  }
}
