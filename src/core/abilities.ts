import { ENEMIES, TOWERS } from './content'
import { distance } from './path'
import { type BattleEvent, type Enemy, HZ, LIGHT, type Tower } from './types'

interface LightTarget {
  tower: Tower
  until: number
  from?: Tower
}

/** 预览和确认共用同一份选塔规则。余光只从直接点亮的逐光盏传出一次。 */
export function lightTargets(towers: Tower[], site: number, tick: number): LightTarget[] {
  const attackers = towers.filter((tower) => tower.kind !== 'fan')
  const origin = attackers.find((tower) => tower.site === site)
  if (!origin) return []
  const nearby = attackers
    .filter((tower) => tower !== origin && distance(tower, origin) <= LIGHT.reach)
    .sort((a, b) => distance(a, origin) - distance(b, origin) || a.site - b.site)
    .slice(0, LIGHT.limit - 1)
  const direct = [origin, ...nearby]
  const until = tick + LIGHT.ticks
  const targets: LightTarget[] = direct.map((tower) => ({ tower, until }))
  for (const from of direct) {
    const relay = TOWERS[from.kind].ranks[from.grade - 1].relay
    if (!relay || from.litUntil >= until) continue
    const farthest = attackers
      .filter((ally) => ally.litUntil <= tick && !targets.some(({ tower }) => tower === ally))
      .sort((a, b) => distance(b, from) - distance(a, from) || a.site - b.site)[0]
    if (farthest) targets.push({ tower: farthest, until: tick + relay, from })
  }
  return targets
}

export function fanBoost(tower: Tower, fans: Tower[]) {
  let boost = 0
  for (const fan of fans) {
    const rank = TOWERS.fan.ranks[fan.grade - 1]
    if (distance(tower, fan) <= rank.range) boost = Math.max(boost, rank.boost ?? 0)
  }
  return boost
}

/** 先结算这一轮火力，存活的露珠医才可治疗，所有距离都取移动前的位置。 */
export function enemySkills(enemies: Enemy[], tick: number, events: BattleEvent[]) {
  for (const enemy of enemies) {
    const age = tick - enemy.born
    if (enemy.hp <= 0 || !age) continue
    const { kind, x, y } = enemy
    if (kind === 'mole' && age % (4 * HZ) === 0) {
      enemy.dashUntil = tick + 18
      events.push({ type: 'dash', enemy: kind, x, y })
    }
    if (age % (2 * HZ) !== 0) continue
    const heal = ENEMIES[kind].heal
    if (!heal) continue
    for (const ally of enemies) {
      if (ally === enemy || ally.hp <= 0 || ally.hp === ally.maxHp || distance(enemy, ally) > 155) continue
      const amount = Math.min(heal, ally.maxHp - ally.hp)
      ally.hp += amount
      events.push({ type: 'heal', from: { x, y }, x: ally.x, y: ally.y, enemy: ally.kind, amount })
    }
  }
}
