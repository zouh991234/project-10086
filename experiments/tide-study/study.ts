// node --import tsx experiments/tide-study/study.ts
// --details 附逐局路口、火力、金币和守灯记录。--sweep 只查前两场各自不利桥路的全部合法出招序列。
import assert from 'node:assert/strict'
import { inRange } from '../../src/core/combat'
import { distance, Path } from '../../src/core/path'
import { type EnemyKind, HZ } from '../../src/core/types'
import { type Choice, createTrial, defaultChoice, replay, routes } from './model'

const seeds = [10086, 1, 42, 2026]
const introductory = ['surge', 'escort'] as const
const presets = ['battery', 'watch'] as const
const heroes = ['guo', 'wei'] as const
const fork = distance(routes[0][0], routes[0][1])
const lastStretch = distance(routes[0][routes[0].length - 2], routes[0][routes[0].length - 1])

function observe(choice: Choice, resting: boolean) {
  const trial = createTrial(choice)
  const { battle } = trial
  if (resting) assert.ok(battle.command({ op: 'guard', resting: true }).ok)
  assert.ok(trial.launch().ok)
  const atFork: Partial<Record<EnemyKind, number>> = {}
  const atMouth: Partial<Record<EnemyKind, number>> = {}
  let crossfireTicks = 0
  while (battle.phase === 'active') {
    trial.step()
    // 记录每种小兽第一次抵达路口的步号。被提前拦下的种类不算抵达。
    for (const enemy of battle.enemies) {
      if (enemy.distance >= fork) atFork[enemy.kind] ??= battle.tick
      if (enemy.remaining <= lastStretch) atMouth[enemy.kind] ??= battle.tick
    }
    // 移动后，至少一只存活小兽同时在两座以上塔的射程内。有重叠的同一步只计一次。
    if (
      battle.enemies.some((enemy) => battle.towers.filter((tower) => inRange(tower, enemy)).length >= 2)
    ) {
      crossfireTicks++
    }
  }
  const result = trial.report()
  assert.equal(
    result.entered.reduce((sum, n) => sum + n),
    result.kills + result.leaks + result.onRoad,
  )
  assert.equal(
    result.leaked.reduce((sum, n) => sum + n),
    result.leaks,
  )
  assert.ok(result.tick >= 15 * HZ && result.tick <= 38 * HZ)
  return { ...choice, resting, ...result, atFork, atMouth, crossfireTicks }
}

function compareBridges(scenarios: readonly Choice['scenario'][]) {
  const samples = []
  for (const scenario of scenarios) {
    for (const preset of presets) {
      for (const seed of seeds) {
        // 纯塔只跑一次。两位英雄的对照均保留自动守灯，不按大招。
        for (const mode of ['rest', ...heroes] as const) {
          const hero = mode === 'rest' ? 'guo' : mode
          const common = { scenario, preset, seed, hero }
          const short = observe({ ...common, bridge: 'short' }, mode === 'rest')
          const long = observe({ ...common, bridge: 'long' }, mode === 'rest')
          assert.equal(short.hearts, scenario !== 'escort' && preset === 'battery' ? 5 : 0)
          assert.equal(long.hearts, scenario !== 'surge' && preset === 'watch' ? 5 : 0)
          samples.push(short, long)
        }
      }
    }
  }
  return samples
}

// 每一对只改手动出招时间，使用可从战斗计时读到的整秒。
const timingCases = [
  { scenario: 'surge', bridge: 'short', preset: 'watch', hero: 'guo', win: 2, lose: 8 },
  { scenario: 'surge', bridge: 'short', preset: 'watch', hero: 'wei', win: 1, lose: 8 },
  { scenario: 'escort', bridge: 'long', preset: 'battery', hero: 'guo', win: 15, lose: 5 },
  { scenario: 'escort', bridge: 'long', preset: 'battery', hero: 'wei', win: 5, lose: 15 },
] as const

type Timing = Omit<Choice, 'seed'> & { win: number; lose: number }

function compareTimings(cases: readonly Timing[]) {
  const pairs = []
  for (const { win, lose, ...setup } of cases) {
    for (const seed of seeds) {
      const choice = { ...setup, seed }
      const saved = replay(choice, [win * HZ])
      const lost = replay(choice, [lose * HZ])
      assert.equal(saved.phase, 'won')
      assert.equal(lost.phase, 'lost')
      pairs.push({ ...choice, saved, lost })
    }
  }
  return pairs
}

// 两岸急件不设劣势桥。反过来验证两种错开的阵型都有一段连续可用的大招时间。
const relayCases = [
  { scenario: 'relay', bridge: 'short', preset: 'watch', hero: 'guo', win: 5, lose: 8 },
  { scenario: 'relay', bridge: 'long', preset: 'battery', hero: 'wei', win: 8, lose: 5 },
] as const

function verifyWindow({ win: _win, lose: _lose, ...setup }: Timing, firstTick: number, lastTick: number) {
  let full = 0
  for (const seed of seeds) {
    for (let tick = firstTick; tick <= lastTick; tick++) {
      const result = replay({ ...setup, seed }, [tick])
      assert.equal(result.hearts, 5)
      full++
    }
  }
  return { ...setup, firstTick, lastTick, ticksPerSeed: lastTick - firstTick + 1, full }
}

/** 从已成功释放的大招序列复演，在每一个可出招步分出一局。自然结束即代表此后不出招。
 * 每种成功出招序列只统计一次。暂停、倍速、空场或冷却期的无效输入不会产生新局面。
 */
function sweep(choice: Choice, counts: number[], casts: number[] = []) {
  const trial = createTrial(choice)
  const { battle } = trial
  assert.ok(trial.launch().ok)
  let next = 0
  while (battle.phase === 'active') {
    if (battle.tick === casts[next]) {
      assert.ok(trial.cast().ok)
      next++
    } else if (next === casts.length && battle.enemies.length && battle.tick >= battle.hero.readyAt) {
      sweep(choice, counts, [...casts, battle.tick])
    }
    trial.step()
  }
  assert.equal(next, casts.length)
  if (battle.phase !== 'lost') {
    throw new Error(`发现另一座桥也可守住 ${JSON.stringify({ choice, casts, result: trial.report() })}`)
  }
  counts[next] = (counts[next] ?? 0) + 1
}

function sweepOtherBridges() {
  const results = []
  for (const scenario of introductory) {
    const bridge = scenario === 'surge' ? 'long' : 'short'
    const byCastCount: number[] = []
    for (const preset of presets) {
      for (const hero of heroes) {
        for (const seed of seeds) sweep({ scenario, bridge, preset, hero, seed }, byCastCount)
      }
    }
    results.push({ scenario, bridge, byCastCount, runs: byCastCount.reduce((a, b) => a + b), wins: 0 })
  }
  return results
}

function summarize(baseline: ReturnType<typeof compareBridges>) {
  const sample = baseline.filter(
    ({ seed, resting, hero }) => seed === defaultChoice.seed && !resting && hero === 'guo',
  )
  const ticks = baseline.map(({ tick }) => tick)
  return {
    description: '同种子同阵只换桥。每对分别测纯塔、唐王郭普攻、摸鱼伟普攻，不按大招。',
    pairs: baseline.length / 2,
    runs: baseline.length,
    changed: baseline.filter((run, i) => i % 2 === 0 && run.phase !== baseline[i + 1].phase).length,
    tickRange: [Math.min(...ticks), Math.max(...ticks)],
    sample: sample.map(
      ({ scenario, bridge, preset, tick, hearts, entered, leaked, kills, guardDamage }) => ({
        scenario,
        bridge,
        preset,
        tick,
        hearts,
        entered,
        leaked,
        kills,
        guardDamage,
      }),
    ),
  }
}

const baseline = compareBridges(introductory)
const timings = compareTimings(timingCases)
const relay = compareBridges(['relay'])
const relayTimings = compareTimings(relayCases)
const heroSwaps = relayTimings
  .filter(({ bridge }) => bridge === 'long')
  .map(({ seed, saved }) => {
    const guo = replay(
      { scenario: 'relay', bridge: 'long', preset: 'battery', hero: 'guo', seed },
      saved.casts,
    )
    assert.equal(guo.phase, 'lost')
    return { seed, casts: saved.casts, wei: saved.hearts, guo: guo.hearts }
  })
const result = {
  scope: '潮汐邮港试航。固定种子、两套二级塔阵、5 灯。无画面模拟，不能据此推断玩家胜率。',
  seeds,
  hz: HZ,
  pathLengths: routes.map((points) => Number(new Path(points).length.toFixed(2))),
  baseline: summarize(baseline),
  timing: { description: '每局只出招一次，时间单位为秒。', pairs: timings.length, cases: timingCases },
  relay: {
    description:
      '两岸急件单独统计。两桥均有纯塔解。时间区间含首尾步，每局出招一次，与时机、换人对照有重叠。',
    baseline: summarize(relay),
    timing: { pairs: relayTimings.length, cases: relayCases },
    heroSwaps,
    windows: [verifyWindow(relayCases[0], 26, 144), verifyWindow(relayCases[1], 215, 261)],
  },
  sweep: process.argv.includes('--sweep')
    ? {
        description:
          '仅两场各自不利的桥。两阵、两位出战英雄逐步枚举，按成功施放次数从 0 次起计数，含不出招，与上表有重合。',
        results: sweepOtherBridges(),
      }
    : undefined,
  details: process.argv.includes('--details') ? { baseline, timings, relay, relayTimings } : undefined,
}
console.log(JSON.stringify(result, null, 2))
