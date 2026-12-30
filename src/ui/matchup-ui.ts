import { TOWERS } from '../core/content'
import { canHit, enemyProfile, strikePower, towerProfile, type TowerProfile } from '../core/matchups'
import type { EnemyKind, Level, TowerKind } from '../core/types'

const marks = {
  physical: '<path d="m20 5-2 7-7 6-4-4 6-7zM6 13l6 6m-3-3-4 4"/><path d="m11 14 6-6" fill="none"/>',
  magic: '<path d="M12 3q2 7 8 9-6 2-8 9-2-7-8-9 6-2 8-9Z"/><path d="M12 9v6m6-10v3m-1.5-1.5h3" fill="none"/>',
  air: '<path d="M5 17C5 9 10 8 21 5c-1 4-4 6-8 7l5-.5q-1 3-7 4l4 .4Q12 20 5 17Z"/>',
  both: '<path d="M5 14C5 8 11 7 20 4q-1 4-7 5l5 .2q-1 3-8 4l4 .5q-3 3-9 .3Z"/><path d="M6 18h12" fill="none"/>',
  ground: '<path d="m4 16 6-9 4 5 2-2 4 6z"/><path d="M7 19h10" fill="none"/>',
  support: '<path d="M12 18V9m-5 4 5-6 5 6" fill="none" stroke-width="3"/><path d="M8 19h8" fill="none"/>',
}

export function sigil(type: keyof typeof marks) {
  return `<svg aria-hidden="true" class="sigil sigil-${type}" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="11" stroke="currentColor" stroke-width="1.6"/>
    <g>${marks[type]}</g></svg>`
}

export function damageName(type: TowerProfile['damage']) {
  return type === 'support' ? '辅助' : type === 'magic' ? '魔法' : '物理'
}

export function scopeName(kind: TowerKind) {
  const targets = towerProfile(kind).targets
  return targets === 'none' ? '助攻' : targets === 'both' ? '地空' : '仅地'
}

export function resistanceText(kind: EnemyKind) {
  const { physical, magic } = enemyProfile(kind)
  return [physical && `物抗 ${physical}%`, magic && `魔抗 ${magic}%`].filter(Boolean).join(' ')
}

// 同一关只推荐可攻击的塔。优先保留一级直击伤害的比例，平手才比较每金单体输出。
export function counterTowers(level: Level, enemy: EnemyKind) {
  function score(kind: TowerKind) {
    const rank = TOWERS[kind].ranks[0]
    const hit = strikePower(rank.damage, towerProfile(kind).damage, enemy, !!level.affinities)
    return { kind, kept: hit / rank.damage, efficiency: hit / rank.interval / rank.cost }
  }
  return level.available
    .filter((kind) => canHit(kind, enemy, !!level.affinities))
    .map(score)
    .sort((a, b) => b.kept - a.kept || b.efficiency - a.efficiency)
    .map(({ kind }) => kind)
}
