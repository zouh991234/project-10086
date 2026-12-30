import { CLASSIC_LEVELS, TOWERS as campaignTowers } from '../../src/core/content'
import type { EnemyKind, TowerKind } from '../../src/core/types'
import { ENEMIES, TOWERS, type TowerSpec } from './rules'

// 仅用于十关反例分析。未参加小战场的四种塔按下列假设归类，正式配置保持原样。
const hypothetical: Record<TowerKind, Pick<TowerSpec, 'targets' | 'damageType'> | null> = {
  ...TOWERS,
  bell: { targets: 'ground', damageType: 'magic' },
  wax: { targets: 'ground', damageType: 'magic' },
  prism: { targets: 'both', damageType: 'magic' },
  fan: null,
}

function checkRoster(roster: TowerKind[], enemy: keyof typeof ENEMIES) {
  const target = ENEMIES[enemy]
  const eligible = roster.filter((id) => {
    const spec = hypothetical[id]
    return spec && (target.layer === 'ground' || spec.targets === 'both')
  })
  return {
    eligible,
    fullDamage: eligible.filter((id) => {
      const spec = hypothetical[id]
      return spec && !target[spec.damageType]
    }),
    minimumGold: eligible.length
      ? Math.min(...eligible.map((id) => campaignTowers[id].ranks[0].cost))
      : null,
  }
}

export function auditChapter() {
  return CLASSIC_LEVELS.map((level) => {
    const groups = level.waves.flatMap((wave, i) => wave.groups.map((group) => ({ ...group, wave: i + 1 })))
    const count = (kind: EnemyKind) =>
      groups.reduce((sum, group) => sum + (group.kind === kind ? group.count : 0), 0)
    const air = groups.filter(({ kind }) => kind === 'medic' || kind === 'moth')
    const waves = (kind: EnemyKind) => new Set(groups.filter((g) => g.kind === kind).map((g) => g.wave))
    const turtleWaves = waves('turtle')
    const airWaves = new Set(air.map((group) => group.wave))
    return {
      level: level.id,
      waves: level.waves.length,
      roster: level.available,
      gold: level.gold,
      turtles: count('turtle'),
      firstTurtle: [...turtleWaves][0],
      medics: count('medic'),
      moths: count('moth'),
      airWaves: [...airWaves],
      mixedWithTurtle: [...airWaves].filter((wave) => turtleWaves.has(wave)),
      paths: [...new Set(air.map(({ path }) => path))],
      turtle: checkRoster(level.available, 'turtle'),
      medic: checkRoster(level.available, 'medic'),
      moth: checkRoster(level.available, 'moth'),
    }
  })
}

// 试验假设以原版编队为参照。达标与相邻反例使用当前正式战斗规则，不能当成原版成绩。
if (import.meta.main) {
  const { prismTrials } = await import('../../tools/achievement-trials')
  const medals = prismTrials(10086).map(({ pass, miss, change }) => {
    const built = [...new Set(pass.towers.map((tower) => tower.kind))]
    return {
      level: pass.level.id,
      currentWin: { tick: pass.tick, stars: pass.stars, commands: pass.record.length },
      currentMiss: { tick: miss.tick, stars: miss.stars, change },
      built,
      hypotheticalAir: checkRoster(built, 'medic').eligible,
      hypotheticalTurtle: checkRoster(built, 'turtle').fullDamage,
    }
  })
  console.log(JSON.stringify({ classicChapter: auditChapter(), currentMedals: medals }, null, 2))
}
