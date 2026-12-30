// node --import tsx tools/chapter-study.ts
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import chapters from '../data/chapters.json'
import { version } from '../package.json'
import { lightTargets } from '../src/core/abilities'
import { Battle } from '../src/core/battle'
import { coveredByTower } from '../src/core/combat'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { type Command, type Enemy, type EnemyKind, HZ, type Level, type TowerKind } from '../src/core/types'
import { validateChapters } from '../src/core/validate'
import { campaign } from './campaign-plans'
import { invest, type Strategy, waveBudget } from './strategies'

setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL)
const seed = 10086
const leader = 'guo'
const chapter = chapters[0]
assert.deepEqual(validateChapters(chapters, LEVELS), [])
const levels = LEVELS.slice(0, chapter.stages.length)
assert(
  levels.every((level) => level.affinities),
  '十关均须采用地空和双抗规则',
)
const finale = levels.at(-1)
assert(finale?.id === 'sanctum')
const standard = campaign[finale.id][0].lights?.filter((light) => light.wave === finale.waves.length)
assert(standard?.length === 2)
const [early, late] = standard
// 胜局在直连的六秒结束前已结算。取满级逐光盏完整的四秒余光，两端都在战斗中。
const shotTicks = 4 * HZ
assert.equal(TOWERS.prism.ranks[2].relay, shotTicks)

function issue(game: Battle, command: Command) {
  const result = game.command(command)
  if (!result.ok)
    throw new Error(`${game.level.name} 第 ${game.tick} 步 ${JSON.stringify(command)}，${result.reason}`)
}

function beforeLastWave(game: Battle) {
  const { tick, gold, hearts, sparks, towers, stats, hero, record } = game
  return structuredClone({ tick, gold, hearts, sparks, towers, stats, hero, record })
}

// simulate 用纯塔局。这里按同一节奏投资和清障，让唐王郭按新局规则自动守灯。
function play(level: Level, lastLights?: Strategy['lights']) {
  const [plan] = campaign[level.id]
  const lights = plan.lights ?? []
  const commands = lastLights
    ? [...lights.filter((l) => l.wave < level.waves.length), ...lastLights]
    : lights
  const game = new Battle(level, seed, 'current', leader)
  const waves = waveBudget(level).map(({ wave, title, enemies, hp }, index) => {
    const { groups } = level.waves[index]
    const shield = groups.reduce((n, g) => n + g.count * (ENEMIES[g.kind].shield ?? 0), 0)
    const paths = [...new Set(groups.map((g) => g.path))].sort((a, b) => a - b)
    return { wave, title, paths, groups: groups.length, planned: enemies, hp, shield, buds: 0, peak: 0 }
  })
  const first = new Map<EnemyKind, { kind: EnemyKind; wave: number; offset: number; path: number }>()
  const lit = []
  const mothEvents = []
  const shots = level.sites.map(() => 0)
  const mothHits = level.sites.map(() => 0)
  let moth: Enemy | undefined
  let lastKill: EnemyKind | undefined
  let start: ReturnType<typeof beforeLastWave> | undefined
  invest(game, plan)
  issue(game, { op: 'launch' })
  while (game.phase !== 'won' && game.phase !== 'lost') {
    assert(game.tick < 1800 * HZ, `${level.name} 模拟超过 30 分钟`)
    const { wave, launchedAt, tick, phase } = game
    const offset = tick - launchedAt
    if (wave === level.waves.length && offset === 0) start = beforeLastWave(game)
    if (offset % HZ === 0 || (phase === 'break' && game.breakLeft === level.breakTicks)) {
      invest(game, plan)
      if (!game.focus && (plan.clear === 'early' || (plan.clear === 'break' && phase === 'break'))) {
        const crystal = game.crystals.find((c) => coveredByTower(game, c))
        if (crystal) issue(game, { op: 'focus', target: { type: 'crystal', site: crystal.site } })
      }
    }
    for (const light of commands) {
      if (light.wave !== wave || light.offset !== offset) continue
      const targets = lightTargets(game.towers, light.site, tick)
      const sites = targets.map(({ tower }) => tower.site)
      const relays = targets.flatMap(({ from, tower, until }) =>
        from ? [{ from: from.site, site: tower.site, ticks: until - tick }] : [],
      )
      issue(game, { op: 'light', site: light.site })
      lit.push({ ...light, tick, sites, relays, moth: moth && { x: moth.x, y: moth.y, hp: moth.hp } })
    }

    const hpBefore = moth?.hp
    game.step()
    const row = waves[wave - 1]
    row.peak = Math.max(row.peak, game.enemies.length)
    for (const enemy of game.enemies) {
      if (enemy.born !== game.tick) continue
      const { kind, path } = enemy
      if (!first.has(kind)) first.set(kind, { kind, wave, offset: game.tick - launchedAt, path })
      if (kind === 'moth') moth = enemy
    }
    const events = game.drain()
    for (const { type, x, y, enemy, enemyId, amount, site } of events) {
      if (type === 'kill') lastKill = enemy
      if (type === 'split') {
        assert(amount)
        row.buds += amount
      }
      // 出膛和落地分开记。蛾王在空中，地面炮弹即使在它脚下爆炸也不算命中。
      if (level === finale && start && offset >= late.offset && offset < late.offset + shotTicks) {
        if (type === 'fire') {
          assert(site !== undefined)
          shots[site]++
        }
        if (type === 'impact' && moth && enemyId === moth.id) {
          assert(site !== undefined)
          mothHits[site]++
        }
      }
      if (enemy !== 'moth' || (type !== 'boss' && type !== 'split' && type !== 'kill' && type !== 'leak'))
        continue
      assert(moth)
      if (type === 'split') {
        assert.equal(amount, 4)
        assert(hpBefore && hpBefore * 2 > moth.maxHp && moth.hp * 2 <= moth.maxHp)
        assert(events.some((e) => e.type === 'rage' && e.enemy === 'moth' && e.x === x && e.y === y))
      }
      // 取事件的坐标。step 返回时，仍存活的蛾王和援兵已向前走了一步。
      mothEvents.push({
        type,
        tick: game.tick,
        offset: game.tick - launchedAt,
        x,
        y,
        hpBefore,
        hp: moth.hp,
        amount,
      })
    }
  }
  assert(start)
  assert.equal(game.hero.casts, 0)
  assert.equal(game.hero.guard?.resting, false)
  assert.equal(lit.length, commands.length)
  const planned = waves.reduce((n, w) => n + w.planned, 0)
  const buds = waves.reduce((n, w) => n + w.buds, 0)
  assert.equal(game.stats.kills + game.stats.leaks + game.enemies.length, planned + buds)
  const { phase, tick, hearts, stars, sparks, stats, hero, record } = game
  return {
    waves,
    planned,
    buds,
    first: [...first.values()],
    lit,
    lastKill,
    mothEvents,
    shots,
    mothHits,
    start,
    phase,
    tick,
    hearts,
    stars,
    sparks,
    stats,
    hero,
    record,
  }
}

const seenTowers = new Set<TowerKind>()
const seenEnemies = new Set<EnemyKind>()
const main = levels.map((level) => play(level))
const stages = levels.map((level, index) => {
  const { id, name, theme, map, gold, sites, available } = level
  const { rank } = chapter.stages[index]
  const { waves, planned, buds, first, phase, stars, stats } = main[index]
  assert.equal(phase, 'won', `${name} 未通关，不能用不完整战斗统计首见`)
  assert.equal(stars, 3, `${name} 主案未满灯清晶`)
  const groups = level.waves.flatMap((w) => w.groups)
  const kinds = [...new Set(groups.map((g) => g.kind))]
  const plannedByKind = Object.fromEntries(
    kinds.map((kind) => {
      // 编队首只出场不受种子延迟。开波后第一步才执行 at=0 的出场计划。
      const wave = level.waves.findIndex((w) => w.groups.some((g) => g.kind === kind))
      const arrivals = level.waves[wave].groups.filter((g) => g.kind === kind)
      const seen = first.find((e) => e.kind === kind)
      assert(seen, `${name} 未观测到 ${kind}`)
      assert.equal(seen.wave, wave + 1)
      assert.equal(seen.offset, 1 + Math.min(...arrivals.map((g) => g.at)))
      const count = groups.filter((g) => g.kind === kind).reduce((n, g) => n + g.count, 0)
      return [kind, count]
    }),
  )
  const paths = level.paths.map(([entry], path) => ({
    path,
    entry,
    firstWave: waves.find((w) => w.paths.includes(path))?.wave,
    planned: groups.filter((g) => g.path === path).reduce((n, g) => n + g.count, 0),
  }))
  const gates = new Set(paths.filter((p) => p.planned).map(({ entry }) => `${entry.x},${entry.y}`))
  const newTowers = available.filter((kind) => !seenTowers.has(kind))
  const newEnemies = first.filter((e) => !seenEnemies.has(e.kind))
  for (const kind of available) seenTowers.add(kind)
  for (const { kind } of first) seenEnemies.add(kind)
  return {
    order: index + 1,
    id,
    name,
    theme,
    map,
    rank,
    paths,
    gates: gates.size,
    gold,
    sites: sites.length,
    crystals: sites.filter((s) => s.crystal).length,
    available,
    newTowers,
    groups: groups.length,
    planned,
    plannedByKind,
    waves,
    first,
    newEnemies,
    buds,
    stars,
    kills: stats.kills,
    leaks: stats.leaks,
  }
})

const total = {
  maps: new Set(stages.map((s) => s.map)).size,
  paths: stages.reduce((n, s) => n + s.paths.length, 0),
  gates: stages.reduce((n, s) => n + s.gates, 0),
  waves: stages.reduce((n, s) => n + s.waves.length, 0),
  groups: stages.reduce((n, s) => n + s.groups, 0),
  planned: stages.reduce((n, s) => n + s.planned, 0),
  buds: stages.reduce((n, s) => n + s.buds, 0),
  towers: seenTowers.size,
  plannedKinds: new Set(stages.flatMap((s) => Object.keys(s.plannedByKind))).size,
  observedKinds: seenEnemies.size,
}

const reference = main[main.length - 1]
const trials = [
  { name: '末波不点灯', run: play(finale, []) },
  { name: '提前点一次', run: play(finale, [{ ...late, offset: early.offset }]) },
  { name: '延后点一次', run: play(finale, [late]) },
  { name: '主案双灯', run: reference },
].map(({ name, run }) => {
  const { start, lit, mothEvents, shots, phase, stars, hearts, sparks, tick, hero, record } = run
  assert.deepEqual(start, reference.start, `${name} 前九波不一致`)
  const lastRecord = record.slice(start.record.length)
  assert(lastRecord.every(({ command }) => command.op === 'light'))
  assert.deepEqual(
    mothEvents.map((e) => e.type),
    ['boss', 'split', phase === 'won' ? 'kill' : 'leak'],
  )
  assert(tick >= start.tick + late.offset + shotTicks)
  return {
    name,
    lights: lit.filter((l) => l.wave === finale.waves.length),
    mothEvents,
    lastKill: run.lastKill,
    shots,
    mothHits: run.mothHits,
    phase,
    stars,
    hearts,
    sparks,
    tick,
    guardShots: hero.guard?.shots,
    record: lastRecord,
  }
})
assert.deepEqual(trials[1].lights[0].sites, trials[2].lights[0].sites)
assert.deepEqual(trials[1].lights[0].relays, trials[2].lights[0].relays)
assert.deepEqual(trials[2].lights[0].relays, [{ from: 4, site: 9, ticks: shotTicks }])
// 单灯两组都点同一座地面炮。只统计本次受光的四座塔，落点炮本身不能打中飞行的蛾王。
assert.deepEqual(
  [trials[1], trials[2]].map(({ lights: [lamp], mothHits }) => {
    assert.equal(mothHits[lamp.site], 0)
    return lamp.sites.reduce((sum, site) => sum + mothHits[site], 0)
  }),
  [6, 33],
)
assert.deepEqual(
  trials.map((trial) => trial.stars),
  [0, 0, 3, 3],
)

const output = 'test-results/chapter-study'
const study = {
  version,
  node: process.version,
  seed,
  leader,
  hz: HZ,
  chapter: chapter.name,
  total,
  stages,
  finale: {
    plan: campaign[finale.id][0].name,
    start: reference.start,
    shotWindow: [late.offset + 1, late.offset + shotTicks],
    trials,
  },
}
mkdirSync(output, { recursive: true })
writeFileSync(`${output}/study.json`, `${JSON.stringify(study, null, 2)}\n`)
console.table(
  stages.map((s) => ({
    关卡: s.name,
    地图: s.map,
    路线: s.paths.length,
    入口: s.gates,
    波: s.waves.length,
    预置: s.planned,
    敌种: Object.keys(s.plannedByKind).length,
    另生: s.buds,
    新塔: s.newTowers.map((kind) => TOWERS[kind].name).join('、'),
    新敌及波次: s.newEnemies.map(({ kind, wave }) => `${ENEMIES[kind].name}(${wave})`).join('、'),
  })),
)
console.table(
  trials.map(({ name, lights, mothEvents, phase, stars, hearts, tick }) => {
    const [, split, end] = mothEvents
    return {
      末波: name,
      点灯步及塔位: lights.map((l) => `${l.offset}→${l.site}`).join('、'),
      召援步: split.tick,
      波内步: split.offset,
      坐标: `${split.x.toFixed(2)}, ${split.y.toFixed(2)}`,
      蛾王余血: end.hp,
      结局: phase,
      星: stars,
      灯火: hearts,
      结算步: tick,
    }
  }),
)
console.log(
  `${chapter.name} 共 ${total.waves} 波，预置 ${total.planned} 只，主案另生 ${total.buds} 只。详见 ${output}/study.json`,
)
