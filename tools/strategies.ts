import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { ENEMIES, TOWERS } from '../src/core/content'
import {
  type Combat,
  type Command,
  type Grade,
  HZ,
  type Level,
  LIGHT,
  type Point,
  type TowerKind,
} from '../src/core/types'

type Purchase = [site: number, kind: TowerKind, grade?: Grade]
type Light = { wave: number; offset: number; site: number }
export interface Strategy {
  name: string
  purchases: Purchase[]
  clear?: 'early' | 'break'
  lights?: Light[]
}

/** 直线段与射程圆的交集，按实际折线累计。相交路段的单位为设计像素。 */
export function coverage(path: Point[], center: Point, range: number) {
  let length = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const dx = path[i].x - a.x
    const dy = path[i].y - a.y
    const segment = Math.hypot(dx, dy)
    const x = center.x - a.x
    const y = center.y - a.y
    const along = (x * dx + y * dy) / segment
    const across = (x * dy - y * dx) / segment
    if (Math.abs(across) >= range) continue
    const half = Math.sqrt(range ** 2 - across ** 2)
    length += Math.max(0, Math.min(segment, along + half) - Math.max(0, along - half))
  }
  return length
}

function issue(game: Combat, command: Command) {
  const result = game.command(command)
  if (!result.ok) throw new Error(`第 ${game.tick} 步 ${JSON.stringify(command)}，${result.reason}`)
}

// 依次存够下一笔钱，不跨过贵塔去捡便宜升级。每秒最多作一次布阵决策。
export function invest(game: Combat, plan: Strategy) {
  for (const [site, kind, grade = 1] of plan.purchases) {
    if (game.crystals.some((c) => c.site === site)) return
    let tower = game.towers.find((t) => t.site === site)
    if (!tower) {
      if (game.gold < TOWERS[kind].ranks[0].cost) return
      issue(game, { op: 'build', site, kind })
      tower = game.towers[game.towers.length - 1]
    }
    while (tower.grade < grade) {
      if (game.gold < TOWERS[kind].ranks[tower.grade].cost) return
      issue(game, { op: 'upgrade', site })
    }
  }
}

function crystalHp(game: Combat) {
  return game.crystals.reduce((sum, crystal) => sum + crystal.hp, 0)
}

function startWave(game: Combat) {
  return {
    wave: game.wave,
    start: game.tick,
    ticks: 0,
    breakTicks: 0,
    peakEnemies: 0,
    peakHp: 0,
    farthestPercent: 0,
    shots: 0,
    hits: 0,
    enemyDamage: 0,
    crystalDamage: 0,
    kills: 0,
    leaks: 0,
    gold: game.gold,
    hearts: game.hearts,
    earned: 0,
    cleared: 0,
  }
}

/** 用同一波内相同的时间段比较不同点灯时机。 */
export function simulate(
  level: Level,
  plan: Strategy,
  seed = 10086,
  window?: Pick<Light, 'wave' | 'offset'>,
) {
  const game: Combat = new Battle(level, seed)
  const lights: (Light & { tick: number; sites: number[] })[] = []
  const waves: ReturnType<typeof startWave>[] = []
  const shots = level.sites.map(() => 0)
  const sample = { ticks: 0, hits: 0, shots: 0, kills: 0, leaks: 0, enemyDamage: 0 }
  invest(game, plan)
  issue(game, { op: 'launch' })
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const wave = startWave(game)
    const before = { ...game.stats }
    const crystals = crystalHp(game)
    while (game.wave === wave.wave && (game.phase === 'active' || game.phase === 'break')) {
      const offset = game.tick - wave.start
      if (offset > HZ * 1800) throw new Error(`${plan.name} 第 ${wave.wave} 波模拟超过 30 分钟`)
      if (offset % HZ === 0 || (game.phase === 'break' && game.breakLeft === level.breakTicks)) {
        invest(game, plan)
        if (!game.focus && (plan.clear === 'early' || (plan.clear === 'break' && game.phase === 'break'))) {
          const target = game.crystals.find((c) => game.towers.some((tower) => inRange(tower, c)))
          if (target) issue(game, { op: 'focus', target: { type: 'crystal', site: target.site } })
        }
      }
      for (const light of plan.lights ?? []) {
        if (light.wave !== wave.wave || offset !== light.offset) continue
        const sites = game.links(light.site)
        issue(game, { op: 'light', site: light.site })
        lights.push({ ...light, tick: game.tick, sites })
      }
      if (game.phase === 'break') wave.breakTicks++
      else wave.ticks++
      const observing =
        window &&
        window.wave === wave.wave &&
        offset >= window.offset &&
        offset < window.offset + LIGHT.ticks
      const prev = observing && { ...game.stats, crystals: crystalHp(game) }
      game.step()
      if (prev) {
        sample.ticks++
        sample.hits += game.stats.hits - prev.hits
        sample.shots += game.stats.shots - prev.shots
        sample.kills += game.stats.kills - prev.kills
        sample.leaks += game.stats.leaks - prev.leaks
        sample.enemyDamage += game.stats.damage - prev.damage - (prev.crystals - crystalHp(game))
      }
      for (const event of game.drain()) {
        if (event.type === 'fire' && event.site !== undefined) shots[event.site]++
      }
      let hp = 0
      for (const enemy of game.enemies) {
        hp += enemy.hp
        const percent = (100 * enemy.distance) / (enemy.distance + enemy.remaining)
        wave.farthestPercent = Math.max(wave.farthestPercent, Math.floor(percent))
      }
      wave.peakEnemies = Math.max(wave.peakEnemies, game.enemies.length)
      wave.peakHp = Math.max(wave.peakHp, hp)
    }
    const crystalDamage = crystals - crystalHp(game)
    waves.push({
      ...wave,
      shots: game.stats.shots - before.shots,
      hits: game.stats.hits - before.hits,
      enemyDamage: game.stats.damage - before.damage - crystalDamage,
      crystalDamage,
      kills: game.stats.kills - before.kills,
      leaks: game.stats.leaks - before.leaks,
      farthestPercent: game.stats.leaks > before.leaks ? 100 : wave.farthestPercent,
      gold: game.gold,
      hearts: game.hearts,
      earned: game.stats.earned - before.earned,
      cleared: game.stats.cleared - before.cleared,
    })
  }
  const towers = game.towers.map(({ kind, site, grade, spent }) => ({
    site,
    kind,
    grade,
    spent,
    shots: shots[site],
  }))
  const enemyDamage = waves.reduce((sum, wave) => sum + wave.enemyDamage, 0)
  return {
    name: plan.name,
    level: level.id,
    seed,
    ticks: game.tick,
    phase: game.phase,
    stars: game.stars,
    hearts: game.hearts,
    gold: game.gold,
    spent: towers.reduce((sum, tower) => sum + tower.spent, 0),
    sparks: game.sparks,
    stats: game.stats,
    enemyDamage,
    towers,
    lights,
    waves,
    sample: window ? { ...window, ...sample } : undefined,
    record: game.record,
  }
}

const clear: Purchase[] = [
  [2, 'pod'],
  [3, 'pod'],
  [2, 'pod', 2],
  [0, 'pod'],
  [4, 'pod'],
  [3, 'pod', 2],
  [8, 'nut', 3],
  [2, 'pod', 3],
  [3, 'pod', 3],
  [9, 'bell', 2],
  [1, 'nut', 3],
  [4, 'pod', 2],
]
const mixed: Purchase[] = [
  [2, 'nut'],
  [3, 'pod'],
  [2, 'nut', 2],
  [0, 'pod'],
  [4, 'pod'],
  [3, 'pod', 3],
  [2, 'nut', 3],
  [8, 'bell', 2],
  [1, 'nut', 2],
  [9, 'pod', 3],
  [4, 'pod', 2],
]

export const meadowPlans: Strategy[] = [
  {
    name: '优先升级',
    purchases: [
      [2, 'pod', 3],
      [3, 'nut', 3],
      [1, 'nut', 3],
      [4, 'pod', 3],
    ],
  },
  {
    name: '优先扩建',
    purchases: [
      [2, 'pod'],
      [3, 'pod'],
      [1, 'nut'],
      [0, 'pod'],
      [4, 'pod'],
      [5, 'bell'],
      [6, 'nut'],
      [1, 'nut', 3],
      [2, 'pod', 3],
      [3, 'pod', 3],
      [4, 'pod', 2],
    ],
  },
  { name: '优先清障', purchases: clear, clear: 'early' },
  { name: '混合防御', purchases: mixed, clear: 'break' },
  ...(['pod', 'nut', 'bell'] as const).map(
    (kind): Strategy => ({
      name: `只建${TOWERS[kind].name}`,
      clear: 'early',
      purchases: [
        [2, kind],
        [3, kind],
        [2, kind, 2],
        [0, kind],
        [4, kind],
        [3, kind, 3],
        [2, kind, 3],
        [1, kind, 3],
        [8, kind, 3],
        [4, kind, 3],
        [0, kind, 3],
      ],
    }),
  ),
  { name: '开波后不操作', purchases: [] },
]

/** 第五波后停止投资，在固定的四塔阵容上只改变最后一次点灯指令。 */
export function compareLights(level: Level, seed = 10086) {
  const window = { wave: 10, offset: 11 * HZ }
  const purchases = mixed.slice(0, 6)
  const run = (name: string, site?: number, offset = window.offset) =>
    simulate(
      level,
      {
        name,
        purchases,
        clear: 'break',
        lights: site === undefined ? [] : [{ wave: window.wave, offset, site }],
      },
      seed,
      window,
    )
  return [run('保留萤火'), run('开波点前组', 2, 0), run('第十一秒点前组', 2), run('第十一秒点后组', 4)]
}

export function rangeReport(level: Level) {
  return level.sites.map((site, index) => ({
    site: index,
    crystal: Boolean(site.crystal),
    towers: level.available.map((kind) => ({
      kind,
      ranks: TOWERS[kind].ranks.map(({ range, cost, damage, interval }) => ({
        range,
        cost,
        singleTargetDps: (damage * HZ) / interval,
        paths: level.paths.map((path) => {
          const length = coverage(path, site, range)
          return {
            length,
            puffSeconds: length / ENEMIES.puff.speed,
            foxSeconds: length / ENEMIES.fox.speed,
          }
        }),
      })),
    })),
  }))
}

export function waveBudget(level: Level) {
  return level.waves.map(({ title, groups }, index) => {
    let enemies = 0
    let hp = 0
    let gold = 0
    let last = 0
    for (const group of groups) {
      const spec = ENEMIES[group.kind]
      enemies += group.count
      hp += group.count * Math.max(1, Math.round(spec.hp * level.hpScale))
      gold += group.count * spec.gold
      last = Math.max(last, group.at + (group.count - 1) * group.gap)
    }
    return { wave: index + 1, title, enemies, hp, gold, plannedLastSpawnTick: last }
  })
}
