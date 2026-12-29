import { TOWERS } from '../core/content'
import { distance } from '../core/path'
import { type Level, type Point, WORLD } from '../core/types'
import { drawStump } from '../rendering/actors'
import { drawSprite, type Pictures, towerArt } from '../rendering/atlas'
import { paintTerrain } from '../rendering/board'
import { flag, oval, type Pen, shadow, TAU } from '../rendering/paint'
import { Viewport } from '../rendering/viewport'
import { byId } from './controls'
import { type Cursor, type Tool, selected } from './draft'

export type Hit = Pick<Cursor, 'path' | 'node' | 'site'>

const inks = ['#11614c', '#4b50b1', '#ad3756', '#8b481e']
const cream = '#fff9db'
const layer = (name: string) => byId<HTMLInputElement>(name)

// 直接改坐标时允许短暂留空，待输入完整再绘制这一处。
function onMap(p: Point) {
  return p.x >= 0 && p.x <= WORLD.width && p.y >= 0 && p.y <= WORLD.height
}

function ring(c: Pen, point: Point, radius: number, color: string, width: number) {
  c.beginPath()
  c.arc(point.x, point.y, radius, 0, TAU)
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}

function line(c: Pen, points: Point[], color: string, width: number) {
  c.beginPath()
  let linked = false
  for (const p of points) {
    if (!onMap(p)) {
      linked = false
      continue
    }
    if (linked) c.lineTo(p.x, p.y)
    else c.moveTo(p.x, p.y)
    linked = true
  }
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}

function route(c: Pen, paths: Point[][], path: number, active: boolean, unit: number) {
  const points = paths[path]
  const ink = inks[path % inks.length]
  const stroke = (active ? 3 : 2) * unit
  line(c, points, cream, stroke + 3 * unit)
  line(c, points, ink, stroke)
  for (const [index, p] of points.entries()) {
    if (!onMap(p)) continue
    const start = index === 0
    const end = index === points.length - 1
    if (!active && !(start || end)) continue
    const radius = unit * (start || end ? 7 : 3.7)
    oval(c, p.x, p.y, radius, radius, start || end ? ink : cream)
    ring(c, p, radius, start || end ? cream : ink, unit * 2)
    if (start || end) {
      const shared = start && paths.some((other) => other !== points && distance(other[0], p) === 0)
      const title = !start ? '终点' : shared ? '共用入口' : `入口 ${path + 1}`
      const x = Math.max(32 * unit, Math.min(p.x, WORLD.width - 32 * unit))
      const y = p.y + (p.y > WORLD.height - 48 * unit ? -29 : 28) * unit
      flag(c, title, { x, y }, 14 * unit, cream, ink)
    }
  }
}

export class MapView {
  readonly canvas = byId<HTMLCanvasElement>('map')
  readonly viewport = new Viewport(WORLD.width, WORLD.height)
  readonly pen: Pen

  constructor(readonly art: Pictures) {
    const pen = this.canvas.getContext('2d')
    if (!pen) throw new Error('无法创建 2D 画布')
    this.pen = pen
    this.canvas.width = WORLD.width
    this.canvas.height = WORLD.height
  }

  private get unit() {
    return Math.max(1, Math.min(3.5, WORLD.width / this.canvas.getBoundingClientRect().width))
  }

  point(event: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    const rect = this.canvas.getBoundingClientRect()
    const v = new Viewport(rect.width, rect.height)
    return v.unproject({ x: event.clientX - rect.left, y: event.clientY - rect.top })
  }

  reveal(level: Level, cursor: Cursor) {
    const site = cursor.site
    layer(site === null ? 'paths' : level.sites[site].crystal ? 'crystals' : 'sites').checked = true
  }

  hit(level: Level, cursor: Cursor, point: Point): Hit | undefined {
    let best: Hit | undefined
    let nearest = Infinity
    const unit = this.unit
    if (layer('paths').checked) {
      level.paths.forEach((path, i) => {
        path.forEach((p, node) => {
          const d = distance(point, p)
          if (d <= 13 * unit && (d < nearest || (d === nearest && i === cursor.path))) {
            nearest = d
            best = { path: i, node, site: null }
          }
        })
      })
    }
    const crystal = layer('crystals').checked
    const open = layer('sites').checked
    level.sites.forEach((spot, site) => {
      if (spot.crystal ? !crystal : !open) return
      const d = Math.hypot(point.x - spot.x, point.y - spot.y + (spot.crystal ? 20 : 0))
      if (d < nearest && d < Math.max(60, 18 * unit)) {
        nearest = d
        best = { path: cursor.path, node: cursor.node, site }
      }
    })
    return best
  }

  draw(level: Level, cursor: Cursor, tool: Tool, preview?: Point) {
    const c = this.pen
    const unit = this.unit
    const { site, path, node } = cursor
    const active = selected(level, cursor)
    const main = level.paths[0]
    const end = main[main.length - 1]
    const night = level.theme === '月露菌林'
    const crystal = night ? 'moonCrystal' : 'crystal'
    const routeVisible = layer('paths').checked
    const crystals = layer('crystals').checked
    const sites = layer('sites').checked
    const highlight = cursor.tab === 'map' && onMap(active) && (site === null ? routeVisible : level.sites[site].crystal ? crystals : sites)
    paintTerrain(c, this.viewport, this.art, level)
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'
    const tower = highlight && site !== null && !level.sites[site].crystal ? level.available[cursor.tower] : null
    if (tower) {
      const { range } = TOWERS[tower].ranks[cursor.grade - 1]
      oval(c, active.x, active.y, range, range, '#1662423d')
      ring(c, active, range, cream, 4 * unit)
      ring(c, active, range, '#176744', 2 * unit)
    }
    if (onMap(end)) drawSprite(c, this.art, 'hero', end.x, end.y + 20, 145, 0.97)
    if (routeVisible) {
      const order = level.paths.map((_, i) => i).filter((i) => i !== path)
      order.push(path)
      if (cursor.tab === 'waves') {
        const used = new Set(level.waves[cursor.wave].groups.map((group) => group.path))
        c.globalAlpha = 0.4
        for (const i of order) if (!used.has(i)) route(c, level.paths, i, false, unit)
        c.globalAlpha = 1
        for (const i of used) route(c, level.paths, i, false, unit)
      } else {
        for (const i of order) route(c, level.paths, i, i === path && cursor.tab === 'map', unit)
      }
    }
    level.sites.forEach((spot, i) => {
      if (!onMap(spot)) return
      if (spot.crystal && crystals) {
        shadow(c, spot.x, spot.y + 29, 119)
        drawSprite(c, this.art, crystal, spot.x, spot.y + 32, 119, 0.98)
      }
      if (!spot.crystal && sites) {
        if (tower && site === i) {
          shadow(c, spot.x, spot.y + 27, 130)
          drawSprite(c, this.art, towerArt(tower, cursor.grade), spot.x, spot.y + 38, 121 + cursor.grade * 8, 0.99)
        } else drawStump(c, this.art, spot, 1, false, 0, night)
      }
    })
    if (highlight) {
      const r = site === null ? unit * 13 : Math.max(73, unit * 18)
      ring(c, active, r, '#412718', 5 * unit)
      ring(c, active, r, '#ffdf53', 3 * unit)
    }
    if (preview && tool !== 'select') {
      c.globalAlpha = 0.85
      if (tool === 'site') drawStump(c, this.art, preview, 1, true, 0, night)
      else if (tool === 'crystal') drawSprite(c, this.art, crystal, preview.x, preview.y + 32, 119, 0.98)
      else {
        const points = level.paths[path]
        const i = Math.min(node + 1, points.length - 1)
        c.setLineDash([5 * unit, 5 * unit])
        line(c, tool === 'entry' ? [preview, end] : [points[i - 1], preview, points[i]], '#492911', unit * 3)
        c.setLineDash([])
        ring(c, preview, unit * 9, cream, 3 * unit)
      }
    }
    c.restore()
  }
}
