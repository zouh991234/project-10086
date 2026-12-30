// node --import tsx tests/load/route-pressure.ts [--json]
import assert from 'node:assert/strict'
import { version } from '../../package.json'
import { Battle } from '../../src/core/battle'
import { LEVELS } from '../../src/core/content'
import { HZ, type Level } from '../../src/core/types'
import { type Strategy, simulate } from '../../tools/strategies'

type Queue = Strategy['purchases']
const seeds = [10086, 1, 7, 42]

// 用真实指令复演，记下越线结算步。只核对同一局能否复现，允许平衡调整改变成绩。
function play(level: Level, name: string, purchases: Queue, seed: number) {
  const run = simulate(level, { name, purchases, clear: 'break' }, seed)
  const game = new Battle(level, seed)
  const leaks = []
  let cursor = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[cursor]?.tick === tick) {
      const result = game.command(run.record[cursor++].command)
      if (!result.ok) throw new Error(`${name} / ${seed} 第 ${tick} 步，${result.reason}`)
    }
    const wave = game.wave
    game.step()
    for (const event of game.drain()) {
      if (event.type === 'leak')
        leaks.push({ wave, tick: game.tick, enemy: event.enemy, loss: event.amount })
    }
  }
  const { record, stats, phase, hearts, gold, stars, waves } = run
  assert.deepEqual(game.record, record, name)
  assert.deepEqual(
    [game.tick, game.stats, game.phase, game.hearts, game.gold, game.stars],
    [run.ticks, stats, phase, hearts, gold, stars],
    `${name} / ${seed}`,
  )
  const pressure = waves.map(({ wave, hearts, farthestPercent }, i) => ({
    wave,
    loss: (waves[i - 1]?.hearts ?? level.hearts) - hearts,
    farthestPercent,
  }))
  const worst = pressure.sort((a, b) => b.loss - a.loss || b.farthestPercent - a.farthestPercent)[0]
  return { seed, phase, stars, hearts, gold, worst, waves, record, leaks }
}

function compare(id: string, name: string, purchases: Queue) {
  const level = LEVELS.find((item) => item.id === id)
  assert(level, `未登记关卡 ${id}`)
  return { id, name, purchases, runs: seeds.map((seed) => play(level, name, purchases, seed)) }
}

// 石窟用同一批攻击塔，只调整 4 号的建造时机或用途。
const start: Queue = [
  [2, 'pod'],
  [3, 'pod'],
  [1, 'volt'],
]
const upgrade: Queue = [
  [2, 'pod', 2],
  [3, 'pod', 2],
]
const finish: Queue = [
  [1, 'volt', 3],
  [2, 'pod', 3],
  [3, 'pod', 3],
  [5, 'volt', 3],
  [6, 'volt', 3],
]
const fan: Queue[number] = [4, 'fan']

// 环池先守内圈，只改变接下来三笔的顺序。
const inner: Queue = [
  [0, 'prism'],
  [3, 'pod'],
  [4, 'pod'],
]
const cannon: Queue[number] = [2, 'nut']
const entrance: Queue[number] = [1, 'pod']
const exit: Queue[number] = [5, 'pod']
const later: Queue = [
  [2, 'nut', 3],
  [3, 'pod', 3],
  [5, 'pod', 3],
  [1, 'pod', 3],
  [0, 'prism', 3],
  [4, 'pod', 3],
  [9, 'nut', 3],
]
const results = [
  compare('grotto', 'G1 先风车', [fan, ...start, ...upgrade, ...finish]),
  compare('grotto', 'G2 电萤后风车', [...start, fan, ...upgrade, ...finish]),
  compare('grotto', 'G3 升级后风车', [...start, ...upgrade, fan, ...finish]),
  compare('grotto', 'G4 直接升电萤', [...start, ...upgrade, ...finish]),
  compare('grotto', 'G5 升级后补电萤', [...start, ...upgrade, [4, 'volt'], ...finish]),
  compare('marsh', 'M1 存钱买炮', [...inner, cannon, entrance, exit, ...later]),
  compare('marsh', 'M2 先补入口', [...inner, entrance, cannon, exit, ...later]),
  compare('marsh', 'M3 先补出口', [...inner, exit, cannon, entrance, ...later]),
]

function show(values: (number | undefined)[]) {
  if (values.every((v) => v === values[0])) return values[0] ?? '—'
  return values.map((v) => v ?? '—').join('/')
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ version, hz: HZ, seeds, results }))
} else {
  console.log(`v${version} · 种子 ${seeds.join(' / ')}，四局相同只列一次，二波余金含波间操作`)
  console.table(
    results.map(({ name, runs }) => ({
      方案: name,
      二波灯火: show(runs.map((r) => r.waves[1]?.hearts)),
      二波余金: show(runs.map((r) => r.waves[1]?.gold)),
      最险波: show(runs.map((r) => r.worst.wave)),
      终局灯火: show(runs.map((r) => r.hearts)),
      终局余金: show(runs.map((r) => r.gold)),
      通关: runs.filter((r) => r.phase === 'won').length,
      三星: runs.filter((r) => r.stars === 3).length,
    })),
  )
}
