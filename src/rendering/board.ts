import { ENEMIES, TOWERS } from '../core/content'
import { Path } from '../core/path'
import { type Combat, type Enemy, HZ, type Level, type Point, type TowerKind, WORLD } from '../core/types'
import { drawCrystal, drawEnemy, drawHero, drawStump, drawTower } from './actors'
import type { Pictures } from './atlas'
import { drawShots } from './effects'
import { gauge, type Pen, star, TAU } from './paint'
import type { Viewport } from './viewport'

export interface Preview {
  site: number | null
  kind: TowerKind | null
  lighting: boolean
}

export function paintTerrain(c: Pen, v: Viewport, art: Pictures, level: Level) {
  c.save()
  v.place(c)
  c.drawImage(art[level.map], 0, 0, WORLD.width, WORLD.height)
  c.restore()
}

function paintRange(c: Pen, v: Viewport, p: Point, range: number, future: boolean) {
  c.save()
  v.place(c)
  c.beginPath()
  c.arc(p.x, p.y, range, 0, TAU)
  c.lineWidth = 4
  if (future) c.setLineDash([11, 12])
  c.strokeStyle = future ? '#fffbd5' : '#166242db'
  if (!future) {
    c.fillStyle = 'rgba(12,140,94,.21)'
    c.fill()
  }
  c.stroke()
  c.restore()
}

export class Board {
  private readonly paths: Path[]
  constructor(
    private readonly level: Level,
    private readonly art: Pictures,
  ) {
    this.paths = level.paths.map((points) => new Path(points))
  }

  // 按路径切线把小兽错开到路的两侧。只影响外观和选取，不改变逻辑射程与行进距离。
  position(v: Viewport, enemy: Enemy, fraction = 1) {
    const path = this.paths[enemy.path]
    const delta = ((1 - fraction) * ENEMIES[enemy.kind].speed * (1 - enemy.slow)) / HZ
    const at = enemy.distance - delta
    const p = v.project(path.at(at))
    const a = v.project(path.at(at - 30))
    const b = v.project(path.at(at + 30))
    const dx = b.x - a.x,
      dy = b.y - a.y
    const lane = enemy.kind === 'crown' ? 0 : ((enemy.id % 3) - 1) * 19
    const shift = (lane * v.scale) / Math.max(1, Math.hypot(dx, dy))
    return { x: p.x - dy * shift, y: p.y + dx * shift, direction: dx }
  }

  private trail(c: Pen, v: Viewport, time: number) {
    for (const path of this.paths) {
      for (let n = 64; n < path.length - 125; n += 147) {
        const at = n + ((time * 0.046) % 147)
        if (at > path.length - 100) continue
        const p = v.project(path.at(at))
        const next = v.project(path.at(at + 10))
        c.save()
        c.translate(p.x, p.y)
        c.rotate(Math.atan2(next.y - p.y, next.x - p.x))
        c.scale(v.scale, v.scale)
        c.beginPath()
        c.moveTo(-9, -15)
        c.lineTo(9, 0)
        c.lineTo(-9, 15)
        c.lineJoin = 'round'
        c.lineCap = 'round'
        c.strokeStyle = '#ac60265e'
        c.lineWidth = 13
        c.stroke()
        c.strokeStyle = '#fff3c0e3'
        c.lineWidth = 8
        c.stroke()
        c.restore()
      }
    }
  }

  draw(c: Pen, v: Viewport, game: Combat, selection: Preview, time: number, hurt = 0, fraction = 1) {
    const { site, kind } = selection
    const u = v.scale
    if (game.phase === 'ready') this.trail(c, v, time)
    if (site !== null) {
      const tower = game.towers.find((item) => item.site === site)
      const current = tower?.kind ?? kind ?? this.level.available[0]
      const grade = tower?.grade ?? 1
      const spec = TOWERS[current]
      const point = this.level.sites[site]
      paintRange(c, v, point, spec.ranks[grade - 1].range, false)
      if (tower && grade < 3) paintRange(c, v, point, spec.ranks[grade].range, true)
      if (tower && game.sparks > 0) {
        const anchor = v.project(point)
        const links = game.links(site)
        c.save()
        c.lineCap = 'round'
        for (const id of links.slice(1)) {
          const p = v.project(this.level.sites[id])
          c.beginPath()
          c.moveTo(anchor.x, anchor.y)
          c.lineTo(p.x, p.y)
          c.strokeStyle = '#ad5f16ca'
          c.lineWidth = 10 * u
          c.stroke()
          c.strokeStyle = '#fff582'
          c.lineWidth = 6 * u
          c.stroke()
          const t = (time / 1150) % 1
          star(c, anchor.x + t * (p.x - anchor.x), anchor.y + t * (p.y - anchor.y), 18 * u, '#fffef0')
        }
        c.restore()
      }
    }
    for (const [index, spot] of this.level.sites.entries()) {
      if (
        game.towers.some((item) => item.site === index) ||
        game.crystals.some((item) => item.site === index)
      )
        continue
      const chosen = site === index || (kind !== null && site === null)
      const hint = game.phase === 'ready' && !game.towers.length && index === 2 && site === null
      drawStump(
        c,
        this.art,
        v.project(spot),
        u,
        chosen || hint,
        chosen || hint ? 1.2 + Math.sin(time * 0.006) : 0,
      )
    }
    for (const crystal of game.crystals)
      drawCrystal(c, this.art, v.project(crystal), u, crystal, game, time)
    for (const tower of game.towers) drawTower(c, this.art, v, tower, game.tick, time)
    drawHero(c, this.art, v, game, time, hurt)
    const actors = game.enemies.map((enemy) => ({
      enemy,
      pos: this.position(v, enemy, fraction),
      priority:
        game.focus?.type === 'enemy' && enemy.id === game.focus.id ? 2 : enemy.kind === 'crown' ? 1 : 0,
    }))
    actors.sort(
      (a, b) => a.priority - b.priority || a.pos.y - b.pos.y || b.enemy.remaining - a.enemy.remaining,
    )
    for (const { enemy, pos } of actors) drawEnemy(c, this.art, v, enemy, game, time, pos.direction, pos)
    drawShots(c, game, v)
    // 密集编队只显示彼此不遮挡的血条。点名目标、首领和接近终点者优先。
    const gauges: { x: number; y: number; width: number }[] = []
    actors.sort((a, b) => b.priority - a.priority || a.enemy.remaining - b.enemy.remaining)
    for (const { enemy, pos, priority } of actors) {
      if (!priority && enemy.hp === enemy.maxHp) continue
      const size = u * ENEMIES[enemy.kind].size
      const width = size * (priority ? 0.83 : 0.65)
      const x = pos.x,
        y = pos.y - size * 0.93 - 13 * u
      if (
        gauges.some(
          (bar) =>
            Math.abs(bar.y - y) < Math.max(7, 16 * u) && Math.abs(bar.x - x) < (width + bar.width) / 2 + 3,
        )
      )
        continue
      gauge(c, x, y, width, enemy.hp / enemy.maxHp, enemy.slow > 0 ? '#65deff' : '#90ef51')
      gauges.push({ x, y, width })
    }
  }
}
