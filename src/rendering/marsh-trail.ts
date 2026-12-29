import { ENEMIES } from '../core/content'
import { type Combat, HZ } from '../core/types'
import type { Pen } from './paint'
import type { Viewport } from './viewport'

const outerPaths = [0, 3]

export function drawMarshTrail(c: Pen, v: Viewport, game: Combat, time: number) {
  const { level, wave, phase } = game
  if (level.id !== 'marsh' || level.map !== 'marsh') return
  const preview = wave === 1 && phase === 'break'
  if (!preview && !(wave === 2 && phase === 'active')) return

  for (const path of outerPaths) {
    // 两侧从入口走约 260 像素便转出中路。按各队领头小兽的预计到达时间收起，
    // 即使它在入口就被拦下，后续小兽也不会重新点亮箭头。
    let arrival = Infinity
    for (const group of level.waves[1].groups) {
      if (group.path === path)
        arrival = Math.min(arrival, group.at + (260 * HZ) / ENEMIES[group.kind].speed)
    }
    if (arrival === Infinity || (!preview && game.tick - game.launchedAt >= arrival)) continue

    const points = level.paths[path]
    if (!points[6]) continue
    const start = v.project(points[5])
    const end = v.project(points[6])
    const dx = end.x - start.x
    const dy = end.y - start.y
    const step = Math.hypot(dx, dy) / v.scale
    const shift = 5 * Math.sin(time / 260)
    c.save()
    c.translate(start.x, start.y)
    c.rotate(Math.atan2(dy, dx))
    c.scale(v.scale, v.scale)
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.beginPath()
    for (let i = 0; i < 2; i++) {
      const x = i * step + shift
      c.moveTo(x - 8, -15)
      c.lineTo(x + 8, 0)
      c.lineTo(x - 8, 15)
    }
    c.strokeStyle = '#423061'
    c.lineWidth = 18
    c.stroke()
    c.strokeStyle = '#ffd65a'
    c.lineWidth = 10
    c.stroke()
    c.restore()
  }
}
