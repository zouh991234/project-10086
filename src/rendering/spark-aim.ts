import { lightTargets } from '../core/abilities'
import { type Combat, LIGHT, type Point } from '../core/types'
import { pickSite } from './hit'
import { type Pen, star, TAU } from './paint'
import type { Viewport } from './viewport'

export interface SparkAim {
  state: 'aim' | 'empty' | 'blocked'
  point: Point
  site: number | null
  targets: ReturnType<typeof lightTargets>
}

/** 坐标为战场内的显示像素。空地与风车苔都不能借道点亮邻塔。 */
export function aimSpark(game: Combat, v: Viewport, point: Point): SparkAim {
  const { site } = pickSite(game, v, point)
  const tower = game.towers.find((item) => item.site === site)
  if (!tower) return { state: 'empty', point, site: null, targets: [] }
  const targets = lightTargets(game.towers, site, game.tick)
  const usable =
    game.sparks > 0 &&
    !game.paused &&
    game.phase !== 'lost' &&
    game.phase !== 'won' &&
    targets.some((link) => link.tower.litUntil < link.until)
  return { state: usable ? 'aim' : 'blocked', point, site, targets }
}

/** 半径用战斗坐标绘制，适配竖屏旋转和非等比投影。直连与余光用两种线型。 */
export function drawSparkAim(c: Pen, v: Viewport, aim: SparkAim, time: number) {
  const { state, targets, point } = aim
  const active = state === 'aim'
  const source = targets[0]?.tower
  const center = source ?? v.unproject(point)
  const u = v.scale
  c.save()
  v.place(c)
  const radius = LIGHT.reach
  c.beginPath()
  c.arc(center.x, center.y, radius, 0, TAU)
  const light = c.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius)
  light.addColorStop(0, active ? '#fff4791f' : '#fff8b106')
  light.addColorStop(0.85, active ? '#ffea573b' : '#fff8b11c')
  light.addColorStop(1, active ? '#ffdc5794' : '#fff8b136')
  c.fillStyle = light
  c.fill()
  if (!active) c.setLineDash([18, 13])
  c.lineWidth = Math.max(6, 4.5 / u)
  c.strokeStyle = active ? '#9a4b16d9' : '#71432091'
  c.stroke()
  c.strokeStyle = active ? '#fff999' : '#fffbd5'
  c.lineWidth = Math.max(3.5, 2.5 / u)
  c.stroke()
  c.restore()
  if (!active || !source) return

  c.save()
  c.lineCap = 'round'
  for (const { tower, from } of targets) {
    if (tower === source) continue
    const a = v.project(from ?? source)
    const b = v.project(tower)
    c.setLineDash(from ? [14 * u, 12 * u] : [])
    c.beginPath()
    c.moveTo(a.x, a.y)
    c.lineTo(b.x, b.y)
    c.strokeStyle = from ? '#662467' : '#9c4616'
    c.lineWidth = Math.max(5, 11 * u)
    c.stroke()
    c.strokeStyle = from ? '#ffbce8' : '#fff785'
    c.lineWidth = Math.max(2.5, 6 * u)
    c.stroke()
    const t = time ? (time / 880) % 1 : 0.5
    star(c, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, Math.max(6, 15 * u), '#fff')
  }
  c.setLineDash([])
  for (const { tower, from } of targets) {
    const p = v.project(tower)
    const focus = tower === source
    const r = Math.max(16, (focus ? 80 : 69) * u)
    c.beginPath()
    c.ellipse(p.x, p.y + 8 * u, r, r * 0.69, 0, 0, TAU)
    c.fillStyle = from ? '#fe9be5bc' : '#ffe858bf'
    c.fill()
    c.lineWidth = Math.max(6, 12 * u)
    c.strokeStyle = from ? '#942c83' : '#b06310'
    c.stroke()
    c.lineWidth = Math.max(3, 7 * u)
    c.strokeStyle = from ? '#ffd1fe' : '#fffeb1'
    c.stroke()
    const a = time * 0.003
    for (const phase of [a, a + Math.PI]) {
      star(c, p.x + r * Math.cos(phase), p.y + 8 * u + r * 0.69 * Math.sin(phase), r * 0.2, '#fff')
    }
  }
  c.restore()
}
