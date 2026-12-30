// node --import tsx tools/pressure.ts [--json]
import assert from 'node:assert/strict'
import { version } from '../package.json'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HZ, type Level } from '../src/core/types'
import { type Strategy, simulate } from './strategies'

type Queue = Strategy['purchases']
type Run = ReturnType<typeof simulate>
export const seeds = [10086, 1, 7, 42]
export const routes = ['主动清晶', '波间清晶', '换开局波间清晶'] as const

// 每项只建造或升级一次。重玩只调整开局顺序，后续塔位、等级、投入都相同。
const plans: Record<
  string,
  {
    front: Queue
    retry: Queue
    later: Queue
    light: [purchases: number, wave: number, site: number, seconds: number]
  }
> = {
  meadow: {
    front: [
      [2, 'pod'],
      [2, 'pod', 2],
      [0, 'pod'],
    ],
    retry: [
      [0, 'pod'],
      [2, 'pod'],
      [2, 'pod', 2],
    ],
    later: [
      [3, 'nut'],
      [4, 'pod'],
      [3, 'nut', 2],
      [2, 'pod', 3],
      [3, 'nut', 3],
      [0, 'pod', 2],
      [4, 'pod', 2],
      [1, 'bell'],
      [1, 'bell', 2],
      [4, 'pod', 3],
      [0, 'pod', 3],
    ],
    light: [7, 9, 3, 12],
  },
  mill: {
    front: [
      [0, 'pod'],
      [2, 'quill'],
      [4, 'quill'],
    ],
    retry: [
      [4, 'quill'],
      [0, 'pod'],
      [2, 'quill'],
    ],
    later: [
      [0, 'pod', 2],
      [2, 'quill', 2],
      [4, 'quill', 2],
      [1, 'bell'],
      [4, 'quill', 3],
      [1, 'bell', 2],
      [2, 'quill', 3],
      [5, 'pod'],
      [5, 'pod', 2],
      [1, 'bell', 3],
    ],
    light: [7, 8, 2, 8],
  },
  grotto: {
    front: [
      [2, 'volt'],
      [1, 'pod'],
      [3, 'pod'],
    ],
    retry: [
      [2, 'volt'],
      [3, 'pod'],
      [1, 'pod'],
    ],
    later: [
      [2, 'volt', 2],
      [1, 'pod', 2],
      [3, 'pod', 2],
      [4, 'fan'],
      [2, 'volt', 3],
      [1, 'pod', 3],
      [3, 'pod', 3],
      [5, 'volt'],
      [5, 'volt', 2],
      [5, 'volt', 3],
      [7, 'pod'],
      [7, 'pod', 2],
      [7, 'pod', 3],
      [4, 'fan', 2],
      [4, 'fan', 3],
    ],
    light: [8, 8, 3, 17],
  },
  marsh: {
    front: [
      [0, 'prism'],
      [1, 'pod'],
      [3, 'pod'],
      [2, 'nut'],
      [5, 'pod'],
    ],
    retry: [
      [0, 'prism'],
      [5, 'pod'],
      [3, 'pod'],
      [2, 'nut'],
      [1, 'pod'],
    ],
    later: [
      [2, 'nut', 2],
      [5, 'pod', 2],
      [1, 'pod', 2],
      [3, 'pod', 2],
      [2, 'nut', 3],
      [1, 'pod', 3],
      [3, 'pod', 3],
      [5, 'pod', 3],
      [4, 'nut'],
      [4, 'nut', 2],
      [4, 'nut', 3],
      [0, 'prism', 2],
      [0, 'prism', 3],
      [9, 'nut'],
      [9, 'nut', 2],
      [9, 'nut', 3],
    ],
    light: [21, 5, 2, 11],
  },
}

// 用完整路线的指令逐步复演，记下最后一颗蜜晶破碎后、同一步购买前的局面。
function checkpoints(level: Level, run: Run) {
  const game = new Battle(level, run.seed)
  const stops = []
  let count = 0
  let cursor = 0
  function mark() {
    return {
      count,
      tick: game.tick,
      wave: game.wave,
      stopPhase: game.phase,
      stopGold: game.gold,
      stopHearts: game.hearts,
      commands: cursor,
    }
  }
  while (game.tick < run.ticks) {
    while (run.record[cursor]?.tick === game.tick) {
      const { command } = run.record[cursor++]
      const result = game.command(command)
      if (!result.ok) throw new Error(`${level.name} 第 ${game.tick} 步，${result.reason}`)
      if (command.op === 'build' || command.op === 'upgrade') {
        count++
        if (game.stats.clearWave) stops.push(mark())
      }
    }
    game.step()
    game.drain()
    if (!stops.length && game.stats.clearWave) stops.push(mark())
  }
  assert.deepEqual(game.record, run.record)
  assert.deepEqual(game.stats, run.stats)
  assert.deepEqual(
    [game.phase, game.hearts, game.stars, game.gold],
    [run.phase, run.hearts, run.stars, run.gold],
  )
  assert(stops.length, `${level.name} / ${run.seed} / ${run.name} 未全清`)
  return stops
}

function report(level: Level, run: Run) {
  const { hearts, gold, sparks, stars, spent, ticks, stats, waves } = run
  const pressure = waves.map(({ wave, hearts, farthestPercent }, i) => ({
    wave,
    loss: (waves[i - 1]?.hearts ?? level.hearts) - hearts,
    depth: farthestPercent,
  }))
  const worst = [...pressure].sort((a, b) => b.loss - a.loss || b.depth - a.depth)[0]
  return {
    phase: run.phase,
    spent,
    gold,
    sparks,
    stars,
    hearts,
    ticks,
    firstLeak: stats.firstLeakWave,
    worst,
    depth: pressure.map((p) => p.depth),
    waveGold: waves.map((w) => w.gold),
    waveLoss: pressure.map((p) => p.loss),
  }
}

export function pressurePlan(level: Level, name: (typeof routes)[number]): Strategy {
  const { front, retry, later } = plans[level.id]
  const purchases = [...(name === '换开局波间清晶' ? retry : front), ...later]
  return { name, purchases, clear: name === '主动清晶' ? 'early' : 'break' }
}

function study(level: Level, seed: number, name: (typeof routes)[number]) {
  const plan = pressurePlan(level, name)
  const full = simulate(level, plan, seed)
  const marks = checkpoints(level, full)
  const [limit, wave, site, seconds] = plans[level.id].light
  const lights = []
  const stops = []
  for (const mark of marks) {
    const cut = { ...plan, purchases: plan.purchases.slice(0, mark.count) }
    const run = mark.commands === full.record.length ? full : simulate(level, cut, seed)
    assert.deepEqual(run.record, full.record.slice(0, mark.commands))
    // 停手可能落在波间中途，只计入尚未过去的倒计时。
    let idleBreakTicks = 0
    for (const { start, ticks, breakTicks } of run.waves) {
      const elapsed = Math.max(0, mark.tick - (start + ticks))
      idleBreakTicks += Math.max(0, breakTicks - elapsed)
    }
    stops.push({ ...mark, ...report(level, run), idleTicks: run.ticks - mark.tick, idleBreakTicks })
    if (name !== '主动清晶' || mark.count !== limit) continue
    for (const s of [0, seconds]) {
      const lit = simulate(level, { ...cut, lights: [{ wave, site, offset: s * HZ }] }, seed)
      const other = lit.record.filter(({ command }) => command.op !== 'light')
      assert.equal(lit.lights.length, 1)
      assert.deepEqual(
        other.map((r) => r.command),
        run.record.map((r) => r.command),
      )
      // 本波含波间只差点灯指令。后续波的收入和开波时刻可能改变下一笔购买时间。
      const end = lit.waves[wave]?.start ?? lit.ticks
      const baseEnd = run.waves[wave]?.start ?? run.ticks
      assert.deepEqual(
        other.filter((r) => r.tick < end),
        run.record.filter((r) => r.tick < baseEnd),
      )
      lights.push({
        ...lit.lights[0],
        ...report(level, lit),
        waveEnd: end,
        baseWaveEnd: baseEnd,
        sameTicks: other.every((r, i) => r.tick === run.record[i].tick),
        record: lit.record,
      })
    }
  }
  if (name === '主动清晶') assert.equal(lights.length, 2, `${level.name} 缺少点灯样本`)
  return { id: level.id, name, seed, record: full.record, stops, lights }
}

export const levels = LEVELS.filter((level) => Object.hasOwn(plans, level.id))
assert.equal(levels.length, Object.keys(plans).length)
if (import.meta.main) {
  const groups = levels.flatMap((level) =>
    routes.map((name) => {
      const runs = seeds.map((seed) => study(level, seed, name))
      // 逐笔比较，避免把一次通关当成其后所有投资都能通关。
      const first = (stars: number) =>
        runs[0].stops.find(({ count }) =>
          runs.every((r) => r.stops.some((s) => s.count === count && s.stars >= stars)),
        )?.count
      return { level: level.name, name, firstWin: first(1), firstPerfect: first(3), runs }
    }),
  )

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ version, hz: HZ, seeds, plans, groups }))
  } else {
    console.log(`v${version} · 种子 ${seeds.join('/')} · 每秒 ${HZ} 步 · 塔位从 0 数，波次从 1 数`)
    console.log('全清后逐笔停手，不用英雄或萤火。首胜、三星取同一路线四个种子均达标的最早购买笔数。')
    console.log(
      '全清即停与首胜局读数取种子 10086，放手时间含波间。最险波先比扣灯，再比路程占比，同分取最早波。',
    )
    console.table(
      groups.map(({ level, name, firstWin, firstPerfect, runs }) => {
        const win = runs[0].stops.find((s) => s.count === firstWin)
        const perfect = runs[0].stops.find((s) => s.count === firstPerfect)
        const clear = runs[0].stops[0]
        return {
          关卡: level,
          操作: name,
          全清波: clear.wave,
          全清即停剩灯: clear.hearts,
          首胜投入: win?.spent,
          停手波: win?.wave,
          放手秒: win && Math.round(win.idleTicks / HZ),
          其中波间秒: win && Math.round(win.idleBreakTicks / HZ),
          终局余金: win?.gold,
          剩灯: win?.hearts,
          最险波: win?.worst.wave,
          三星投入: perfect?.spent ?? '—',
          逐波最远百分比: win?.depth.join('/'),
        }
      }),
    )
    console.log('主动清晶，本波只差一次点灯。列出四种子的终局灯火，同步指后续购买时刻也相同。')
    console.table(
      groups
        .filter(({ name }) => name === '主动清晶')
        .map(({ level, runs }) => {
          const [count, wave, site, seconds] = plans[runs[0].id].light
          return {
            关卡: level,
            投入: runs[0].lights[0].spent,
            波: wave,
            塔位: site,
            择时秒: seconds,
            不点: runs.map((r) => r.stops.find((s) => s.count === count)?.hearts).join('/'),
            开波点: runs.map((r) => r.lights[0].hearts).join('/'),
            择时点: runs.map((r) => r.lights[1].hearts).join('/'),
            同步: runs.every((r) => r.lights.every((l) => l.sameTicks)),
          }
        }),
    )
  }
}
