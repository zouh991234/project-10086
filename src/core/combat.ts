import { TOWERS } from './content'
import { canHit, strikePower, type TowerProfile } from './matchups'
import { distance, within } from './path'
import {
  type Combat,
  type Crystal,
  type Enemy,
  HZ,
  type Point,
  type Shot,
  type Target,
  type Tower,
} from './types'

export type Unit = Enemy | Crystal

/** 仅实际命中才记录抗性提示。扣甲后已只剩一点或取整未减伤时不提示。 */
export function resolveStrike(
  enemy: Enemy,
  power: number,
  type: TowerProfile['damage'],
  tick: number,
  affinities: boolean,
  ignoreArmor = false,
) {
  const damage = strikePower(power, type, enemy.kind, affinities, ignoreArmor)
  if (
    affinities &&
    type !== 'support' &&
    damage < power &&
    damage < strikePower(power, type, enemy.kind, false, ignoreArmor)
  ) {
    enemy.resistedAt = tick
    enemy.resistedType = type
  }
  return damage
}

export function targetOf(unit: Unit): Target {
  return 'id' in unit ? { type: 'enemy', id: unit.id } : { type: 'crystal', site: unit.site }
}

export function inRange(tower: Tower, target: Unit, affinities = false): boolean {
  return (
    tower.kind !== 'fan' &&
    (!('id' in target) || canHit(tower.kind, target.kind, affinities)) &&
    within(tower, target, TOWERS[tower.kind].ranks[tower.grade - 1].range)
  )
}

/** 目标是否处于任一攻击塔的火力范围。风车、在途炮弹和英雄都不算塔。 */
export function coveredByTower(game: Pick<Combat, 'towers' | 'level'>, target: Unit) {
  return game.towers.some((tower) => inRange(tower, target, game.level.affinities === true))
}

/** 蜜蜡炉优先灼烧未着火的高血量敌人，其他塔优先拦前排。 */
export function selectTarget(
  tower: Tower,
  enemies: Enemy[],
  focus?: Unit,
  affinities = false,
): Unit | undefined {
  if (tower.kind === 'fan') return
  const { range } = TOWERS[tower.kind].ranks[tower.grade - 1]
  if (focus && inRange(tower, focus, affinities)) return focus
  let first: Enemy | undefined
  for (const enemy of enemies) {
    if (enemy.hp <= 0 || !within(tower, enemy, range) || !canHit(tower.kind, enemy.kind, affinities))
      continue
    // 敌人始终按出场顺序排列，等距时保留先到者。
    if (!first) first = enemy
    else if (tower.kind === 'wax' && Boolean(enemy.burn) !== Boolean(first.burn)) {
      if (!enemy.burn) first = enemy
    } else if (tower.kind === 'wax' && enemy.hp !== first.hp) {
      if (enemy.hp > first.hp) first = enemy
    } else if (enemy.remaining < first.remaining) first = enemy
  }
  return first
}

/** 从命中处依次跳到最近的活敌人，每名敌人至多受击一次。 */
export function chainTargets(target: Enemy, enemies: Enemy[], count: number, range: number) {
  const hits = [target]
  while (hits.length < count) {
    const last = hits[hits.length - 1]
    let nearest: Enemy | undefined
    let shortest = Infinity
    for (const enemy of enemies) {
      if (enemy.hp <= 0 || hits.includes(enemy)) continue
      const gap = distance(last, enemy)
      if (gap <= range && gap < shortest) {
        nearest = enemy
        shortest = gap
      }
    }
    if (!nearest) break
    hits.push(nearest)
  }
  return hits
}

/** 在发射点到目标的射线上穿透，保证命中锁定目标，其他名额按沿途顺序分配。 */
export function pierceTargets(from: Point, target: Enemy, enemies: Enemy[], count: number, range: number) {
  const length = distance(from, target)
  if (!length) return [target]
  const dx = (target.x - from.x) / length
  const dy = (target.y - from.y) / length
  const line = [{ enemy: target, along: length }]
  for (const enemy of enemies) {
    if (enemy === target || enemy.hp <= 0) continue
    const x = enemy.x - from.x
    const y = enemy.y - from.y
    const along = x * dx + y * dy
    if (along >= 0 && along <= length + range && Math.abs(x * dy - y * dx) <= 28) {
      line.push({ enemy, along })
    }
  }
  line.sort((a, b) => a.along - b.along || a.enemy.id - b.enemy.id)
  const hits = line.slice(0, count).map((hit) => hit.enemy)
  if (!hits.includes(target)) hits[count - 1] = target
  return hits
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
