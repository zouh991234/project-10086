import { ENEMIES } from '../core/content'
import type { Enemy, Point } from '../core/types'

interface Actor {
  enemy: Enemy
  pos: Point
  priority: number
}
interface Bar extends Point {
  width: number
  enemy: Enemy
}

/** 来自战场的屏幕坐标。点名、首领、最接近终点依次选位，不更改小兽的命中位置。 */
export function arrangeBars(actors: Actor[], sites: Point[], scale: number, top: number, bottom: number) {
  const bars: Bar[] = []
  actors.sort((a, b) => b.priority - a.priority || a.enemy.remaining - b.enemy.remaining)
  for (const { enemy, pos, priority } of actors) {
    if (!priority && enemy.hp === enemy.maxHp && !enemy.shield) continue
    const size = scale * ENEMIES[enemy.kind].size
    const width = size * (priority ? 0.83 : 0.65)
    const height = Math.max(4.5, width * 0.137)
    const x = pos.x
    const above = Math.max(top, pos.y - size * 0.93 - 13 * scale)
    const below = pos.y + 18 * scale
    // 同一团只在最前方留普通血条。点名后立即换成对应目标的精确血量。
    const crowded = bars.some(
      (bar) =>
        Math.abs(bar.x - x) < (width + bar.width) / 2 + Math.max(5, scale * 15) &&
        Math.abs(bar.y - above) < Math.max(13, scale * 69),
    )
    if (!priority && crowded) continue
    const obscured = (y: number) =>
      y + height > bottom ||
      sites.some(
        (site) =>
          Math.abs(site.x - x) < 47 * scale + width / 2 &&
          y < site.y + 53 * scale &&
          y + height > site.y - 83 * scale,
      ) ||
      bars.some(
        (bar) =>
          Math.abs(bar.x - x) < (width + bar.width) / 2 + 3 &&
          Math.abs(bar.y - y) < Math.max(8, 22 * scale),
      )
    let y = above
    if (obscured(y)) {
      if (!obscured(below)) y = below
      else if (!priority || crowded) continue
    }
    bars.push({ x, y, width, enemy })
  }
  return bars
}
