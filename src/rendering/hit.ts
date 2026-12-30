import { inRange } from '../core/combat'
import { ENEMIES } from '../core/content'
import { type Combat, isBoss, type Point } from '../core/types'
import { enemyAnchor } from './actors'
import type { Board, Preview } from './board'
import type { Viewport } from './viewport'

/** 拖动和点选共用可见塔身的落点。最近木台不合适时也不能穿透到旁边的塔。 */
export function pickSite(game: Combat, view: Viewport, p: Point) {
  let proximity = Infinity
  let site = -1
  const u = view.scale
  for (const [i, b] of game.level.sites.entries()) {
    const built = game.towers.find((t) => t.site === i)
    const crystal = game.crystals.some((k) => k.site === i)
    const spot = view.project(b)
    const d = Math.hypot(p.x - spot.x, p.y - spot.y + (built ? 29 : crystal ? 20 : 0) * u)
    if (d < Math.max(23, u * (built ? 76 : 65)) && d < proximity) {
      site = i
      proximity = d
    }
  }
  return { site, proximity }
}

export function pickTarget(
  game: Combat,
  board: Board,
  view: Viewport,
  p: Point,
  selection: Preview,
  fraction: number,
) {
  const { site, proximity } = pickSite(game, view, p)
  const built = game.towers.find((tower) => tower.site === site)
  const occupied =
    (selection.kind && (built || game.crystals.some((crystal) => crystal.site === site))) ||
    (selection.lighting && (!built || built.kind === 'fan'))
  const u = view.scale
  let enemy = -1
  let closest = proximity
  if (!selection.kind && !selection.lighting) {
    let front = -1
    for (const e of game.enemies) {
      const spot = board.position(view, e, fraction)
      const center = enemyAnchor(e, game.tick, spot, u)
      const d = Math.hypot(center.x - p.x, center.y - p.y)
      const selected = game.focus?.type === 'enemy' && game.focus.id === e.id
      const size = ENEMIES[e.kind].size * u
      const priority = selected ? 2 : isBoss(e.kind) ? 1 : 0
      // 暮冠兽的脸伸到重心之外。随贴图一起翻转，只提高重叠部分的优先级，露出的邻怪仍可选。
      const muzzle =
        e.kind === 'crown' &&
        Math.hypot(center.x + (spot.direction < 0 ? -1 : 1) * size * 0.22 - p.x, center.y - p.y) <=
          size * 0.18
      const rank = d <= size * 0.22 || muzzle ? priority : 0
      if (d >= Math.max(23, size * 0.55)) continue
      if (enemy < 0 && d >= closest) continue
      if (rank > front || (rank === front && d < closest)) {
        enemy = e.id
        closest = d
        front = rank
      }
    }
  }
  return { site: occupied ? -1 : site, enemy, blocked: occupied ? site : -1 }
}

/** 按钮和快捷键只在当前确实能打到的目标中循环，先给出容易被大群挡住的治疗者。 */
export function nextTarget(game: Combat) {
  const current = game.focus?.type === 'enemy' ? game.focus.id : -1
  const candidates = game.enemies
    .filter((e) => e.hp > 0 && game.towers.some((t) => inRange(t, e)))
    .sort(
      (a, b) =>
        Number(b.kind === 'medic') - Number(a.kind === 'medic') || a.remaining - b.remaining || a.id - b.id,
    )
  if (!candidates.length) return
  const index = candidates.findIndex((e) => e.id === current)
  return candidates[(index + 1) % candidates.length]
}
