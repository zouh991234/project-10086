import { ENEMIES, LEVELS } from '../../core/content'
import { enemyHealth, enemyProfile } from '../../core/matchups'
import type { EnemyKind, Level, TowerKind } from '../../core/types'

export interface Encounter {
  kind: EnemyKind
  waves: number[]
  sources: ('wave' | 'split' | 'summon')[]
}

/** 波号按原编队记。分裂和召援只表示可能遇到，不额外计入编队数量。 */
export function encounters(level: Level): Encounter[] {
  const entries = new Map<EnemyKind, Encounter>()
  function record(kind: EnemyKind, wave: number, source: Encounter['sources'][number]) {
    let entry = entries.get(kind)
    if (!entry) {
      entry = { kind, waves: [], sources: [] }
      entries.set(kind, entry)
    }
    if (entry.waves.at(-1) !== wave) entry.waves.push(wave)
    if (!entry.sources.includes(source)) entry.sources.push(source)
  }

  for (const [i, wave] of level.waves.entries()) {
    for (const { kind } of wave.groups) {
      record(kind, i + 1, 'wave')
      if (kind === 'spore') record('bud', i + 1, 'split')
      if (kind === 'moth') record('bud', i + 1, 'summon')
    }
  }
  return [...entries.values()]
}

/** 词条和首击页用同一处真实地形，临时出现的小菇也按首次可能出场的关卡查。 */
export function firstHabitat(kind: EnemyKind): Level {
  const level = LEVELS.find((level) => encounters(level).some((e) => e.kind === kind))
  if (!level) throw new Error(`${ENEMIES[kind].name} 没有登记出场关卡`)
  return level
}

export function sharedStages(tower: TowerKind, enemy: EnemyKind): Level[] {
  return LEVELS.filter(
    (level) => level.available.includes(tower) && encounters(level).some(({ kind }) => kind === enemy),
  )
}

export function habitats(kind: EnemyKind): Level[] {
  return LEVELS.filter((level) => encounters(level).some((e) => e.kind === kind))
}

/** 跨关比较时统一在基础生命下看首击，选定关卡后按该关实际出生生命计算。 */
export function fullHealth(kind: EnemyKind, level?: Level): number {
  return enemyHealth(level ?? { ...firstHabitat(kind), hpScale: 1 }, kind)
}

export function firstFlight(level: Level) {
  return (
    level.waves.findIndex((wave) => wave.groups.some(({ kind }) => enemyProfile(kind).layer === 'air')) + 1
  )
}

// 每关挑一个值得换打法的时刻。文字说位置和时机，塔的优先顺序、抗性和首击另从战斗规则取。
const examples: Record<string, [EnemyKind, number, string]> = {
  meadow: ['turtle', 9, '霜铃花先拖慢岩甲龟，等龟群进弯再点亮爆栗炮。'],
  mill: ['seed', 5, '第二扇木门开了，棘羽矢迎面穿过灰籽团，豆荚连射在后方补漏。'],
  brook: ['snail', 3, '爆栗炮重击铆钉螺，另一座桥用棘羽矢穿过灰籽团。'],
  hive: ['snail', 4, '用爆栗炮重击铆钉螺，外圈再补蜜蜡炉挂灼伤。'],
  falls: ['crown', 9, '霜铃花拖慢暮冠兽。快到半血就点亮前方的塔。'],
  nocturne: ['medic', 3, '豆荚连射省金又快，能绕开露珠医的魔抗。'],
  grotto: ['crab', 6, '豆荚连射先追露珠医，电萤枝破玻璃螯的盾。'],
  marsh: ['mole', 8, '掘根鼹冲刺前点亮逐光盏，让余光照到红桥的守塔。'],
  ruins: ['medic', 9, '豆荚连射先拦露珠医，霜铃花拖住半血冲刺的暮冠兽。'],
  sanctum: ['moth', 10, '逐光盏用余光帮远塔拦月冠蛾王，爆栗炮留给地面小菇。'],
}

export function example(level: Level) {
  const [enemy, wave, advice] = examples[level.id]
  return { enemy, wave, advice }
}

export function stageTip(level: Level): string {
  const { wave, advice } = example(level)
  return `第 ${wave} 波，${advice}`
}
