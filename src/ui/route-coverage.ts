import { TOWERS } from '../core/content'
import { coverage, distance } from '../core/path'
import type { Combat, Enemy, Point, TowerKind } from '../core/types'

// 已走过的路不能再拦截。与战场一致，从小兽的实际位置沿原折线走到终点。
export function roadAhead(path: Point[], enemy: Enemy): Point[] {
  let travelled = enemy.distance
  for (let i = 1; i < path.length; i++) {
    travelled -= distance(path[i - 1], path[i])
    if (travelled < 0) return [enemy, ...path.slice(i)]
  }
  return [enemy]
}

// 只在当前空台中比较一级塔能覆盖的路程，返回木台下标。同长时沿用关卡顺序。
export function buildingSite(
  game: Pick<Combat, 'level' | 'towers' | 'crystals'>,
  road: Point[],
  kind: TowerKind,
): number | undefined {
  const { level, towers, crystals } = game
  const { range } = TOWERS[kind].ranks[0]
  let best: number | undefined
  let longest = 0
  for (const [site, point] of level.sites.entries()) {
    if (crystals.some((c) => c.site === site) || towers.some((t) => t.site === site)) continue
    const span = coverage(road, point, range)
    if (span > longest) {
      longest = span
      best = site
    }
  }
  return best
}
