import config from '../../data/matchups.json'
import { ENEMIES } from './content'
import type { HeroId } from './hero'
import type { DamageType, EnemyKind, Level, TowerKind } from './types'

export type TowerProfile = {
  damage: DamageType | 'support'
  targets: 'both' | 'ground' | 'none'
}

export type EnemyProfile = {
  layer: 'ground' | 'air'
  physical: number
  magic: number
  hp?: number
}

export function towerProfile(kind: TowerKind) {
  return config.towers[kind] as TowerProfile
}

export function enemyProfile(kind: EnemyKind) {
  return config.enemies[kind] as EnemyProfile
}

export function heroDamage(id: HeroId) {
  return config.heroes[id] as DamageType
}

export function canHit(kind: TowerKind, enemy: EnemyKind, enabled = true) {
  const targets = towerProfile(kind).targets
  return targets !== 'none' && (!enabled || targets === 'both' || enemyProfile(enemy).layer === 'ground')
}

export function resistance(type: TowerProfile['damage'], enemy: EnemyKind) {
  return type === 'support' ? 0 : enemyProfile(enemy)[type]
}

/** 直接伤害先算固定护甲，再按物抗或魔抗折算。盾和血量上限由每只目标各自结算。 */
export function strikePower(
  power: number,
  type: TowerProfile['damage'],
  kind: EnemyKind,
  enabled = true,
  ignoreArmor = false,
) {
  if (type === 'support' || power <= 0) return 0
  const raw = Math.max(1, power - (ignoreArmor ? 0 : ENEMIES[kind].armor ?? 0))
  return enabled ? Math.max(1, Math.round((raw * (100 - resistance(type, kind))) / 100)) : raw
}

export function enemyHealth(level: Level, kind: EnemyKind) {
  const base = level.affinities ? enemyProfile(kind).hp ?? ENEMIES[kind].hp : ENEMIES[kind].hp
  return Math.max(1, Math.round(base * level.hpScale))
}
