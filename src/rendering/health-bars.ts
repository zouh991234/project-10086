import { ENEMIES } from '../core/content'
import type { Enemy, Point } from '../core/types'
import { enemyAnchor } from './actors'
import { sightRadius } from './attack-art'

interface Actor {
  enemy: Enemy
  pos: Point
  priority: number
}
interface Bar extends Point {
  width: number
  height: number
  enemy: Enemy
}

/** 来自战场的屏幕坐标。点名、首领、最接近终点依次选位，不更改小兽的命中位置。 */
export function arrangeBars(
  actors: Actor[],
  sites: Point[],
  scale: number,
  top: number,
  bottom: number,
  tick: number,
  affinities = false,
) {
  const bars: Bar[] = []
  // 用同一帧的身体重心，跟随跳跃和击退。普通血条可以移到脚下或略去。
  const foreground = actors
    .filter((a) => a.priority)
    .map(({ pos, enemy }) => ({
      ...enemyAnchor(enemy, tick, pos, scale),
      size: ENEMIES[enemy.kind].size * scale,
    }))
  actors.sort((a, b) => b.priority - a.priority || a.enemy.remaining - b.enemy.remaining)
  for (const { enemy, pos, priority } of actors) {
    if (!priority && enemy.hp === enemy.maxHp && !enemy.shield) continue
    const size = scale * ENEMIES[enemy.kind].size
    const width = size * (priority ? 0.83 : 0.65)
    const height = Math.max(4.5, width * 0.137)
    const x = pos.x
    let above = pos.y - size * 0.93 - 13 * scale
    let below = pos.y + 18 * scale
    // 蛾王扇翅和小兽遇袭时重心会上移。让开准星的外沿，贴近屏幕上端时优先在下方显示。
    if (affinities && priority === 2) {
      const center = enemyAnchor(enemy, tick, pos, scale).y
      const gap = sightRadius(enemy.kind, size) * 1.2 + 2
      above = Math.min(above, center - gap - height)
      below = Math.max(below, center + gap)
    }
    const clipped = above < top && affinities && priority === 2
    above = Math.max(top, above)
    // 同一团只在最前方留普通血条。点名后立即换成对应目标的精确血量。
    const crowdedAt = (y: number) =>
      bars.some(
        (bar) =>
          Math.abs(bar.x - x) < (width + bar.width) / 2 + Math.max(5, scale * 15) &&
          Math.abs(bar.y - y) < Math.max(13, scale * 69),
      )
    const crowded = crowdedAt(above)
    if (!priority && crowded) continue
    const obscured = (y: number) =>
      y + height > bottom ||
      (!priority &&
        foreground.some(
          (p) =>
            Math.abs(p.x - x) < p.size * 0.42 + width / 2 &&
            y < p.y + p.size * 0.29 &&
            y + height > p.y - p.size * 0.36,
        )) ||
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
    if (clipped || obscured(y)) {
      if ((priority || !crowdedAt(below)) && !obscured(below)) y = below
      else if (!priority || crowded) continue
    }
    bars.push({ x, y, width, height, enemy })
  }
  return bars
}
