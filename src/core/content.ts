import roster from '../../data/enemies.json'
import meadow from '../../data/levels/01-meadow.json'
import mill from '../../data/levels/02-mill.json'
import brook from '../../data/levels/03-brook.json'
import hive from '../../data/levels/04-hive.json'
import falls from '../../data/levels/05-falls.json'
import nocturne from '../../data/levels/06-nocturne.json'
import grotto from '../../data/levels/07-grotto.json'
import marsh from '../../data/levels/08-marsh.json'
import ruins from '../../data/levels/09-ruins.json'
import sanctum from '../../data/levels/10-sanctum.json'
import classic from '../../data/legacy/chapter-v4.json'
import towers from '../../data/towers.json'
import type { BattleRules, EnemyKind, EnemySpec, Level, TowerKind, TowerSpec } from './types'

export const TOWERS: Record<TowerKind, TowerSpec> = towers
export const ENEMIES: Record<EnemyKind, EnemySpec> = roster
export const LEVELS = [meadow, mill, brook, hive, falls, nocturne, grotto, marsh, ruins, sanctum] as Level[]

// 0.9.0 十关原件只用于续玩、追踪和历史成绩复算。不能按 id 把工坊草稿当作正式关卡。
export const CLASSIC_LEVELS = classic as Level[]

export function chapterIndex(level: Level) {
  const index = LEVELS.indexOf(level)
  return index < 0 ? CLASSIC_LEVELS.indexOf(level) : index
}

// 单关包没有历史存档。编译期移除旧版映射，首关不必同时带上两套章节数据。
declare const __SINGLE_STAGE__: boolean

export function levelForRules(level: Level, rules: BattleRules): Level {
  if (typeof __SINGLE_STAGE__ === 'undefined' || !__SINGLE_STAGE__) {
    if (rules !== 'current') {
      const index = LEVELS.indexOf(level)
      if (index >= 0) return CLASSIC_LEVELS[index]
    }
  }
  return level
}
