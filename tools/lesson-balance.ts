import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { version } from '../package.json'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { LEVELS, TOWERS } from '../src/core/content'
import { type Command, HZ, type Level, LIGHT } from '../src/core/types'

const seeds = [10086, 1, 7, 42]
const site = 2
const crystal = 8
type Plan = {
  name: string
  kind: 'pod' | 'nut' | 'bell'
  upgrade?: boolean
  addPod?: number
}
const opening: Plan = { name: '二级豆荚', kind: 'pod', upgrade: true }
const plans: Plan[] = [
  opening,
  { name: '一级豆荚', kind: 'pod' },
  { name: '一级爆栗', kind: 'nut' },
  { name: '一级霜铃', kind: 'bell' },
  { name: '一级豆荚，破晶处补豆荚', kind: 'pod', addPod: crystal },
  { name: '一级霜铃，破晶处补豆荚', kind: 'bell', addPod: crystal },
  { name: '一级霜铃，后弯补豆荚', kind: 'bell', addPod: 3 },
]

function issue(game: Battle, command: Command) {
  const result = game.command(command)
  if (!result.ok) {
    throw new Error(`种子 ${game.seed} 第 ${game.tick} 步 ${JSON.stringify(command)}，${result.reason}`)
  }
}

// 只按成功指令重新走完首波，连同塔的冷却、飞弹、剩余灯火和金币一起核对。
function checkReplay(game: Battle) {
  const replay = new Battle(game.level, game.seed)
  let cursor = 0
  while (replay.tick < game.tick) {
    while (game.record[cursor]?.tick === replay.tick) issue(replay, game.record[cursor++].command)
    const before = replay.tick
    replay.step()
    replay.drain()
    assert.equal(replay.tick, before + 1)
  }
  assert.equal(cursor, game.record.length)
  assert.deepEqual(replay, game, `种子 ${game.seed} 首波复演不一致`)
}

function run(level: Level, seed: number, plan: Plan, action: 'light' | 'save' | 'skip') {
  const game = new Battle(level, seed)
  issue(game, { op: 'build', site, kind: plan.kind })
  const afterBuild = game.gold
  if (plan.upgrade) issue(game, { op: 'upgrade', site })
  const afterSetup = game.gold
  const tower = game.towers[0]
  const reachable = game.crystals.filter((c) => inRange(tower, c)).map((c) => c.site)
  if (action !== 'skip') issue(game, { op: 'focus', target: { type: 'crystal', site: crystal } })
  issue(game, { op: 'launch' })

  let contact: number | undefined
  let clear: { tick: number; gold: number; sparks: number; reward: number } | undefined
  const fire: { tick: number; site: number }[] = []
  const kills: number[] = []
  const leaks: number[] = []
  let links: number[] = []
  while (game.phase === 'active') {
    assert(game.tick < 1800 * HZ, '首波模拟超过 30 分钟')
    game.step()
    const tick = game.tick
    if (contact === undefined && game.enemies.some((enemy) => inRange(tower, enemy, level.affinities))) {
      contact = tick
    }
    for (const event of game.drain()) {
      if (event.type === 'fire') {
        assert(event.site !== undefined)
        fire.push({ tick, site: event.site })
      }
      if (event.type === 'kill') kills.push(tick)
      if (event.type === 'leak') leaks.push(tick)
      if (event.type === 'clear') {
        assert.equal(event.site, crystal)
        assert(event.amount !== undefined)
        clear = { tick, gold: game.gold, sparks: game.sparks, reward: event.amount }
      }
    }
    if (clear?.tick === tick) {
      if (plan.addPod !== undefined) issue(game, { op: 'build', kind: 'pod', site: plan.addPod })
      if (action === 'light') {
        links = game.links(site)
        issue(game, { op: 'light', site })
        for (const id of links) {
          assert.equal(game.towers.find((t) => t.site === id)?.litUntil, tick + LIGHT.ticks)
        }
      }
    }
  }
  assert.equal(Boolean(clear), action !== 'skip')
  assert.equal(game.stats.lights, Number(action === 'light'))
  assert.equal(game.sparks, game.stats.cleared - game.stats.lights)
  assert.equal(fire.length, game.stats.shots)
  assert.equal(kills.length, game.stats.kills)
  assert.equal(leaks.length, game.stats.leaks)
  checkReplay(game)

  // 破晶当步已经开过火。两组从下一步开始数，只统计首波。
  const start = clear?.tick ?? 0
  const end = Math.min(game.tick, start + LIGHT.ticks)
  const shots = fire.filter((shot) => shot.tick > start && shot.tick <= end)
  const firstThree = shots
    .filter((shot) => shot.site === site)
    .slice(0, 3)
    .map((shot) => shot.tick)
  const sample = clear && {
    start,
    end,
    shots: shots.length,
    kills: kills.filter((tick) => tick > start && tick <= end).length,
    firstThree,
    gaps: firstThree.slice(1).map((tick, i) => tick - firstThree[i]),
  }
  const { tick, phase, hearts, gold, sparks, stats, record } = game
  return {
    action,
    afterBuild,
    afterSetup,
    reachable,
    contact,
    clear,
    links,
    sample,
    fire,
    kills,
    leaks,
    tick,
    phase,
    hearts,
    gold,
    sparks,
    stats,
    record,
  }
}

if (import.meta.main) {
  const level = LEVELS.find((entry) => entry.id === 'meadow')
  assert(level, '未登记晴风草甸首关 meadow')
  assert.equal(level.affinities, true, '首波教学须从第一章新局开始')
  const rules = {
    version,
    levelId: level.id,
    affinities: level.affinities,
    hz: HZ,
    light: LIGHT,
    seeds,
    site,
    crystal,
    gold: level.gold,
    hearts: level.hearts,
    source: level.sites[site],
    target: level.sites[crystal],
    wave: level.waves[0],
    towers: { pod: TOWERS.pod, nut: TOWERS.nut, bell: TOWERS.bell },
  }
  const pairs = plans.flatMap((plan) =>
    seeds.map((seed) => {
      const save = run(level, seed, plan, 'save')
      const light = run(level, seed, plan, 'light')
      assert.deepEqual(
        light.record.filter(({ command }) => command.op !== 'light'),
        save.record,
      )
      assert.deepEqual(light.clear, save.clear)
      if (plan === opening) {
        assert.equal(save.afterSetup, 10)
        assert.deepEqual(save.clear, { tick: 62, gold: 55, sparks: 1, reward: 45 })
        assert.equal(save.contact, 70)
      }
      return { plan, seed, save, light }
    }),
  )
  const skip = seeds.map((seed) => ({ seed, ...run(level, seed, opening, 'skip') }))
  const samples = pairs.length * 2 + skip.length
  const output = 'test-results/lesson-balance.json'
  mkdirSync('test-results', { recursive: true })
  writeFileSync(output, `${JSON.stringify({ rules, samples, pairs, skip })}\n`)
  console.log(
    `${level.name} v${version} · 种子 ${seeds[0]} · ${site + 1} 号台 → ${crystal + 1} 号位的蜜晶。先列不点灯，再列点灯。`,
  )
  console.table(
    pairs
      .filter(({ seed }) => seed === seeds[0])
      .map(({ plan, save, light }) => ({
        布阵: plan.name,
        破晶步: save.clear?.tick,
        破晶金币: save.clear?.gold,
        首塔前三发间隔: `${save.sample?.gaps.join('+')} / ${light.sample?.gaps.join('+')}`,
        窗内发射: `${save.sample?.shots} / ${light.sample?.shots}`,
        窗内拦截: `${save.sample?.kills} / ${light.sample?.kills}`,
        首波灯火: `${save.hearts} / ${light.hearts}`,
      })),
  )
  console.log(`${samples} 条首波记录均按成功指令复演一致。结果已写入 ${output}`)
}
