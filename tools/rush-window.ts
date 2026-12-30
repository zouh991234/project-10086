// node --import tsx tools/rush-window.ts [--json]
import assert from 'node:assert/strict'
import { version } from '../package.json'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HERO_IDS, type HeroId } from '../src/core/hero'
import { HZ, type Level, type RecordEntry } from '../src/core/types'
import { campaign } from './campaign-plans'
import { seeds } from './pressure'
import { type Strategy, simulate } from './strategies'

// 只按原步号执行指令。额外合波和出招均安排在最后一笔购买之后，避免击杀提前改变购买时刻。
function replay(
  level: Level,
  seed: number,
  record: RecordEntry[],
  observe?: (game: Battle) => void,
  leader?: HeroId,
) {
  const game = new Battle(level, seed, 'current', leader)
  let cursor = 0
  while (game.phase !== 'won' && game.phase !== 'lost') {
    const tick = game.tick
    while (record[cursor]?.tick === tick) {
      const result = game.command(record[cursor++].command)
      if (!result.ok) throw new Error(`${level.name} / ${seed} / 第 ${tick} 步，${result.reason}`)
    }
    observe?.(game)
    game.step()
    game.drain()
    assert.equal(game.tick, tick + 1)
  }
  assert.deepEqual(game.record, record)
  return game
}

// clearedAt 是本波进攻中首次观察到全清的步号。可合波区间为 [open, end)，不含进入波间的那一步。
function measure(level: Level, seed: number, plan: Strategy) {
  const ref = simulate(level, plan, seed)
  assert.equal(ref.waves.length, level.waves.length)
  const windows = ref.waves.slice(0, -1).map(({ wave, start, ticks }) => ({
    wave,
    end: start + ticks,
    clearedAt: null as number | null,
    open: null as number | null,
    live: 0,
    ticks: 0,
  }))
  const game = replay(level, seed, ref.record, (battle) => {
    const row = windows[battle.wave - 1]
    if (!row || battle.phase !== 'active') return
    if (battle.stats.clearWave) row.clearedAt ??= battle.tick
    if (!battle.canRush) return
    assert(row.clearedAt !== null)
    if (row.open === null) {
      row.open = battle.tick
      row.live = battle.enemies.length
    }
    row.ticks++
  })
  for (const row of windows) if (row.open !== null) assert.equal(row.open + row.ticks, row.end)
  assert.deepEqual(game.stats, ref.stats)
  assert.deepEqual(
    [game.tick, game.phase, game.hearts, game.stars, game.gold, game.sparks],
    [ref.ticks, ref.phase, ref.hearts, ref.stars, ref.gold, ref.sparks],
  )
  return { windows, record: ref.record, lastStart: game.launchedAt, hearts: game.hearts, stars: game.stars }
}

// 遗迹副案有时不到 16 秒已结束。两关统一在仍可出招的时刻恢复守灯并施放首招。
const seconds = [4, 8, 12, 14]
function finale(level: Level, seed: number, dark: ReturnType<typeof measure>) {
  const last = dark.windows.at(-1)
  const purchase = dark.record.at(-1)
  assert(last && last.open !== null && purchase)
  assert(purchase.command.op === 'build' || purchase.command.op === 'upgrade')
  const join = Math.max(last.open, purchase.tick)
  assert(join < last.end, `${level.name} / ${seed} 买完后没有合波机会`)
  return [false, true].map((rush) => {
    const start = rush ? join : dark.lastStart
    const record = [...dark.record]
    if (rush) record.push({ tick: start, command: { op: 'rush' } })
    const base = rush ? replay(level, seed, record) : dark
    const casts = HERO_IDS.flatMap((hero) =>
      seconds.map((second) => {
        const tick = start + second * HZ
        // 前面保持纯塔输入，避免英雄提前补刀改变合波窗口。出招后按新局规则自动守灯。
        const actions: RecordEntry[] = [
          { tick: 0, command: { op: 'guard', resting: true } },
          ...record,
          { tick, command: { op: 'guard', resting: false } },
          { tick, command: { op: 'hero', hero } },
        ]
        const game = replay(level, seed, actions, undefined, hero)
        assert.equal(game.launchedAt, start)
        assert.equal(game.hero.casts, 1)
        assert.equal(game.hero.guard?.leader, hero)
        if (hero === 'king') assert.equal(game.hero.last?.skill, 'awm')
        return {
          hero,
          second,
          guardShots: game.hero.guard?.shots,
          hearts: game.hearts,
          stars: game.stars,
          lastLeak: game.stats.lastLeak,
        }
      }),
    )
    return { rush, start, hearts: base.hearts, stars: base.stars, casts }
  })
}

const cases = LEVELS.flatMap((level) =>
  campaign[level.id].slice(0, 2).flatMap((plan, index) =>
    seeds.map((seed) => {
      const original = measure(level, seed, plan)
      const dark = plan.lights?.length ? measure(level, seed, { ...plan, lights: [] }) : original
      const trials = ['ruins', 'sanctum'].includes(level.id) ? finale(level, seed, dark) : undefined
      return { id: level.id, route: index ? 'B' : 'A', seed, original, dark, trials }
    }),
  ),
)

const summary = (['original', 'dark'] as const).flatMap((plan) =>
  ['all', ...LEVELS.map((level) => level.id)].map((id) => {
    const selected = cases.filter((c) => id === 'all' || c.id === id)
    const rows = selected.flatMap((c) => c[plan].windows)
    const open = rows.filter((row) => row.ticks > 0)
    // 按固定步长换算理想前台时间。无窗口另计，恰好达到阈值的不算短于阈值。
    const below = (ticks: number) => open.filter((row) => row.ticks < ticks).length
    const short = open.filter((row) => row.ticks < 2 * HZ)
    const underOne = below(HZ)
    return {
      id,
      plan,
      runs: selected.length,
      runsWithWindow: selected.filter((c) => c[plan].windows.some((row) => row.ticks)).length,
      waves: rows.length,
      windows: open.length,
      none: rows.length - open.length,
      noClear: rows.filter((row) => row.clearedAt === null).length,
      clearedTooShort: rows.filter((row) => row.clearedAt !== null && !row.ticks).length,
      x1UnderHalf: below(HZ / 2),
      x1UnderOne: underOne,
      x2UnderHalf: underOne,
      x2UnderOne: short.length,
      // 短窗口中，事先至少有 1 秒可从波次牌预约的有多少。只计算时长，不模拟实际触控。
      x2ShortWithLead: short.filter(
        (row) => row.open !== null && row.clearedAt !== null && row.open - row.clearedAt >= 2 * HZ,
      ).length,
    }
  }),
)
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ version, hz: HZ, seeds, seconds, summary, cases }))
} else {
  console.log(`v${version} · ${seeds.join('/')} · 每秒 ${HZ} 步。主副阵容，等完波间，不合波，不追踪。`)
  console.log('原案和去灯分别计数。去掉末波，未全清和全清后未等到入口的波不计入短窗口。')
  console.log('x2ShortWithLead 为双倍速下入口不足 1 秒、且此前本波全清已有至少 1 秒的波。')
  console.table(summary)
  console.log(`遗迹和古树去灯，末波第 ${seconds.join('、')} 秒恢复守灯并施放一次首招。表内为终局灯火。`)
  console.table(
    cases.flatMap(({ id, route, seed, trials }) =>
      (trials ?? []).map(({ rush, hearts, casts }) => ({
        id,
        route,
        seed,
        rush,
        hearts,
        ...Object.fromEntries(
          HERO_IDS.map((hero) => [
            hero,
            casts
              .filter((cast) => cast.hero === hero)
              .map((cast) => cast.hearts)
              .join('/'),
          ]),
        ),
      })),
    ),
  )
}
