import { fanBoost } from '../core/abilities'
import { chapterIndex, TOWERS } from '../core/content'
import { type Combat, HZ, type Level, LIGHT, type TowerKind } from '../core/types'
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

function onCrystalSites({ towers, level }: Combat) {
  return towers.filter(({ site }) => level.sites[site].crystal).length
}

function towerKinds({ towers }: Combat) {
  return new Set(towers.map((tower) => tower.kind)).size
}

const earlyClearWave = 2
const bridgeLimit = 3

const challenges: Rule<Combat>[] = [
  {
    id: 'early-harvest',
    name: '趁露未干',
    description: `最迟在第 ${earlyClearWave} 波的休息时间清完蜜晶，三星通关。`,
    category: 'challenge',
    tier: 'amber',
    target: 1,
    unit: '次',
    icon: 'moonCrystal',
    measure: (game) =>
      game.stars === 3 && game.stats.clearWave > 0 && game.stats.clearWave <= earlyClearWave,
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
    measure: (game) => (game.stars === 3 ? onCrystalSites(game) : 0),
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
    measure: (game) => game.stars === 3 && keptTowers(game) && towerKinds(game) === 1,
  },
  {
    id: 'bridge-watch',
    name: '三哨守双桥',
    description: `莓溪双桥最多建 ${bridgeLimit} 座塔，开战后不卖塔，不用萤火点灯，三星通关。英雄可以出招。`,
    category: 'challenge',
    tier: 'moon',
    target: 1,
    unit: '次',
    levelId: 'brook',
    icon: 'snail',
    measure: (game) =>
      game.stars === 3 && keptTowers(game) && game.towers.length <= bridgeLimit && !game.stats.lights,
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
    description: `${condition}，开战后不卖塔，英雄不参战，不提前迎战，三星通关。`,
    category: 'prism',
    tier: 'prism',
    target: 1,
    unit: '次',
    levelId,
    icon,
    measure: (game) =>
      !game.lastRush &&
      !game.hero?.casts &&
      !game.hero?.guard?.shots &&
      game.stars === 3 &&
      keptTowers(game) &&
      meets(game),
  }
}

const meadowBudget = 720
const fallsLimit = 3
const grotto = { clearWave: 1, grade: 2, coverage: 3 }
const marsh = { clearWave: 3, lit: 5 }
const ruinsLimit = 6
const sanctum = { limit: 5, ticks: 12 * HZ }

function investment({ towers }: Combat) {
  return towers.reduce((sum, tower) => sum + tower.spent, 0)
}

/** 只给仍有机会达标的玩家提示。拖放仍由玩家决定，不能替他锁住萤火。 */
export function lampLimit(game: Combat, id?: string) {
  if (!id) return
  const { lights } = game.stats
  let hint: string | undefined
  switch (id) {
    case 'bridge-watch':
    case 'prism-falls':
      hint = '当前挑战要求全程不点灯'
      break
    case 'prism-meadow':
    case 'prism-marsh':
    case 'distant-glow':
    case 'prism-ruins':
      if (lights) hint = '本次挑战的 1 次点灯已用完'
      else if (id === 'prism-ruins') hint = `留到最后 ${LIGHT.ticks / HZ} 秒再点灯`
      break
    case 'prism-sanctum':
      if (lights === 1) {
        const status = medalStatus(game, id)
        return status?.state === 'tracking' ? status.summary : undefined
      }
      hint = lights ? '本次挑战的 2 次点灯已用完' : `最后 ${sanctum.ticks / HZ} 秒，给不同的塔点灯`
      break
    case 'ember-reserve': {
      const rule = trackingRule(id, game.level)
      if (rule && game.sparks + game.crystals.length === rule.target)
        hint = `本次挑战要留下 ${rule.target} 枚萤火`
      break
    }
  }
  if (hint && medalStatus(game, id)?.state === 'tracking') return hint
}

/** 开波后卖塔也会失去资格。追踪限额挑战时，挡住无法撤销的违规购买。 */
export function purchaseRule(game: Combat, id?: string) {
  if (
    (!id?.startsWith('prism-') && id !== 'bridge-watch') ||
    game.phase === 'ready' ||
    medalStatus(game, id)?.state !== 'tracking'
  )
    return
  const count = game.towers.length
  switch (id) {
    case 'prism-meadow': {
      const remaining = meadowBudget - investment(game)
      return (kind: TowerKind, grade: number) =>
        TOWERS[kind].ranks[grade - 1].cost > remaining ? `挑战最多投入 ${meadowBudget} 金` : ''
    }
    case 'prism-grotto':
      return (_kind: TowerKind, grade: number) =>
        grade > grotto.grade ? `挑战最高升到 ${grotto.grade} 级` : ''
    case 'bridge-watch':
    case 'prism-falls':
    case 'prism-ruins':
    case 'prism-sanctum': {
      const limit = {
        'bridge-watch': bridgeLimit,
        'prism-falls': fallsLimit,
        'prism-ruins': ruinsLimit,
        'prism-sanctum': sanctum.limit,
      }[id]
      return (kind: TowerKind, grade: number) => {
        if (grade !== 1) return ''
        if (count >= limit) return `挑战最多建 ${limit} 座塔`
        return id === 'prism-falls' && kind !== 'nut' ? '挑战只建爆栗炮' : ''
      }
    }
  }
}

/** 只在草甸炫彩末两波首次漏怪时提供。重打龟群和暮冠兽，玩家可重新选择唯一一次点灯的时机。 */
export function meadowRetryWave(game: Combat, tracking?: string) {
  if (tracking !== 'prism-meadow' || !tracksLevel(tracking, game.level)) return
  const wave = game.level.waves.length - 1
  if (
    game.stats.firstLeakWave < wave ||
    game.lastRush ||
    game.hero?.casts ||
    game.hero?.guard?.shots ||
    game.stats.lights > 1 ||
    investment(game) > meadowBudget ||
    !keptTowers(game)
  )
    return
  return wave
}

function lightCommands({ record }: Combat) {
  const lights: { tick: number; site: number }[] = []
  for (const { tick, command } of record) {
    if (command.op === 'light') lights.push({ tick, site: command.site })
  }
  return lights
}

const prisms = [
  prism(
    'meadow',
    '一萤守草甸',
    'coin',
    `晴风草甸总投入不超过 ${meadowBudget} 金，只点灯 1 次（消耗 1 枚萤火）`,
    (game) => game.stats.lights === 1 && investment(game) <= meadowBudget,
  ),
  prism(
    'falls',
    '瀑下三响',
    'nut3',
    `丹枫瀑布只建爆栗炮，最多 ${fallsLimit} 座，全程不用萤火点灯`,
    (game) =>
      !game.stats.lights && game.towers.length <= fallsLimit && game.towers.every((t) => t.kind === 'nut'),
  ),
  prism(
    'grotto',
    '一风三叶',
    'fan3',
    `晶芽石窟第 ${grotto.clearWave + 1} 波前清完蜜晶，塔最高 ${grotto.grade} 级，结算时一株风车苔加速 ${grotto.coverage} 座塔`,
    (game) =>
      game.stats.clearWave === grotto.clearWave &&
      game.towers.every((tower) => tower.grade <= grotto.grade) &&
      windCoverage(game) >= grotto.coverage,
  ),
  prism(
    'marsh',
    '一灯五岸',
    'prism3',
    `月莲环池第 ${marsh.clearWave + 1} 波前清完蜜晶，只点灯 1 次照亮至少 ${marsh.lit} 座塔`,
    (game) =>
      game.stats.clearWave > 0 && game.stats.clearWave <= marsh.clearWave && singleLight(game) >= marsh.lit,
  ),
  prism(
    'ruins',
    '星晷余刻',
    'flash',
    `星晷遗迹最多建 ${ruinsLimit} 座塔，只点灯 1 次，点灯后 ${LIGHT.ticks / HZ} 秒内获胜`,
    (game) =>
      game.towers.length <= ruinsLimit &&
      game.stats.lights === 1 &&
      game.towers.some((tower) => tower.litUntil >= game.tick),
  ),
  prism(
    'sanctum',
    '十二秒接星',
    'moth',
    `星灯古树最多建 ${sanctum.limit} 座塔，仅在最后 ${sanctum.ticks / HZ} 秒为不同的塔点灯 2 次，相隔至少 ${LIGHT.ticks / HZ} 秒`,
    (game) => {
      if (game.towers.length > sanctum.limit) return false
      const lights = lightCommands(game)
      if (lights.length !== 2) return false
      const [first, last] = lights
      return (
        first.site !== last.site &&
        last.tick - first.tick >= LIGHT.ticks &&
        game.tick - first.tick <= sanctum.ticks
      )
    },
  ),
]

const battleRules = [...mastery, ...challenges, ...prisms]

// 只筛选关卡的固定条件。局内失去资格后仍保留目标，供玩家查看原因。
function trackingRule(id: string, level: Level) {
  if (chapterIndex(level) < 0) return
  const rule = battleRules.find((item) => item.id === id)
  if (!rule || (rule.levelId && rule.levelId !== level.id)) return
  const { available, sites } = level
  switch (id) {
    case 'honey-harvest':
    case 'firefly-parade':
    case 'second-spring':
    case 'ember-reserve':
      // 一颗蜜晶只能提供一枚萤火。
      return sites.filter((site) => site.crystal).length >= rule.target ? rule : undefined
    case 'pod-pair':
      return available.includes('pod') ? rule : undefined
    case 'frost-burst':
      return available.includes('bell') && available.includes('nut') ? rule : undefined
    case 'wind-neighbors':
      return available.includes('fan') ? rule : undefined
    case 'distant-glow':
      // 直连最多三座，第四座需要逐光盏的余光，一级即可接力。
      return available.includes('prism') && sites.length >= rule.target && sites.some((s) => s.crystal)
        ? rule
        : undefined
    default:
      return rule
  }
}

export function tracksLevel(id: string, level: Level): boolean {
  return !!trackingRule(id, level)
}

export type PrismStatus = Pick<Achievement, 'id' | 'name' | 'description'> & {
  summary: string
  state: 'tracking' | 'adjust' | 'missed' | 'achieved'
  reason?: string
}

export function prismStatus(game: Combat): PrismStatus | undefined {
  return medalStatus(game, `prism-${game.level.id}`)
}

/** 只读本局战况。布阵可原价重摆，开波后才会失去资格，达成仍由胜局原判据确认。 */
export function medalStatus(game: Combat, id: string): PrismStatus | undefined {
  const { level, phase, towers, stats, tick } = game
  const rule = trackingRule(id, level)
  if (!rule) return
  const { name, description, category, target, unit } = rule
  const won = phase === 'won'
  const progress = Number(rule.measure(game))
  const achieved = won && progress >= target
  const noSales = category === 'prism' || id === 'one-variety' || id === 'bridge-watch'
  const threeStars = category === 'prism' || category === 'challenge'
  const count = towers.length
  const lights = stats.lights
  const oneLight = lights > 1 ? '只能点灯 1 次' : won && !lights ? '本局没有点灯' : undefined
  const crystals = `蜜晶 ${stats.cleared}/${stats.cleared + game.crystals.length}`

  function report(summary: string, reason?: string): PrismStatus {
    const info = { id, name, description, summary }
    if (achieved) return { ...info, state: 'achieved' }
    if (category === 'prism' && game.lastRush) reason = '已提前迎战'
    else if (category === 'prism' && game.hero?.casts) reason = '已使用英雄技能'
    else if (category === 'prism' && game.hero?.guard?.shots) reason = '英雄已普攻，开局追踪可让英雄休战'
    else if (noSales && phase !== 'ready' && !keptTowers(game)) reason = '开战后卖过塔'
    else if (phase === 'lost') reason = '星灯已熄灭，未能通关'
    else if (threeStars && game.hearts < level.hearts) reason = '星灯已受损，无法获得三星'
    else if (threeStars && won && game.crystals.length) reason = '蜜晶未清完，无法获得三星'
    else if (won && !reason) reason = '通关时未满足条件'
    if (reason) return { ...info, state: phase === 'ready' ? 'adjust' : 'missed', reason }
    return { ...info, state: 'tracking' }
  }

  function counter(label: string, value = progress) {
    const missed = won && value < target ? `${label}不足 ${target} ${unit}` : undefined
    return report(`${label} ${value}/${target}`, missed)
  }

  switch (id) {
    case 'honey-harvest':
      return counter('打碎蜜晶')
    case 'firefly-parade':
      return counter('点灯')
    case 'pod-pair':
      return counter('满级豆荚连射')
    case 'quill-row':
      return counter('满级棘羽矢')
    case 'volt-pair':
      return counter('满级电萤枝')
    case 'wind-neighbors':
      return counter('单株加速')
    case 'frost-burst': {
      const bell = Number(fullRank(game, 'bell') > 0)
      const nut = Number(fullRank(game, 'nut') > 0)
      const summary = `满级霜铃 ${bell}/1 · 满级爆栗 ${nut}/1`
      return report(summary, won && !achieved ? '两种塔都要升满级' : undefined)
    }
    case 'wax-hive': {
      const wax = Number(fullRank(game, 'wax') > 0)
      const summary = `满级蜜蜡炉 ${wax}/1 · ${crystals}`
      if (won && game.crystals.length) return report(summary, '蜜晶未清完')
      return report(summary, won && !wax ? '缺少满级蜜蜡炉' : undefined)
    }
    case 'distant-glow': {
      const summary = `点灯 ${lights}/1 · 受光 ${progress}/${target}`
      if (oneLight) return report(summary, oneLight)
      return report(summary, lights && progress < target ? `只保留了 ${progress} 座受光塔` : undefined)
    }
    case 'second-spring':
      return counter('原蜜晶位建塔', onCrystalSites(game))
    case 'one-variety': {
      const kinds = towerKinds(game)
      const health = game.hearts === level.hearts ? '无伤' : '受损'
      const summary = `塔种 ${kinds}/1 · ${health} · ${crystals}`
      return report(summary, kinds > 1 ? '只能使用一种塔' : undefined)
    }
    case 'bridge-watch': {
      const summary = `塔 ${count}/${bridgeLimit} · 点灯 ${lights} 次`
      if (count > bridgeLimit) return report(summary, `塔数超过 ${bridgeLimit} 座`)
      return report(summary, lights ? '本关要求全程不点灯' : undefined)
    }
    case 'ember-reserve': {
      const remaining = game.crystals.length
      const summary = `萤火 ${game.sparks}/${target} · 剩余蜜晶 ${remaining}`
      const maximum = game.sparks + remaining
      return report(summary, maximum < target ? `最多只能留 ${maximum} 枚萤火` : undefined)
    }
    case 'prism-meadow': {
      const spent = investment(game)
      const summary = `投入 ${spent}/${meadowBudget} 金 · 点灯 ${lights}/1`
      return report(summary, spent > meadowBudget ? `投入超过 ${meadowBudget} 金` : oneLight)
    }
    case 'prism-falls': {
      const nuts = towers.filter((tower) => tower.kind === 'nut').length
      const summary = `爆栗炮 ${nuts}/${fallsLimit} · 点灯 ${lights} 次`
      if (nuts !== count) return report(summary, '只能建爆栗炮')
      if (count > fallsLimit) return report(summary, `爆栗炮超过 ${fallsLimit} 座`)
      return report(summary, lights ? '本关要求全程不点灯' : undefined)
    }
    case 'early-harvest':
    case 'prism-grotto':
    case 'prism-marsh': {
      const cave = id === 'prism-grotto'
      const deadline = id === 'early-harvest' ? earlyClearWave : cave ? grotto.clearWave : marsh.clearWave
      // 歇息时仍属刚结束的波次。已经全清的局只看最后一颗蜜晶被打碎的那一波。
      const late = (stats.clearWave || game.wave) > deadline
      const missed = late ? `第 ${deadline + 1} 波前未清完蜜晶` : undefined
      if (id === 'early-harvest') {
        const timing = stats.clearWave ? `第 ${stats.clearWave} 波全清` : `第 ${deadline + 1} 波前`
        return report(`${crystals} · ${timing}`, missed)
      }
      if (cave) {
        const coverage = windCoverage(game)
        const grade = Math.max(0, ...towers.map((tower) => tower.grade))
        const progress = stats.clearWave && !late ? `最高 ${grade} 级` : crystals
        const summary = `${progress} · 加速 ${coverage}/${grotto.coverage}`
        if (missed) return report(summary, missed)
        if (grade > grotto.grade) return report(summary, `有塔超过 ${grotto.grade} 级`)
        if (won && coverage < grotto.coverage) return report(summary, `单株加速不足 ${grotto.coverage} 座`)
        return report(summary)
      }
      const lit = singleLight(game)
      const summary = `${stats.clearWave ? `点灯 ${lights}/1` : crystals} · 受光 ${lit}/${marsh.lit}`
      if (missed || oneLight) return report(summary, missed ?? oneLight)
      return report(summary, lights && lit < marsh.lit ? `只照亮了 ${lit} 座塔` : undefined)
    }
    case 'prism-ruins': {
      const until = Math.max(0, ...towers.map((tower) => tower.litUntil))
      const timer = lights === 1 ? ` · 剩${Math.max(0, Math.ceil((until - tick) / HZ))}秒` : ''
      const summary = `塔 ${count}/${ruinsLimit} · 点灯 ${lights}/1${timer}`
      if (count > ruinsLimit) return report(summary, `塔数超过 ${ruinsLimit} 座`)
      return report(summary, lights === 1 && tick > until ? '点亮时间已结束' : oneLight)
    }
    case 'prism-sanctum': {
      const commands = lightCommands(game)
      const [first, last] = commands
      const lit = `点灯 ${commands.length}/2`
      const summary = `塔 ${count}/${sanctum.limit} · ${lit}`
      if (count > sanctum.limit) return report(summary, `塔数超过 ${sanctum.limit} 座`)
      if (commands.length > 2) return report(summary, '只能点灯 2 次')
      if (won && !last) return report(summary, '点灯不足 2 次')
      if (!first) return report(summary)
      if (last && first.site === last.site) return report(summary, '两次点灯选了同一座塔')
      if (last && last.tick - first.tick < LIGHT.ticks)
        return report(summary, `两次点灯相隔不足 ${LIGHT.ticks / HZ} 秒`)
      const age = tick - first.tick
      if (age > sanctum.ticks) return report(summary, `首次点灯已超过 ${sanctum.ticks / HZ} 秒`)
      const left = `剩 ${Math.ceil((sanctum.ticks - age) / HZ)} 秒`
      if (last) return report(`${lit} · ${left}`)
      const wait = Math.ceil((LIGHT.ticks - age) / HZ)
      return report(`${wait > 0 ? `${wait} 秒后点另一塔` : '可点另一塔'} · ${left}`)
    }
  }
}

export const ACHIEVEMENTS: readonly Achievement[] = [...journey, ...battleRules].map(
  ({ measure: _measure, ...achievement }) => achievement,
)

function validStars(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 3 ? value : 0
}

/** 只计算本次证据。调用方按成就 ID 与历史取大，不叠加重复通关或不同局的条件。 */
export function evaluateAchievements(stars: Scores, game?: Combat): Record<string, number> {
  const won = game?.phase === 'won' && chapterIndex(game.level) >= 0 ? game : undefined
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
