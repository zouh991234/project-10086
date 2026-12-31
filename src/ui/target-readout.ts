import { medalStatus, type purchaseRule } from '../achievements'
import { inRange } from '../core/combat'
import { ENEMIES, TOWERS } from '../core/content'
import { canHit, enemyProfile, resistance, strikePower, towerProfile } from '../core/matchups'
import { coverage } from '../core/path'
import type { Combat, Enemy, Point, Tower, TowerKind } from '../core/types'
import { counterTowers, resistanceText } from './matchup-ui'
import { buildingSite, roadAhead } from './route-coverage'

function covers(tower: Tower, road: Point[]) {
  return coverage(road, tower, TOWERS[tower.kind].ranks[tower.grade - 1].range) > 0
}

type TargetReadout = {
  layer: 'air' | 'ground'
  road: Point[]
  gap: string
  defense: string
  advice: string
  counter?: TowerKind
  site?: number
}

/** 每条飞行来路都要有塔能拦，英雄休战或冷却不改变这个判断。 */
export function nextFlight(game: Combat) {
  if (!game.level.affinities) return
  let flying = false
  for (const { kind, path } of game.level.waves[game.wave]?.groups ?? []) {
    if (enemyProfile(kind).layer !== 'air') continue
    flying = true
    if (!game.towers.some((t) => canHit(t.kind, kind) && covers(t, game.level.paths[path])))
      return 'uncovered'
  }
  return flying ? 'covered' : undefined
}

/** 只看目标到终点的道路，刚出圈的小兽可能在下个回弯再次进入同一座塔的射程。 */
export function targetReadout(
  game: Combat,
  enemy: Enemy,
  tracking: string | undefined,
  guard: ReturnType<typeof purchaseRule>,
  site: number | null,
): TargetReadout {
  const { kind } = enemy
  const layer = enemyProfile(kind).layer
  const path = game.level.paths[enemy.path]
  const road = roadAhead(path, enemy)
  const eligible = game.towers.filter((t) => canHit(t.kind, kind))
  const guards = eligible.filter((t) => inRange(t, enemy, true) || covers(t, road))
  let gap = ''
  if (!guards.length) {
    const passed = eligible.some((t) => covers(t, path))
    if (layer === 'air') gap = !eligible.length ? '没有对空塔' : passed ? '已飞出防区' : '对空塔够不到这路'
    else gap = !eligible.length ? '还没建攻击塔' : passed ? '已越过防区' : '塔够不到这路'
  }
  const armor = ENEMIES[kind].armor
  const defense = resistanceText(kind) || (armor ? `护甲 ${armor}` : '')
  const reading = { layer, road, gap, defense, advice: '' }
  if (!gap && !defense) return reading

  // 攻击塔能打到这条路时，只有换塔种确实能避开减伤才建议补塔。
  const single =
    tracking === 'one-variety' && medalStatus(game, tracking)?.state === 'tracking'
      ? game.towers[0]?.kind
      : undefined
  const choices = counterTowers(game.level, kind)
  const best = choices.map((candidate) => guards.find((t) => t.kind === candidate)).find(Boolean)
  const penalty = (tower: TowerKind) => resistance(towerProfile(tower).damage, kind)
  for (const candidate of choices) {
    if (best && penalty(candidate) >= penalty(best.kind)) break
    if ((single && single !== candidate) || guard?.(candidate, 1)) continue
    const spot = buildingSite(game, road, candidate)
    if (spot === undefined) continue
    const at = site !== null && coverage(road, game.level.sites[site], TOWERS[candidate].ranks[0].range) > 0
    const proposed = at ? site : spot
    return {
      ...reading,
      advice: `${proposed + 1}号补${TOWERS[candidate].name}`,
      counter: at ? candidate : undefined,
      site: proposed,
    }
  }
  if (best) reading.advice = `${best.site + 1}号${TOWERS[best.kind].name}`
  else if (gap)
    reading.advice = choices.every((t) => (single && single !== t) || guard?.(t, 1))
      ? '挑战限建'
      : '无空台能拦'
  return reading
}

/** 展示扣甲、扣抗后的基础单发。护盾、英雄标记和持续灼烧仍由实际命中结算。 */
export function shotPreview(
  tower: TowerKind,
  grade: number | undefined,
  enemy: Enemy,
  road: Point[],
  spot?: Point,
  guard?: ReturnType<typeof purchaseRule>,
) {
  const profile = towerProfile(tower)
  if (profile.damage === 'support') return '只加速邻塔'
  if (!canHit(tower, enemy.kind)) return '此塔不对空'
  const ranks = TOWERS[tower].ranks
  const current = ranks[(grade ?? 1) - 1]
  const restricted = grade !== undefined && grade < 3 && guard?.(tower, grade + 1)
  const after = grade && !restricted && ranks[grade]
  if (spot && !coverage(road, spot, current.range)) {
    if (restricted) return '挑战限升，够不到'
    return after && coverage(road, spot, after.range) ? '升级后能拦' : '这里够不到'
  }
  const power = (damage: number) => strikePower(damage, profile.damage, enemy.kind)
  const hit = power(current.damage)
  const label = hit < current.damage ? '减伤后' : '单发'
  return `${label} ${hit}${after ? `→${power(after.damage)}` : ''}`
}
