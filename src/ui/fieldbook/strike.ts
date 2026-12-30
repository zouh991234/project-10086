import { ENEMIES, TOWERS } from '../../core/content'
import { AWM_SNIPE } from '../../core/hero'
import { canHit, heroDamage, resistance, strikePower, towerProfile } from '../../core/matchups'
import type { EnemyKind, Grade, Level, TowerKind } from '../../core/types'
import { fullHealth } from './stages'

/** 满血满盾、未标记，单次直击。无法瞄准和只加速的塔没有首击，不能写成扣了零血。 */
export function firstHit(attacker: TowerKind | 'king', kind: EnemyKind, grade: Grade, level?: Level) {
  const type = attacker === 'king' ? heroDamage(attacker) : towerProfile(attacker).damage
  if (type === 'support' || (attacker !== 'king' && !canHit(attacker, kind))) return
  const power = attacker === 'king' ? AWM_SNIPE.power : TOWERS[attacker].ranks[grade - 1].damage
  // 旧规则只扣护甲。用同一个战斗函数单取这一步，百分比取整的差值才是抗性实际挡掉的点数。
  const afterArmor = strikePower(power, type, kind, false)
  const direct = strikePower(power, type, kind)
  const shield = Math.min(direct, ENEMIES[kind].shield ?? 0)
  const damage = Math.min(fullHealth(kind, level), direct - shield)
  return {
    type,
    power,
    armor: power - afterArmor,
    rate: resistance(type, kind),
    resisted: afterArmor - direct,
    shield,
    damage,
    overflow: direct - shield - damage,
  }
}

export function missReason(tower: TowerKind) {
  return towerProfile(tower).targets === 'none' ? '只给邻塔加速' : '打不到飞行目标'
}

export function resistanceName(type: 'physical' | 'magic') {
  return type === 'physical' ? '物抗' : '魔抗'
}
