import { fanBoost } from '../core/abilities'
import { LEVELS } from '../core/content'
import { type Combat, HZ, LIGHT, type TowerKind } from '../core/types'
import type { SpriteId } from '../rendering/atlas'

export type Achievement = {
  id: string
  name: string
  description: string
  category: 'journey' | 'mastery' | 'challenge' | 'prism'
  tier: 'leaf' | 'amber' | 'moon' | 'prism'
  target: number
  unit: string
  levelId?: string
  icon: string
}

type Scores = Readonly<Record<string, number>>
type Rule<T> = Achievement & { icon: SpriteId; measure: (input: T) => number | boolean }

// 固定第一章的两个地貌区域。追加地图、改显示名或重排选关列表都不会改变已发行的星数目标。
const morning = ['meadow', 'mill', 'brook', 'hive', 'falls']
const moon = ['nocturne', 'grotto', 'marsh', 'ruins', 'sanctum']
const chapters = [...morning, ...moon]

function totalStars(scores: Scores) {
  return chapters.reduce((sum, id) => sum + scores[id], 0)
}

const journey: Rule<Scores>[] = [
  {
    id: 'first-light',
    name: '树洞外的第一步',
    description: '通关晴风草甸。',
    category: 'journey',
    tier: 'leaf',
    target: 1,
    unit: '关',
    levelId: 'meadow',
    icon: 'sapling',
    measure: (scores) => scores.meadow > 0,
  },
  {
    id: 'first-trio',
    name: '三颗星一盏灯',
    description: '在任意一关拿到三星。',
    category: 'journey',
    tier: 'leaf',
    target: 3,
    unit: '星',
    icon: 'star',
    measure: (scores) => Math.max(...Object.values(scores)),
  },
  {
    id: 'morning-trail',
    name: '枫叶的来信',
    description: '通关晨光森林的五关。',
    category: 'journey',
    tier: 'amber',
    target: 5,
    unit: '关',
    icon: 'pennant',
    measure: (scores) => morning.filter((id) => scores[id] > 0).length,
  },
  {
    id: 'starlit-pack',
    name: '满袋星砂',
    description: '在第一章收集 18 颗星。',
    category: 'journey',
    tier: 'amber',
    target: 18,
    unit: '星',
    icon: 'happy',
    measure: totalStars,
  },
  {
    id: 'moon-trail',
    name: '月露归途',
    description: '通关月露菌林的五关。',
    category: 'journey',
    tier: 'amber',
    target: 5,
    unit: '关',
    icon: 'moonStump',
    measure: (scores) => moon.filter((id) => scores[id] > 0).length,
  },
  {
    id: 'two-crowns',
    name: '两顶王冠',
    description: '在丹枫瀑布和星灯古树分别拿到三星。',
    category: 'journey',
    tier: 'moon',
    target: 2,
    unit: '关',
    icon: 'crown',
    measure: (scores) => Number(scores.falls === 3) + Number(scores.sanctum === 3),
  },
  {
    id: 'paired-stars',
    name: '双星引路',
    description: '第一章的十关都拿到至少两星。',
    category: 'journey',
    tier: 'moon',
    target: 10,
    unit: '关',
    icon: 'map',
    measure: (scores) => chapters.filter((id) => scores[id] >= 2).length,
  },
  {
    id: 'forest-sky',
    name: '林海星图',
    description: '集齐第一章的 30 颗星。',
    category: 'journey',
    tier: 'moon',
    target: 30,
    unit: '星',
    icon: 'hero',
    measure: totalStars,
  },
]

function fullRank(game: Combat, kind: TowerKind) {
  return game.towers.filter((tower) => tower.kind === kind && tower.grade === 3).length
}

function windCoverage({ towers }: Combat) {
  const attackers = towers.filter((tower) => tower.kind !== 'fan')
  let best = 0
  for (const fan of towers) {
    if (fan.kind !== 'fan') continue
    best = Math.max(best, attackers.filter((tower) => fanBoost(tower, [fan]) > 0).length)
  }
  return best
}

// 只有一次点灯时，仍在场且曾亮过的塔必定属于同一次直连或余光。无需重新选塔或消费事件。
function singleLight({ towers, stats }: Combat) {
  return stats.lights === 1 ? towers.filter((tower) => tower.litUntil > 0).length : 0
}

const mastery: Rule<Combat>[] = [
  {
    id: 'honey-harvest',
    name: '蜜晶满筐',
    description: '单局打碎 4 颗蜜晶并通关。',
    category: 'mastery',
    tier: 'leaf',
    target: 4,
    unit: '颗',
    icon: 'crystal',
    measure: (game) => game.stats.cleared,
  },
  {
    id: 'firefly-parade',
    name: '萤火巡游',
    description: '单局点灯 3 次并通关。',
    category: 'mastery',
    tier: 'leaf',
    target: 3,
    unit: '次',
    icon: 'spark',
    measure: (game) => game.stats.lights,
  },
  {
    id: 'pod-pair',
    name: '双荚齐发',
    description: '通关时有 2 座满级豆荚连射。',
    category: 'mastery',
    tier: 'leaf',
    target: 2,
    unit: '座',
    icon: 'pod3',
    measure: (game) => fullRank(game, 'pod'),
  },
  {
    id: 'frost-burst',
    name: '霜里藏栗',
    description: '通关时同时拥有满级霜铃花和满级爆栗炮。',
    category: 'mastery',
    tier: 'amber',
    target: 2,
    unit: '种',
    icon: 'bell3',
    measure: (game) => Number(fullRank(game, 'bell') > 0) + Number(fullRank(game, 'nut') > 0),
  },
  {
    id: 'quill-row',
    name: '长坡箭雨',
    description: '通关风车麦丘时有 2 座满级棘羽矢。',
    category: 'mastery',
    tier: 'amber',
    target: 2,
    unit: '座',
    levelId: 'mill',
    icon: 'quill3',
    measure: (game) => fullRank(game, 'quill'),
  },
  {
    id: 'wax-hive',
    name: '蜂房暖炉',
    description: '通关蜂蜜回廊时已清完蜜晶，且有满级蜜蜡炉。',
    category: 'mastery',
    tier: 'amber',
    target: 1,
    unit: '次',
    levelId: 'hive',
    icon: 'wax3',
    measure: (game) => game.crystals.length === 0 && fullRank(game, 'wax') > 0,
  },
  {
    id: 'volt-pair',
    name: '伞下双电',
    description: '通关蓝伞夜径时有 2 座满级电萤枝。',
    category: 'mastery',
    tier: 'amber',
    target: 2,
    unit: '座',
    levelId: 'nocturne',
    icon: 'volt3',
    measure: (game) => fullRank(game, 'volt'),
  },
  {
    id: 'wind-neighbors',
    name: '借一阵风',
    description: '通关时让同一株风车苔为 2 座攻击塔加速。',
    category: 'mastery',
    tier: 'amber',
    target: 2,
    unit: '座',
    icon: 'fan',
    measure: windCoverage,
  },
  {
    id: 'distant-glow',
    name: '余光抵岸',
    description: '全局只点灯 1 次，让至少 4 座塔亮过并保留到通关。',
    category: 'mastery',
    tier: 'moon',
    target: 4,
    unit: '座',
    icon: 'prism',
    measure: singleLight,
  },
]

// 第一波前可免费重摆。开波和卖塔可以在同一步发生，须按成功指令顺序区分。
function keptTowers({ record }: Combat) {
  const start = record.findIndex(({ command }) => command.op === 'launch')
  return start >= 0 && !record.some(({ command }, i) => i > start && command.op === 'sell')
}

const challenges: Rule<Combat>[] = [
  {
    id: 'early-harvest',
    name: '趁露未干',
    description: '最迟在第 2 波的休息时间清完蜜晶，三星通关。',
    category: 'challenge',
    tier: 'amber',
    target: 1,
    unit: '次',
    icon: 'moonCrystal',
    measure: (game) => game.stars === 3 && game.stats.clearWave > 0 && game.stats.clearWave <= 2,
  },
  {
    id: 'second-spring',
    name: '原地生根',
    description: '三星通关时，至少 2 处原蜜晶位上建有塔。',
    category: 'challenge',
    tier: 'amber',
    target: 2,
    unit: '处',
    icon: 'stump',
    measure: (game) =>
      game.stars === 3 ? game.towers.filter(({ site }) => game.level.sites[site].crystal).length : 0,
  },
  {
    id: 'one-variety',
    name: '一枝成林',
    description: '只用一种塔，开战后不卖塔，三星通关。',
    category: 'challenge',
    tier: 'moon',
    target: 1,
    unit: '次',
    icon: 'book',
    measure: (game) =>
      game.stars === 3 && keptTowers(game) && new Set(game.towers.map((tower) => tower.kind)).size === 1,
  },
  {
    id: 'bridge-watch',
    name: '三哨守双桥',
    description: '莓溪双桥最多建 3 座塔，开战后不卖塔、不点灯，三星通关。',
    category: 'challenge',
    tier: 'moon',
    target: 1,
    unit: '次',
    levelId: 'brook',
    icon: 'snail',
    measure: (game) =>
      game.stars === 3 && keptTowers(game) && game.towers.length <= 3 && !game.stats.lights,
  },
  {
    id: 'ember-reserve',
    name: '留给春天的光',
    description: '三星通关星灯古树时，至少留有 3 枚萤火。',
    category: 'challenge',
    tier: 'moon',
    target: 3,
    unit: '枚',
    levelId: 'sanctum',
    icon: 'firefly',
    measure: (game) => (game.stars === 3 ? game.sparks : 0),
  },
]

function prism(
  levelId: string,
  name: string,
  icon: SpriteId,
  condition: string,
  meets: (game: Combat) => boolean,
): Rule<Combat> {
  return {
    id: `prism-${levelId}`,
    name,
    description: `${condition}，开战后不卖塔，三星通关。`,
    category: 'prism',
    tier: 'prism',
    target: 1,
    unit: '次',
    levelId,
    icon,
    measure: (game) => game.stars === 3 && keptTowers(game) && meets(game),
  }
}

const prisms = [
  prism(
    'meadow',
    '一萤守草甸',
    'coin',
    '晴风草甸总投入不超过 720 金，只点灯 1 次',
    (game) => game.stats.lights === 1 && game.towers.reduce((sum, tower) => sum + tower.spent, 0) <= 720,
  ),
  prism(
    'falls',
    '瀑下三响',
    'nut3',
    '丹枫瀑布只建爆栗炮，最多 3 座，全程不点灯',
    (game) =>
      !game.stats.lights && game.towers.length <= 3 && game.towers.every((tower) => tower.kind === 'nut'),
  ),
  prism(
    'grotto',
    '一风三叶',
    'fan3',
    '晶芽石窟第 2 波前清完蜜晶，塔最高 2 级，结算时一株风车苔加速 3 座塔',
    (game) =>
      game.stats.clearWave === 1 &&
      game.towers.every((tower) => tower.grade <= 2) &&
      windCoverage(game) >= 3,
  ),
  prism(
    'marsh',
    '一灯五岸',
    'prism3',
    '月莲环池第 4 波前清完蜜晶，只点灯 1 次照亮至少 5 座塔',
    (game) => game.stats.clearWave > 0 && game.stats.clearWave <= 3 && singleLight(game) >= 5,
  ),
  prism(
    'ruins',
    '星晷余刻',
    'flash',
    '星晷遗迹最多建 6 座塔，只点灯 1 次，点灯后 6 秒内获胜',
    (game) =>
      game.towers.length <= 6 &&
      game.stats.lights === 1 &&
      game.towers.some((tower) => tower.litUntil >= game.tick),
  ),
  prism(
    'sanctum',
    '十二秒接星',
    'moth',
    '星灯古树最多建 5 座塔，仅在最后 12 秒为不同的塔点灯 2 次，相隔至少 6 秒',
    (game) => {
      if (game.towers.length > 5) return false
      const lights = game.record.flatMap(({ tick, command }) =>
        command.op === 'light' ? [{ tick, site: command.site }] : [],
      )
      if (lights.length !== 2) return false
      const [first, last] = lights
      return (
        first.site !== last.site &&
        last.tick - first.tick >= LIGHT.ticks &&
        game.tick - first.tick <= 12 * HZ
      )
    },
  ),
]

const battleRules = [...mastery, ...challenges, ...prisms]
export const ACHIEVEMENTS: readonly Achievement[] = [...journey, ...battleRules].map(
  ({ measure: _measure, ...achievement }) => achievement,
)

function validStars(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 3 ? value : 0
}

/** 只计算本次证据。调用方按成就 ID 与历史取大，不叠加重复通关或不同局的条件。 */
export function evaluateAchievements(stars: Scores, game?: Combat): Record<string, number> {
  const won = game?.phase === 'won' && LEVELS.includes(game.level) ? game : undefined
  const best: Record<string, number> = {}
  for (const id of chapters) {
    const saved = Object.hasOwn(stars, id) ? validStars(stars[id]) : 0
    best[id] = won?.level.id === id ? Math.max(saved, validStars(won.stars)) : saved
  }

  const result: Record<string, number> = {}
  for (const rule of journey) result[rule.id] = Math.min(rule.target, Number(rule.measure(best)))
  for (const rule of battleRules) {
    const eligible = won && (!rule.levelId || rule.levelId === won.level.id)
    result[rule.id] = eligible ? Math.min(rule.target, Number(rule.measure(won))) : 0
  }
  return result
}
