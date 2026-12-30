import { beforeAll, expect, test, vi } from 'vitest'
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  lampLimit,
  meadowRetryWave,
  purchaseRule,
  prismStatus,
} from '../src/achievements'
import { beforeWave } from '../src/core/opening'
import { verifyMedal } from '../tools/verify-medal'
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

// 纯塔局按原关卡的版本续玩，只存成功指令，不预存任何炫彩进度。
function resume(source: Battle, tick: number, entries = source.record) {
  const record = entries.filter((entry) => entry.tick <= tick)
  const raw = JSON.stringify({
    ...(source.level.affinities ? { version: 5, guardian: null } : { version: 1 }),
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
  expect(run.game.level).toBe(source.level)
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

test('有效的炫彩追踪按本局剩余投入筛选购买，允许恰好花到上限，不影响普通模式', () => {
  const { pass } = trial('meadow')
  const id = 'prism-meadow'
  const game = resume(pass, 2284)
  expect(purchaseRule(game, id)?.('pod', 3)).toBe('')
  issue(game, { op: 'upgrade', site: 3 })
  expect(prismStatus(game)?.summary).toContain('720/720')
  advance(game, 1200)
  expect(game.gold).toBeGreaterThan(135)
  expect(purchaseRule(game, id)?.('nut', 1)).toContain('720 金')
  expect(purchaseRule(game, id)?.('pod', 2)).toContain('720 金')
  expect(purchaseRule(game)).toBeUndefined()
  expect(purchaseRule(game, 'one-variety')).toBeUndefined()
  issue(game, { op: 'upgrade', site: 0 })
  expect(prismStatus(game)?.state).toBe('missed')
  expect(purchaseRule(game, id)).toBeUndefined()
})

test('其余炫彩只保护规则内的购买，布阵可重摆、限量不限制升级、限级不限制建造', () => {
  const { pass } = trial('falls')
  expect(purchaseRule(new Battle(pass.level), 'prism-falls')).toBeUndefined()
  const early = purchaseRule(resume(pass, 1), 'prism-falls')
  expect(early?.('nut', 1)).toBe('')
  expect(early?.('pod', 1)).toContain('爆栗炮')
  for (const id of ['falls', 'ruins', 'sanctum']) {
    const { pass } = trial(id)
    const rule = purchaseRule(resume(pass, pass.tick - 1), `prism-${id}`)
    expect(rule?.('nut', 1)).toContain('最多建')
    expect(rule?.('nut', 2)).toBe('')
  }
  const cave = purchaseRule(resume(trial('grotto').pass, 3600), 'prism-grotto')
  expect(cave?.('nut', 1)).toBe('')
  expect(cave?.('nut', 2)).toBe('')
  expect(cave?.('nut', 3)).toContain('2 级')
  expect(purchaseRule(resume(trial('marsh').pass, 1000), 'prism-marsh')).toBeUndefined()
})

test('尾波再战按自己的完整输入回到波间，不继承战报奖励，换点灯时机后按原规则重新验奖', () => {
  const { miss, pass } = trial('meadow')
  const id = 'prism-meadow'
  expect(meadowRetryWave(miss, id)).toBe(9)
  expect(meadowRetryWave(miss)).toBeUndefined()
  expect(meadowRetryWave(pass, id)).toBeUndefined()
  const game = beforeWave(miss, 9)
  if (!game) throw new Error('未能复原第 8 波结束的局面')
  expect(game).toMatchObject({
    seed: miss.seed,
    tick: 4549,
    phase: 'break',
    wave: 8,
    breakLeft: miss.level.breakTicks,
    gold: 509,
    hearts: 10,
    sparks: 4,
    stars: 0,
    paused: false,
  })
  expect(game.record).toEqual(miss.record.slice(0, 12))
  expect(game.drain()).toEqual([])
  const last = pass.record[pass.record.length - 1]
  advance(game, last.tick - game.tick)
  issue(game, last.command)
  advance(game, pass.tick - game.tick)
  expect(game.stars).toBe(3)
  expect(game.record).toEqual(pass.record)
  expect(miss.stars).toBe(2)
  const { seed, tick, record } = game
  const levelId = game.level.id
  expect(
    verifyMedal(
      { version: 5, id, levelId, seed, tick, record },
      { id, levelId, target: 1 },
      evaluateAchievements,
    ),
  ).toBe(true)
})

test('尾波再战保留前面同刻的暂停恢复，在波间首步就停，拒绝无效或不连续的历史', () => {
  const game = resume(trial('meadow').pass, 4380)
  issue(game, { op: 'pause' }, { op: 'resume' })
  advance(game, 4549 - game.tick)
  const prefix = [...game.record]
  issue(game, { op: 'launch' })
  advance(game, 1)
  expect(beforeWave(game, 9)?.record).toEqual(prefix)
  expect(beforeWave(game, 1)).toBeUndefined()
  expect(beforeWave(game, 10)).toBeUndefined()
  game.record.splice(-2, 1)
  expect(beforeWave(game, 9)).toBeUndefined()
  game.record[0].command = { op: 'upgrade', site: 0 }
  expect(beforeWave(game, 2)).toBeUndefined()
})

test('即使在九波后漏怪，卖塔、超额、出招、合波或重复点灯也不提供沿用前八波', () => {
  const { miss } = trial('meadow')
  const id = 'prism-meadow'
  for (const change of [
    { record: [...miss.record, { tick: miss.tick - 1, command: { op: 'sell' as const, site: 0 } }] },
    { lastRush: 6 },
    { hero: { ...miss.hero, casts: 1 } },
    { towers: miss.towers.map((tower) => ({ ...tower, spent: tower.spent + 1 })) },
    { stats: { ...miss.stats, lights: 2 } },
    { stats: { ...miss.stats, firstLeakWave: 8 } },
    { level: { ...miss.level } },
  ]) {
    const game = Object.assign(new Battle(miss.level), miss, change)
    expect(meadowRetryWave(game, id)).toBeUndefined()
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

  // 同一阵容只改点灯时机。两局都在第 5221 步三星获胜，提前一步点灯会错过最后一击。
  const opening = miss.record.filter(({ command }) => command.op !== 'light')
  for (const [offset, duration] of [
    [460, 180],
    [459, 181],
  ]) {
    const start = miss.launchedAt + offset
    const game = resume(miss, start, opening)
    issue(game, { op: 'light', site: 5 })
    const exact = resume(game, start)
    advance(exact, duration)
    expect(exact).toMatchObject({ tick: 5221, phase: 'won', stars: 3 })
    expect(exact.tick - start).toBe(duration)
    expect(prismStatus(exact)?.state).toBe(duration === LIGHT.ticks ? 'achieved' : 'missed')
    expect(evaluateAchievements({}, exact)['prism-ruins']).toBe(Number(duration === LIGHT.ticks))
  }
})

test('单灯挑战耗尽次数后提示保留萤火，退出追踪或失去资格后不再误报', () => {
  for (const id of ['meadow', 'marsh', 'ruins']) {
    const { pass } = trial(id)
    const game = resume(pass, pass.tick - 1)
    expect(lampLimit(game, `prism-${id}`)).toContain('1 次点灯已用完')
    expect(lampLimit(game)).toBeUndefined()
    game.hearts--
    expect(lampLimit(game, `prism-${id}`)).toBeUndefined()
  }
})

test('古树第 179 步仍需等待，第 180 步可为另一座塔点灯', () => {
  const { pass } = trial('sanctum')
  const [first, last] = pass.record.slice(-2)
  const game = resume(pass, first.tick)
  expect(prismStatus(game)?.summary).toBe('6 秒后点另一塔 · 剩 12 秒')
  expect(lampLimit(game, 'prism-sanctum')).toBe('6 秒后点另一塔 · 剩 12 秒')
  advance(game, LIGHT.ticks - 1)
  expect(prismStatus(game)?.summary).toContain('1 秒后')
  game.step()
  expect(prismStatus(game)?.summary).toBe('可点另一塔 · 剩 6 秒')
  const same = resume(game, game.tick)
  issue(same, first.command)
  expect(prismStatus(same)?.reason).toContain('同一座塔')
  issue(game, last.command)
  expect(prismStatus(game)).toMatchObject({ state: 'tracking', summary: '点灯 2/2 · 剩 6 秒' })
  expect(lampLimit(game, 'prism-sanctum')).toContain('2 次点灯已用完')
  expect(lampLimit(game, 'ember-reserve')).toContain('留下 3 枚萤火')
})

test('古树首灯后恰好 12 秒胜利可达成，超过一步便失效', () => {
  const { pass } = trial('sanctum')
  const opening = pass.record.filter(({ command }) => command.op !== 'light')
  for (const [offset, duration] of [
    [226, 360],
    [225, 361],
  ]) {
    const first = pass.launchedAt + offset
    const second = pass.launchedAt + 452
    const game = resume(pass, first, opening)
    issue(game, { op: 'light', site: 3 })
    advance(game, second - first)
    issue(game, { op: 'light', site: 2 })
    const restored = resume(game, second)
    advance(restored, first + 12 * HZ - second)
    expect(prismStatus(restored)?.state).toBe(duration === 360 ? 'achieved' : 'tracking')
    if (duration === 361) {
      restored.step()
      expect(prismStatus(restored)).toMatchObject({ state: 'missed', reason: '首次点灯已超过 12 秒' })
    }
    expect(restored.phase).toBe('won')
    expect(restored.stars).toBe(3)
    expect(restored.tick - first).toBe(duration)
    expect(evaluateAchievements({}, restored)['prism-sanctum']).toBe(Number(duration === 360))
  }
})
