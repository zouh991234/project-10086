// node --import tsx tests/load/simulation.ts [基线目录]
// 基线目录保留原有的 src/core 和 data。仅比较固定步长模拟，不包括画面和宿主时钟。
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Battle } from '../../src/core/battle'
import { LEVELS } from '../../src/core/content'
import { type Combat, HZ, type Level, type RecordEntry } from '../../src/core/types'
import { campaign } from '../../tools/campaign-plans'
import { simulate } from '../../tools/strategies'
import { scenario, seed } from './scenarios'

interface Run {
  level: Level
  inputs: RecordEntry[]
  start: number
  end: number
}

const main = LEVELS.map((level) => {
  const run = simulate(level, campaign[level.id][0], seed)
  assert.equal(run.stars, 3, level.name)
  return { level, inputs: run.record, start: 0, end: run.ticks }
})
const stress = scenario('stress')
const pressure = { ...stress, end: stress.start + 10 * HZ }

function replay(Engine: typeof Battle, { level, inputs }: Run) {
  const game = new Engine(level, seed)
  let cursor = 0
  function advance() {
    while (inputs[cursor]?.tick === game.tick) {
      const result = game.command(inputs[cursor++].command)
      if (!result.ok) throw new Error(`${level.name} 第 ${game.tick} 步指令失败，${result.reason}`)
    }
    if (game.phase !== 'active' && game.phase !== 'break') throw new Error(`${level.name} 提前结束`)
    game.step()
    return game.drain()
  }
  return { game, advance }
}

function state(game: Combat) {
  return [
    game.tick,
    game.wave,
    game.phase,
    game.paused,
    game.breakLeft,
    game.gold,
    game.hearts,
    game.sparks,
    game.stars,
    game.stats,
    game.focus,
    game.towers,
    game.enemies,
    game.shots,
    game.crystals,
    game.record,
  ]
}

// 逐步核对放在计时之外，保留事件顺序、每颗弹道和精确坐标。
function verify(run: Run, baseline?: typeof Battle) {
  const { game, advance } = replay(Battle, run)
  const previous = baseline && replay(baseline, run)
  let min = Infinity
  let max = 0
  let events = 0
  for (let tick = 1; tick <= run.end; tick++) {
    const batch = advance()
    if (previous) {
      const at = `${run.level.name} 第 ${tick} 步`
      assert.deepEqual(batch, previous.advance(), at)
      assert.deepEqual(state(game), state(previous.game), at)
    }
    events += batch.length
    if (tick > run.start) {
      min = Math.min(min, game.enemies.length)
      max = Math.max(max, game.enemies.length)
    }
  }
  assert.deepEqual(game.record, run.inputs)
  if (run === pressure) assert.ok(min >= 100, '压力窗口同屏敌人已低于 100')
  else assert.equal(game.stars, 3)
  return {
    场景: run === pressure ? '连续出敌' : run.level.name,
    回放步数: game.tick,
    指令: game.record.length,
    事件: events,
    计时段敌数: `${min}–${max}`,
  }
}

function measure(Engine: typeof Battle, runs: Run[]) {
  let elapsed = 0
  for (const run of runs) {
    const { advance } = replay(Engine, run)
    for (let i = 0; i < run.start; i++) advance()
    const start = performance.now()
    for (let i = run.start; i < run.end; i++) advance()
    elapsed += performance.now() - start
  }
  return elapsed
}

const root = process.argv[2]
const baseline: typeof Battle | undefined = root
  ? (await import(pathToFileURL(resolve(root, 'src/core/battle.ts')).href)).Battle
  : undefined
console.log(`Node ${process.version}，种子 ${seed}，${baseline ? '逐步对比基线' : '仅运行当前版本'}`)
console.table([...main, pressure].map((run) => verify(run, baseline)))

const warmups = 4
const rounds = 15
const engines = [{ name: '当前', Engine: Battle }]
if (baseline) engines.push({ name: '基线', Engine: baseline })
for (const runs of [main, [pressure]]) {
  const samples = engines.map(({ name, Engine }) => ({ name, Engine, ms: [] as number[] }))
  for (let i = 0; i < warmups + rounds; i++) {
    for (const item of samples) {
      const elapsed = measure(item.Engine, runs)
      if (i >= warmups) item.ms.push(elapsed)
    }
    samples.reverse()
  }
  const ticks = runs.reduce((sum, run) => sum + run.end - run.start, 0)
  console.log(
    `${runs === main ? '主线全部关卡' : '连续出敌'}，${ticks} 步，预热 ${warmups} 轮，采样 ${rounds} 轮`,
  )
  for (const { name, ms } of samples) {
    const median = [...ms].sort((a, b) => a - b)[Math.floor(rounds / 2)]
    console.log(
      `${name}中位数 ${median.toFixed(3)} ms，各轮耗时 ms`,
      ms.map((v) => +v.toFixed(3)),
    )
  }
}
