// node --import tsx tools/hive-study.ts [--json]
import assert from 'node:assert/strict'
import { constants, setPriority } from 'node:os'
import { version } from '../package.json'
import { Battle } from '../src/core/battle'
import { coveredByTower, inRange } from '../src/core/combat'
import { LEVELS } from '../src/core/content'
import { HZ, LIGHT } from '../src/core/types'
import { campaign } from './campaign-plans'
import { seeds } from './pressure'
import { invest, type Strategy } from './strategies'

setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL)
const level = LEVELS[3]
assert(level.id === 'hive' && level.waves.length === 8 && level.affinities)
const leader = 'guo'
const [main] = campaign.hive

function waveStart({ tick, gold, hearts, sparks, enemies, towers }: Battle) {
  assert.equal(
    towers.reduce((total, t) => total + t.spent, 0),
    670,
  )
  return { tick, gold, hearts, sparks, live: enemies.length, towers: structuredClone(towers) }
}

function light(game: Battle) {
  const { tick, launchedAt, enemies } = game
  const turtle = enemies.find((e) => e.kind === 'turtle' && e.born === launchedAt + 1)
  const sites = game.links(4)
  assert.deepEqual(sites, [4, 8])
  const guns = game.towers
    .filter((t) => sites.includes(t.site))
    .map((t) => ({
      site: t.site,
      targets: enemies.filter((e) => inRange(t, e, game.level.affinities)).length,
      shots: 0,
    }))
  assert(game.command({ op: 'light', site: 4 }).ok)
  return {
    tick,
    offset: tick - launchedAt,
    live: enemies.length,
    firstTurtle: turtle && { x: turtle.x, y: turtle.y },
    guns,
  }
}

// 沿用主案前五笔。第二座炮可放在刚清出来的 9 号木台，或沿用主案的 4 号木台。
function play(seed: number, rush: boolean, offset?: number, site = 8) {
  const game = new Battle(level, seed, 'current', leader)
  const plan: Strategy = { name: main.name, purchases: [...main.purchases.slice(0, 5), [site, 'nut']] }
  invest(game, plan)
  assert(game.command({ op: 'launch' }).ok)
  let start: ReturnType<typeof waveStart> | undefined
  let lamp: ReturnType<typeof light> | undefined
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const { wave, tick, phase, launchedAt } = game
    if (game.towers.length < 4 && ((tick - launchedAt) % HZ === 0 || game.breakLeft === level.breakTicks)) {
      invest(game, plan)
      if (phase === 'break' && !game.focus) {
        const crystal = game.crystals.find((c) => coveredByTower(game, c))
        if (crystal)
          assert(game.command({ op: 'focus', target: { type: 'crystal', site: crystal.site } }).ok)
      }
    }
    if (rush && wave === 7 && game.canRush) {
      assert(game.command({ op: 'rush' }).ok)
      continue
    }
    if (wave === 8 && tick === launchedAt) start = waveStart(game)
    if (wave === 8 && tick - launchedAt === offset) lamp = light(game)
    game.step()
    const events = game.drain()
    if (lamp && tick < lamp.tick + LIGHT.ticks) {
      for (const e of events) {
        if (e.type !== 'fire') continue
        const gun = lamp.guns.find((g) => g.site === e.site)
        if (gun) gun.shots++
      }
    }
  }
  const { tick, record, stats, stars, hearts, hero } = game
  assert(start && start.hearts === 10 && start.sparks === 4)
  assert.equal(game.lastRush, rush ? 8 : 0)
  assert.equal(stats.lights, Number(offset !== undefined))
  assert(hero.guard?.leader === leader && !hero.guard.resting)
  assert.equal(hero.casts, 0)
  return { start, lamp, tick, hearts, stars, stats, guard: hero.guard, record }
}

const cases = seeds.map((seed) => {
  const normal = play(seed, false)
  const merged = play(seed, true)
  const early = play(seed, true, 10 * HZ)
  const late = play(seed, true, 20 * HZ)
  const alternate = play(seed, false, undefined, 3)
  assert.deepEqual(merged.record.slice(0, -1), normal.record)
  assert.deepEqual(alternate.record.slice(0, -1), normal.record.slice(0, -1))
  assert.deepEqual([normal.stars, early.stars, late.stars, alternate.stars], [3, 0, 3, 3])
  // 第 8 波开场为第 0 步。逐步检查，不把整秒采样间的空隙算作可用时机。
  const scan = []
  for (let offset = 16 * HZ; offset <= 27 * HZ; offset++) {
    const trial = offset === 20 * HZ ? late : play(seed, true, offset)
    assert.deepEqual(trial.record.slice(0, -1), merged.record)
    scan.push({ offset, hearts: trial.hearts, stars: trial.stars })
  }
  assert.deepEqual(early.record.slice(0, -1), merged.record)
  assert.deepEqual(early.start, late.start)
  return { seed, normal, merged, early, late, alternate, scan }
})

const all = cases[0].scan.filter((_, i) => cases.every((c) => c.scan[i].stars === 3))
assert.deepEqual(
  cases.map((c) => c.merged.hearts),
  [0, 0, 3, 0],
)
const example = cases.find((c) => c.seed === 10086)
assert(example?.early.lamp && example.late.lamp)
assert.deepEqual([example.merged.start.tick, example.merged.start.live], [6298, 26])
assert.deepEqual(example.early.lamp.guns, [
  { site: 4, targets: 10, shots: 10 },
  { site: 8, targets: 0, shots: 2 },
])
assert.deepEqual(example.late.lamp.guns, [
  { site: 4, targets: 25, shots: 10 },
  { site: 8, targets: 4, shots: 10 },
])
const windows: number[][] = []
for (const { offset } of all) {
  const last = windows.at(-1)
  if (last && last[1] === offset - 1) last[1] = offset
  else windows.push([offset, offset])
}
assert.deepEqual(
  windows.find(([start, end]) => start <= 20 * HZ && end >= 20 * HZ),
  [538, 803],
)
if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify({ version, level: level.id, leader, rules: 'current', hz: HZ, windows, cases }),
  )
} else {
  console.table(
    cases.map(({ seed, normal, merged, early, late, alternate }) => ({
      种子: seed,
      分波: normal.hearts,
      合波: merged.hearts,
      十秒: early.hearts,
      二十秒: late.hearts,
      换位分波: alternate.hearts,
    })),
  )
  console.log('第 8 波第 16–27 秒内，四种子同时三星的步号区间（含首尾）', windows)
}
