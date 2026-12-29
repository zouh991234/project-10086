import { beforeAll, expect, test, vi } from 'vitest'
import { ACHIEVEMENTS, evaluateAchievements, prismStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { type Command, HZ, LIGHT } from '../src/core/types'
import { Checkpoints } from '../src/storage/checkpoint'
import { prismTrials } from '../tools/achievement-trials'

let trials: ReturnType<typeof prismTrials>
beforeAll(() => {
  trials = prismTrials(10086)
})

function trial(id: string) {
  const pair = trials.find(({ pass }) => pass.level.id === id)
  if (!pair) throw new Error(`没有 ${id} 的实战样本`)
  return pair
}

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function advance(game: Battle, steps: number) {
  for (let i = 0; i < steps; i++) game.step()
}

// 只给旧版续玩所需的成功指令，不预存任何炫彩进度。
function resume(source: Battle, tick: number, entries = source.record) {
  const record = entries.filter((entry) => entry.tick <= tick)
  const raw = JSON.stringify({
    version: 1,
    levelId: source.level.id,
    seed: source.seed,
    tick,
    speed: 2,
    record,
  })
  const checkpoint = new Checkpoints({ getItem: () => raw, setItem: vi.fn(), removeItem: vi.fn() })
  const run = checkpoint.load()
  if (!run) throw new Error(checkpoint.warning)
  expect(run.speed).toBe(2)
  return run.game
}

test('只为有炫彩的正式关卡显示本局目标，工坊同名副本不显示', () => {
  for (const level of LEVELS) {
    const rule = ACHIEVEMENTS.find((a) => a.category === 'prism' && a.levelId === level.id)
    const status = prismStatus(new Battle(level))
    if (rule) {
      const { id, name, description } = rule
      expect(status).toMatchObject({ id, name, description, state: 'tracking' })
    } else expect(status).toBeUndefined()
    expect(prismStatus(new Battle({ ...level }))).toBeUndefined()
  }
})

test.each([
  ['meadow', '投入 720/720 金 · 点灯 1/1', '星灯已受损'],
  ['falls', '爆栗炮 3/3', '爆栗炮超过 3 座'],
  ['grotto', '加速 3/3', '超过 2 级'],
  ['marsh', '受光 5/5', '只照亮了 4 座塔'],
  ['ruins', '塔 6/6', '点亮时间已结束'],
  ['sanctum', '点灯 2/2', '相隔不足 6 秒'],
])('%s 达标局和紧邻反例与结算一致，旧三星不能替代本局', (levelId, summary, reason) => {
  const { pass, miss } = trial(levelId)
  const id = `prism-${levelId}`
  for (const source of [pass, miss]) {
    const game = resume(source, source.tick - 1)
    // 草甸提前点灯的反例直到最后一步才漏怪，不能根据点灯时刻预判失败。
    const pending = source === pass || levelId === 'meadow'
    expect(prismStatus(game)?.state).toBe(pending ? 'tracking' : 'missed')
    expect(evaluateAchievements({ [levelId]: 3 }, game)[id]).toBe(0)
    game.step()
    const status = prismStatus(game)
    expect(status).toEqual(prismStatus(source))
    expect(status?.state).toBe(source === pass ? 'achieved' : 'missed')
    if (source === pass) expect(status?.summary).toContain(summary)
    else expect(status?.reason).toContain(reason)
    expect(evaluateAchievements({ [levelId]: 3 }, game)[id]).toBe(Number(source === pass))
    expect(game.drain().some(({ type }) => type === 'won')).toBe(true)
  }
})

test('草甸计入升级，布阵出售全退，同一步先开波再出售则永久失去资格', () => {
  const game = new Battle(LEVELS[0])
  const pod = { op: 'build', kind: 'pod', site: 2 } as const
  const sell = { op: 'sell', site: 2 } as const
  issue(game, pod, { op: 'upgrade', site: 2 })
  expect(game.command({ op: 'light', site: 2 }).ok).toBe(false)
  expect(prismStatus(game)?.summary).toBe('投入 170/720 金 · 点灯 0/1')
  issue(game, sell)
  expect(prismStatus(game)?.summary).toBe('投入 0/720 金 · 点灯 0/1')
  issue(game, pod, { op: 'launch' })
  expect(prismStatus(game)?.state).toBe('tracking')
  issue(game, sell, pod)
  expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '开战后卖过塔' })
  expect(prismStatus(resume(game, 0))).toEqual(prismStatus(game))
})

test('布阵时误建其他塔可以重摆，开战后只建爆栗炮也不能点灯', () => {
  const { pass } = trial('falls')
  const game = new Battle(pass.level)
  issue(game, { op: 'build', site: 0, kind: 'bell' })
  expect(prismStatus(game)).toMatchObject({ state: 'adjust', reason: '只能建爆栗炮' })
  issue(game, { op: 'sell', site: 0 }, { op: 'build', site: 0, kind: 'nut' }, { op: 'launch' })
  expect(prismStatus(game)?.state).toBe('tracking')
  const active = resume(pass, pass.tick - 1)
  issue(active, { op: 'light', site: 2 })
  expect(prismStatus(active)?.reason).toContain('不点灯')
})

test('草甸最后一步前追加投资或再点一次灯，当步就能看到原因', () => {
  const { pass } = trial('meadow')
  const extra = resume(pass, pass.tick - 1)
  issue(extra, { op: 'build', site: 1, kind: 'pod' })
  expect(prismStatus(extra)).toMatchObject({ state: 'missed', reason: '投入超过 720 金' })
  const again = resume(pass, pass.tick - 1)
  issue(again, { op: 'light', site: 2 })
  expect(prismStatus(again)).toMatchObject({ state: 'missed', reason: '只能点灯 1 次' })
})

test('星灯第一次受损就不再有三星资格，失败和重新布阵都不继承进度', () => {
  const game = new Battle(LEVELS[0])
  issue(game, { op: 'launch' })
  for (let i = 0; i < 60 * HZ && !game.stats.leaks; i++) game.step()
  expect(game.phase).toBe('active')
  expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '星灯已受损，无法获得三星' })
  advance(game, 60 * HZ)
  expect(game.phase).toBe('lost')
  expect(prismStatus(game)?.state).toBe('missed')
  expect(prismStatus(new Battle(game.level))?.state).toBe('tracking')
})

test.each([
  ['grotto', 1],
  ['marsh', 3],
] as const)('%s 休息时仍可清晶，下一波开始后补清也已超时', (id, wave) => {
  const { pass } = trial(id)
  const focus = pass.record.filter(({ command }) => command.op === 'focus').at(-1)
  if (!focus) throw new Error('缺少清晶操作')
  const game = resume(
    pass,
    focus.tick,
    pass.record.filter((entry) => entry !== focus),
  )
  for (let i = 0; i < 60 * HZ && !(game.wave === wave && game.phase === 'break'); i++) game.step()
  expect(game.phase).toBe('break')
  expect(game.crystals).toHaveLength(1)
  expect(prismStatus(game)?.state).toBe('tracking')
  issue(game, { op: 'launch' })
  const missed = { state: 'missed', reason: `第 ${wave + 1} 波前未清完蜜晶` }
  expect(prismStatus(game)).toMatchObject(missed)
  issue(game, focus.command)
  for (let i = 0; i < 30 * HZ && game.crystals.length; i++) game.step()
  expect(game.stats.clearWave).toBe(wave + 1)
  expect(prismStatus(game)).toMatchObject(missed)
})

test('环池只亮四塔立即失效，后续升级不能让之前的灯多照一座', () => {
  const { miss } = trial('marsh')
  const light = miss.record.find(({ command }) => command.op === 'light')
  if (!light) throw new Error('缺少点灯操作')
  const game = resume(miss, light.tick)
  expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '只照亮了 4 座塔' })
  expect(prismStatus(miss)?.summary).toContain('受光 4/5')
})

test('环池尚未点灯可以继续尝试，三星结算仍未点灯则失效', () => {
  const { pass } = trial('marsh')
  const light = pass.record.find(({ command }) => command.op === 'light')
  if (!light) throw new Error('缺少点灯操作')
  const game = resume(pass, light.tick - 1)
  expect(prismStatus(game)?.state).toBe('tracking')
  advance(game, 30 * HZ)
  expect(game.stars).toBe(3)
  expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '本局没有点灯' })
})

test('遗迹暂停和续玩保持倒计时，最后一个加速步仍有效', () => {
  const { miss } = trial('ruins')
  const light = miss.record.find(({ command }) => command.op === 'light')
  if (!light) throw new Error('缺少点灯操作')
  const game = resume(miss, light.tick)
  expect(prismStatus(game)?.summary).toContain('剩6秒')
  advance(game, LIGHT.ticks - 1)
  issue(game, { op: 'pause' })
  const paused = prismStatus(game)
  expect(paused?.summary).toContain('剩1秒')
  advance(game, 10 * HZ)
  expect(prismStatus(game)).toEqual(paused)
  const restored = resume(game, game.tick)
  expect(prismStatus(restored)).toEqual(paused)
  restored.step()
  expect(prismStatus(restored)?.state).toBe('tracking')
  restored.step()
  expect(prismStatus(restored)?.state).toBe('missed')

  // 同一时刻改点 4 号塔，刚好在第 180 步拦下最后一只敌人。
  const exact = resume(miss, light.tick - 1)
  exact.step()
  issue(exact, { op: 'light', site: 4 })
  advance(exact, LIGHT.ticks)
  expect(exact.tick).toBe(light.tick + LIGHT.ticks)
  expect(prismStatus(exact)?.state).toBe('achieved')
})

test('古树第 179 步仍需等待，第 180 步可为另一座塔点灯', () => {
  const { pass } = trial('sanctum')
  const [first, last] = pass.record.slice(-2)
  const game = resume(pass, first.tick)
  expect(prismStatus(game)?.summary).toBe('6 秒后点另一塔 · 剩 12 秒')
  advance(game, LIGHT.ticks - 1)
  expect(prismStatus(game)?.summary).toContain('1 秒后')
  game.step()
  expect(prismStatus(game)?.summary).toBe('可点另一塔 · 剩 6 秒')
  const same = resume(game, game.tick)
  issue(same, first.command)
  expect(prismStatus(same)?.reason).toContain('同一座塔')
  issue(game, last.command)
  expect(prismStatus(game)).toMatchObject({ state: 'tracking', summary: '点灯 2/2 · 剩 6 秒' })
})

test('古树首灯后恰好 12 秒胜利可达成，超过一步便失效', () => {
  const { pass } = trial('sanctum')
  const [first, last] = pass.record.slice(-2)
  for (const offset of [2, 0]) {
    const tick = first.tick - 3 * HZ + offset
    const game = resume(pass, last.tick, [...pass.record.slice(0, -2), { ...first, tick }, last])
    advance(game, tick + 12 * HZ - game.tick)
    expect(prismStatus(game)?.state).toBe(offset ? 'achieved' : 'tracking')
    if (!offset) {
      game.step()
      expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '首次点灯已超过 12 秒' })
    }
  }
})
