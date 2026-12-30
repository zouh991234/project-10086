// node --import tsx tools/rush-study.ts [--json]
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { version } from '../package.json'
import { evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { TOWERS } from '../src/core/content'
import { type Command, HZ, type Level } from '../src/core/types'
import { levels, pressurePlan, routes, seeds } from './pressure'
import { type Strategy, simulate } from './strategies'

// 固定首轮 pressure 四种子均能过关的购买笔数，另一组持续投资。调参后仍比较相同阵容。
const low: Record<string, number> = { meadow: 8, mill: 7, grotto: 8, marsh: 16 }
const risk: Record<string, number> = { mill: 7, marsh: 5 }
const lightSeconds = [0, 4, 8]

function issue(game: Battle, command: Command) {
  const result = game.command(command)
  if (!result.ok) throw new Error(`${game.level.name} / ${game.seed} 第 ${game.tick} 步，${result.reason}`)
}

function outcome(game: Battle) {
  const { tick, phase, wave, lastRush, hearts, stars, gold, sparks, stats } = game
  const spent = game.towers.reduce((total, tower) => total + tower.spent, 0)
  assert.equal(game.level.gold + stats.earned, spent + gold)
  const medals = evaluateAchievements({}, game)
  if (lastRush) assert.equal(medals[`prism-${game.level.id}`] ?? 0, 0)
  return { tick, phase, wave, lastRush, hearts, stars, gold, spent, sparks, stats, medals }
}

// 复演只接收初始关卡、种子和原始指令。逐波开场步号与终局奖章均需一致。
function verify(game: Battle, starts: number[]) {
  const replay = new Battle(game.level, game.seed)
  const waves = []
  let cursor = 0
  for (let tick = 0; tick < game.tick; tick++) {
    while (game.record[cursor]?.tick === tick) issue(replay, game.record[cursor++].command)
    if (replay.launchedAt === tick) waves.push(tick)
    replay.step()
    replay.drain()
  }
  assert.deepEqual(waves, starts)
  assert.deepEqual(replay.record, game.record)
  assert.deepEqual(outcome(replay), outcome(game))
}

// 数字表示只在该波提前迎战。所有加快节奏的组都在蜜晶全清后才跳过波间。
function run(
  level: Level,
  plan: Strategy,
  seed: number,
  pace: 'wait' | 'skip' | 'rush' | number,
  lamp?: number,
) {
  const game = new Battle(level, seed)
  const starts: number[] = []
  const joins = []
  let bought = 0
  let split = 0
  // 在每次合波前与终局核账。此组即使提前落败，末次进攻的编队也已全部出场。
  function checkEnemies() {
    const planned = level.waves
      .slice(0, game.wave)
      .reduce((sum, w) => sum + w.groups.reduce((n, g) => n + g.count, 0), 0)
    assert.equal(game.stats.kills + game.stats.leaks + game.enemies.length, planned + split)
  }
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const offset = game.tick - game.launchedAt
    if (
      game.phase === 'ready' ||
      offset % HZ === 0 ||
      (game.phase === 'break' && game.breakLeft === level.breakTicks)
    ) {
      // pressurePlan 的每一项只建造或升级一次，按原顺序存够下一笔钱。
      while (bought < plan.purchases.length) {
        const [site, kind, grade = 1] = plan.purchases[bought]
        if (game.crystals.some((c) => c.site === site) || game.gold < TOWERS[kind].ranks[grade - 1].cost)
          break
        issue(game, grade === 1 ? { op: 'build', site, kind } : { op: 'upgrade', site })
        bought++
      }
      if (game.phase === 'ready') {
        issue(game, { op: 'launch' })
        continue
      }
      if (!game.focus && (plan.clear === 'early' || game.phase === 'break')) {
        const target = game.crystals.find((c) => game.towers.some((t) => inRange(t, c)))
        if (target) issue(game, { op: 'focus', target: { type: 'crystal', site: target.site } })
      }
    }
    if (game.phase === 'break' && pace !== 'wait' && game.stats.clearWave) {
      issue(game, { op: 'launch' })
      continue
    }
    if (game.canRush && (pace === 'rush' || pace === game.wave)) {
      const { tick, wave } = game
      assert(
        game.stats.clearWave && game.enemies.length && game.lastRush !== wave && wave < level.waves.length,
      )
      checkEnemies()
      const carry = () => [
        game.enemies,
        game.shots,
        game.towers,
        game.focus,
        game.gold,
        game.sparks,
        game.hero,
      ]
      const before = structuredClone(carry())
      joins.push({ tick, from: wave, live: game.enemies.length, shots: game.shots.length })
      issue(game, { op: 'rush' })
      assert.deepEqual(carry(), before)
      assert.equal(game.lastRush, wave + 1)
      assert.equal(game.canRush, false)
      continue
    }
    if (typeof pace === 'number' && lamp !== undefined && game.wave === pace + 1 && offset === lamp * HZ) {
      issue(game, { op: 'light', site: 2 })
    }
    if (!offset) starts.push(game.tick)
    game.step()
    for (const e of game.drain()) if (e.type === 'split') split += e.amount ?? 0
  }
  if (typeof pace === 'number') assert.equal(joins.length, 1)
  if (pace === 'rush') assert(joins.length > 0)
  assert.equal(game.stats.lights, Number(lamp !== undefined))
  assert.equal(starts.length, game.wave)
  checkEnemies()
  verify(game, starts)
  return { ...outcome(game), starts, joins, record: game.record }
}

function compare(level: Level, route: (typeof routes)[number], seed: number, budget: 'low' | 'full') {
  const plan = pressurePlan(level, route)
  if (budget === 'low') plan.purchases = plan.purchases.slice(0, low[level.id])
  const wait = run(level, plan, seed, 'wait')
  const old = simulate(level, plan, seed)
  assert.deepEqual(wait.record, old.record)
  assert.deepEqual(
    [wait.tick, wait.hearts, wait.gold, wait.stars],
    [old.ticks, old.hearts, old.gold, old.stars],
  )
  const skip = run(level, plan, seed, 'skip')
  const rush = run(level, plan, seed, 'rush')
  const from = risk[level.id]
  const single = from ? run(level, plan, seed, from) : undefined
  const light = []
  if (single && route === '主动清晶' && budget === 'low') {
    for (const seconds of lightSeconds) {
      const lit = run(level, plan, seed, from, seconds)
      assert.deepEqual(lit.joins, single.joins)
      const other = lit.record.filter((r) => r.command.op !== 'light')
      const sameTicks = isDeepStrictEqual(other, single.record)
      if (level.id === 'mill') assert(sameTicks)
      light.push({ seconds, sameTicks, ...lit })
    }
  }
  return { id: level.id, route, seed, budget, wait, skip, rush, from, single, light }
}

if (import.meta.main) {
  const cases = levels.flatMap((level) =>
    routes.flatMap((route) =>
      seeds.flatMap((seed) =>
        (['low', 'full'] as const).map((budget) => compare(level, route, seed, budget)),
      ),
    ),
  )
  const summary = ['all', ...levels.map((l) => l.id)].flatMap((id) => {
    const selected = cases.filter((c) => id === 'all' || c.id === id)
    return (['wait', 'skip', 'rush', 'single'] as const).flatMap((key) => {
      if (key === 'single' && !risk[id]) return []
      const matches = selected.flatMap((c) => {
        const sample = c[key]
        return sample ? [{ wait: c.wait, skip: c.skip, sample }] : []
      })
      const wins = matches.filter(({ sample }) => sample.hearts)
      const saved = (base: 'wait' | 'skip') => {
        const paired = wins.filter((c) => c[base].hearts)
        const ticks = paired.reduce((sum, c) => sum + c[base].tick - c.sample.tick, 0)
        return paired.length ? Number((ticks / paired.length / HZ).toFixed(1)) : null
      }
      return [
        {
          id,
          pace: key === 'single' ? `${risk[id]}→${risk[id] + 1}` : key,
          cases: matches.length,
          wins: wins.length,
          perfect: wins.filter((c) => c.sample.stars === 3).length,
          vsWaitSec: saved('wait'),
          vsSkipSec: saved('skip'),
          worse: matches.filter((c) => c.sample.hearts < c.skip.hearts).length,
          better: matches.filter((c) => c.sample.hearts > c.skip.hearts).length,
        },
      ]
    })
  })
  const replayed = cases.reduce((n, c) => n + 3 + Number(!!c.single) + c.light.length, 0)
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ version, hz: HZ, seeds, low, replayed, summary, cases }))
  } else {
    console.log(
      `v${version} · ${seeds.join('/')} · wait 等波间，skip 全清后跳波间，rush 在此基础上能合就合，箭头仅合指定一波。`,
    )
    console.log(
      `${replayed} 局复演一致。省时只计双方均胜的模拟秒，worse / better 与跳波间相比多掉灯 / 少掉灯。`,
    )
    console.table(summary.filter((r) => r.id === 'all' || (r.pace !== 'skip' && r.pace !== 'wait')))
    console.log('主动清晶低投入，单次合波后给 3 号塔点灯。终局灯火按种子排列，环池后续购买时刻可能改变。')
    for (const id of Object.keys(risk)) {
      const selected = cases.filter((c) => c.id === id && c.light.length)
      console.log(
        id,
        '不点',
        selected.map((c) => c.single?.hearts).join('/'),
        ...lightSeconds.map((s, i) => `${s} 秒 ${selected.map((c) => c.light[i].hearts).join('/')}`),
      )
    }
  }
}
