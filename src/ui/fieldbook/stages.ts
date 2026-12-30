import { ENEMIES, LEVELS } from '../../core/content'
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

/** 与 Battle.spawn 一致，护盾不计入生命，也不随关卡生命倍率变化。 */
export function enemyHealth(level: Level, kind: EnemyKind): number {
  return Math.max(1, Math.round(ENEMIES[kind].hp * level.hpScale))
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

const tips: Record<string, string> = {
  meadow: '第 9 波，等岩甲龟在回弯挤成一团，再把萤火拖到爆栗炮上。',
  mill: '第 5 波，灰籽团从第二扇木门出来。趁开门前沿箭头补防，让棘羽矢顺着长坡射。',
  brook: '第 3 波，两桥分兵。用爆栗炮重击铆钉螺，另一边让棘羽矢穿过成串的灰籽团。',
  hive: '第 4 波，外圈用蜜蜡炉烧铆钉螺，内圈留一座爆栗炮，接住双生菇分出的小菇。',
  falls: '第 9 波，让霜铃花在溪边拖慢暮冠兽。它接近半血时点亮弯道的爆栗炮，拦住冲刺。',
  nocturne: '第 5 波，两只露珠医先后出场。逐只点名，让电萤枝从它们身上跳电，顺带打伤螺队。',
  grotto: '第 6 波，玻璃螯顶盾，露珠医随队。用风车苔给邻塔加速，先点名露珠医再破盾。',
  marsh: '第 8 波，两队掘根鼹走内圈。点亮逐光盏前，看看最远的未点亮攻击塔能否守住红桥。',
  ruins: '第 9 波，先点名露珠医。暮冠兽逼近星砖时让霜铃花拖住它，留一枚萤火应对冲刺。',
  sanctum: '第 10 波，提前点名月冠蛾王。等它半血召援，再点亮爆栗炮，把四只绒芽菇一起炸。',
}

export function stageTip(level: Level): string {
  return tips[level.id]
}
