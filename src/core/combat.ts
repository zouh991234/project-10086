import { TOWERS } from './content'
import { distance } from './path'
import { type Crystal, type Enemy, HZ, type Shot, type Target, type Tower } from './types'

export type Unit = Enemy | Crystal

export function targetOf(unit: Unit): Target {
  return 'id' in unit ? { type: 'enemy', id: unit.id } : { type: 'crystal', site: unit.site }
}

export function inRange(tower: Tower, target: Unit): boolean {
  return distance(tower, target) <= TOWERS[tower.kind].ranks[tower.grade - 1].range
}

/** 有指定目标也只让打得到的塔转火。敌人始终按出场顺序排列，等距时保留先到者。 */
export function selectTarget(tower: Tower, enemies: Enemy[], focus?: Unit): Unit | undefined {
  if (focus && inRange(tower, focus)) return focus
  let first: Enemy | undefined
  for (const enemy of enemies) {
    if ((!first || enemy.remaining < first.remaining) && inRange(tower, enemy)) first = enemy
  }
  return first
}

/** 返回本步能否命中。余弹只认发射时的目标，移动中不重新选敌。 */
export function advanceShot(shot: Shot, unit: Unit): boolean {
  const travel = TOWERS[shot.kind].speed / HZ
  const remaining = distance(shot, unit)
  if (remaining <= travel) return true
  shot.x += ((unit.x - shot.x) * travel) / remaining
  shot.y += ((unit.y - shot.y) * travel) / remaining
  return false
}
