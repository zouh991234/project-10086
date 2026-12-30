import { beforeAll, expect, test } from 'vitest'
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  medalStatus,
  prismStatus,
  tracksLevel,
} from '../src/achievements'
import { Battle } from '../src/core/battle'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { type Command, HZ, type Level, type RecordEntry } from '../src/core/types'
import { prismTrials } from '../tools/achievement-trials'
import { campaign } from '../tools/campaign-plans'
import { type Strategy, simulate } from '../tools/strategies'

const medals = ACHIEVEMENTS.filter(({ category }) => category !== 'journey')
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

// 停在指定步的第一条指令之前，后续可在同一局比较调整前后的追踪结果。
function replay(level: Level, record: RecordEntry[], tick: number) {
  const game = new Battle(level)
  let index = 0
  for (let i = 0; i < tick; i++) {
    while (record[index]?.tick === i) issue(game, record[index++].command)
    game.step()
    game.drain()
  }
  expect(game.tick).toBe(tick)
  return game
}

function lastStep(level: Level, plan: Strategy) {
  const run = simulate(level, plan)
  return replay(level, run.record, run.ticks - 1)
}

test('仅本关具备条件的单局奖章可追踪，旅程、陌生奖章和工坊副本不参与', () => {
  const all = LEVELS.map(({ id }) => id)
  const eligible: Record<string, string[]> = {
    'honey-harvest': all.filter((id) => id !== 'grotto'),
    'firefly-parade': all,
    'pod-pair': ['meadow', 'mill', 'brook', 'hive', 'nocturne', 'grotto', 'marsh', 'ruins', 'sanctum'],
    'frost-burst': ['meadow', 'falls'],
    'wind-neighbors': ['grotto'],
    'distant-glow': ['marsh', 'sanctum'],
    'early-harvest': all,
    'second-spring': all,
    'one-variety': all,
  }
  expect(medals).toHaveLength(20)
  for (const level of LEVELS) {
    const game = new Battle(level)
    const copy = new Battle({ ...level })
    for (const { id, name, description, levelId, category } of ACHIEVEMENTS) {
      const expected =
        category !== 'journey' && (levelId ? levelId === level.id : eligible[id].includes(level.id))
      expect(tracksLevel(id, level), `${level.id} ${id}`).toBe(expected)
      const status = medalStatus(game, id)
      if (expected) expect(status).toMatchObject({ id, name, description, state: 'tracking' })
      else expect(status).toBeUndefined()
      expect(tracksLevel(id, copy.level)).toBe(false)
      expect(medalStatus(copy, id)).toBeUndefined()
    }
    expect(tracksLevel('unknown', level)).toBe(false)
    expect(medalStatus(game, 'unknown')).toBeUndefined()
    expect(medalStatus(game, `prism-${level.id}`)).toEqual(prismStatus(game))
  }
})

test.each([9, 10])('第 %i 关的旧塔池不能追踪双荚，新塔池可以，工坊副本不授予', (stage) => {
  const index = stage - 1
  const id = 'pod-pair'
  expect(tracksLevel(id, CLASSIC_LEVELS[index])).toBe(false)
  expect(tracksLevel(id, LEVELS[index])).toBe(true)
  expect(tracksLevel(id, { ...CLASSIC_LEVELS[index] })).toBe(false)
  expect(tracksLevel('one-variety', CLASSIC_LEVELS[index])).toBe(true)
  expect(tracksLevel('one-variety', { ...CLASSIC_LEVELS[index] })).toBe(false)
})

test('一枝成林只看塔种、三星与开战后的出售，同一步重摆和开波按指令顺序区分', () => {
  const id = 'one-variety'
  const game = new Battle(LEVELS[1])
  const pod = { op: 'build', site: 4, kind: 'pod' } as const
  const quill = { op: 'build', site: 2, kind: 'quill' } as const
  issue(game, pod, quill)
  expect(medalStatus(game, id)).toMatchObject({ state: 'adjust', reason: '只能使用一种塔' })
  issue(game, { op: 'sell', site: 2 }, { op: 'launch' })
  expect(medalStatus(game, id)).toMatchObject({ state: 'tracking', summary: '塔种 1/1 · 无伤 · 蜜晶 0/4' })
  expect(game.command({ op: 'sell', site: 2 }).ok).toBe(false)
  expect(medalStatus(game, id)?.state).toBe('tracking')
  issue(game, { op: 'sell', site: 4 }, pod)
  expect(game.tick).toBe(0)
  expect(medalStatus(game, id)).toMatchObject({ state: 'missed', reason: '开战后卖过塔' })
  expect(medalStatus(game, 'pod-pair')?.state).toBe('tracking')

  const mixed = new Battle(LEVELS[1])
  issue(mixed, pod, { op: 'launch' }, quill)
  expect(medalStatus(mixed, id)).toMatchObject({ state: 'missed', reason: '只能使用一种塔' })
  const meadow = new Battle(LEVELS[0])
  issue(meadow, pod, { op: 'build', site: 2, kind: 'pod' }, { op: 'launch' })
  expect(medalStatus(meadow, id)?.summary).toBe('塔种 1/1 · 无伤 · 蜜晶 0/4')
  expect(prismStatus(meadow)?.summary).toContain('720 金')
})

test('受损仍可取得精通，三星挑战失效，败局不发奖', () => {
  const { miss } = trial('meadow')
  const game = replay(miss.level, miss.record, miss.tick - 1)
  expect(medalStatus(game, 'honey-harvest')).toMatchObject({ state: 'tracking', summary: '打碎蜜晶 4/4' })
  game.step()
  expect(game.stars).toBe(2)
  expect(medalStatus(game, 'honey-harvest')?.state).toBe('achieved')
  expect(medalStatus(game, 'second-spring')?.reason).toContain('星灯已受损')
  expect(medalStatus(game, 'pod-pair')?.state).toBe('missed')
  expect(game.drain().some(({ type }) => type === 'won')).toBe(true)

  const empty = new Battle(LEVELS[0])
  issue(empty, { op: 'launch' })
  for (let i = 0; i < 60 * HZ && !empty.stats.leaks; i++) empty.step()
  expect(medalStatus(empty, 'one-variety')?.state).toBe('missed')
  expect(medalStatus(empty, 'honey-harvest')?.state).toBe('tracking')
  for (let i = 0; i < 60 * HZ && empty.phase !== 'lost'; i++) empty.step()
  expect(medalStatus(empty, 'honey-harvest')?.state).toBe('missed')
})

test('趁露未干能在第二波歇息时清完，第三波开始后补清也不能挽回', () => {
  const { pass } = trial('grotto')
  const focus = pass.record.filter(({ command }) => command.op === 'focus').at(-1)
  if (!focus) throw new Error('缺少最后一次清晶操作')
  // 保留同一步的建塔，只推迟清晶指令，确保两种打法都能无伤进入第二波歇息。
  const record = pass.record.filter((entry) => entry !== focus)
  for (const late of [false, true]) {
    const game = replay(pass.level, record, focus.tick + 1)
    for (let i = 0; i < 90 * HZ && !(game.wave === 2 && game.phase === 'break'); i++) game.step()
    expect(game.phase).toBe('break')
    expect(game.crystals).toHaveLength(1)
    expect(game.hearts).toBe(game.level.hearts)
    expect(medalStatus(game, 'early-harvest')?.state).toBe('tracking')
    if (late) {
      issue(game, { op: 'launch' })
      expect(medalStatus(game, 'early-harvest')?.reason).toBe('第 3 波前未清完蜜晶')
    }
    issue(game, { op: 'light', site: 1 }, focus.command)
    for (let i = 0; i < 30 * HZ && game.crystals.length; i++) game.step()
    expect(game.stats.clearWave).toBe(late ? 3 : 2)
    expect(medalStatus(game, 'early-harvest')?.state).toBe(late ? 'missed' : 'tracking')
  }
})

test('原地生根与长坡箭雨按在场塔刷新，出售仍可补建，通关才授予', () => {
  const game = lastStep(LEVELS[1], campaign.mill[0])
  expect(medalStatus(game, 'second-spring')?.summary).toBe('原蜜晶位建塔 2/2')
  expect(medalStatus(game, 'quill-row')?.summary).toBe('满级棘羽矢 2/2')
  issue(game, { op: 'sell', site: 9 })
  expect(medalStatus(game, 'second-spring')).toMatchObject({
    state: 'tracking',
    summary: '原蜜晶位建塔 1/2',
  })
  expect(medalStatus(game, 'quill-row')).toMatchObject({ state: 'tracking', summary: '满级棘羽矢 1/2' })
  issue(game, { op: 'build', site: 9, kind: 'pod' })
  game.step()
  expect(medalStatus(game, 'second-spring')?.state).toBe('achieved')
  expect(medalStatus(game, 'quill-row')?.state).toBe('missed')
})

test('余光抵岸允许一级逐光盏和灯光过期，受光塔售出后原位补塔不继承，二次点灯失效', () => {
  const { miss } = trial('marsh')
  const light = miss.record.find(({ command }) => command.op === 'light')
  if (!light) throw new Error('缺少点灯操作')
  const game = replay(miss.level, miss.record, light.tick)
  issue(game, { op: 'sell', site: 4 }, { op: 'build', site: 4, kind: 'prism' }, light.command)
  const id = 'distant-glow'
  expect(medalStatus(game, id)).toMatchObject({ state: 'tracking', summary: '点灯 1/1 · 受光 4/4' })
  for (let i = 0; i <= 2 * HZ; i++) game.step()
  const relay = game.towers.find(({ litUntil }) => litUntil && litUntil < game.tick)
  if (!relay) throw new Error('未找到余光已过期的塔')
  expect(medalStatus(game, id)?.state).toBe('tracking')
  issue(game, { op: 'sell', site: relay.site }, { op: 'build', site: relay.site, kind: 'pod' })
  expect(medalStatus(game, id)).toMatchObject({ state: 'missed', summary: '点灯 1/1 · 受光 3/4' })
  issue(game, light.command)
  expect(medalStatus(game, id)?.reason).toBe('只能点灯 1 次')
  expect(medalStatus(miss, id)?.state).toBe('achieved')
})

test('留给春天的光计入尚未打碎的蜜晶，花掉第三枚萤火才失去资格', () => {
  const level = LEVELS[9]
  const run = simulate(level, campaign.sanctum[1])
  const lights = run.record.filter(({ command }) => command.op === 'light')
  const first = replay(level, run.record, lights[0].tick + 1)
  expect(first.sparks).toBeLessThan(3)
  expect(first.crystals.length).toBeGreaterThan(0)
  expect(medalStatus(first, 'ember-reserve')?.state).toBe('tracking')
  const game = replay(level, run.record, lights[2].tick)
  expect(game.sparks + game.crystals.length).toBe(3)
  expect(medalStatus(game, 'ember-reserve')?.state).toBe('tracking')
  issue(game, lights[2].command)
  expect(medalStatus(game, 'ember-reserve')).toMatchObject({
    state: 'missed',
    reason: '最多只能留 2 枚萤火',
  })
})

const bridge: Strategy = {
  ...campaign.brook[0],
  purchases: campaign.brook[0].purchases.filter(([site]) => site !== 3),
  lights: [],
}

test('三哨守双桥分别限制塔数、出售与点灯', () => {
  for (const [command, reason] of [
    [{ op: 'build', site: 3, kind: 'pod' }, '塔数超过 3 座'],
    [{ op: 'sell', site: 2 }, '开战后卖过塔'],
    [{ op: 'light', site: 2 }, '本关要求全程不点灯'],
  ] as const) {
    const game = lastStep(LEVELS[2], bridge)
    expect(medalStatus(game, 'bridge-watch')?.state).toBe('tracking')
    issue(game, command)
    expect(medalStatus(game, 'bridge-watch')).toMatchObject({ state: 'missed', reason })
  }
})

test('主线、三哨和炫彩正反例覆盖 20 枚单局奖章，追踪结果与原结算逐项一致', () => {
  const earned = new Set<string>()
  function verify(game: Battle) {
    const progress = evaluateAchievements({}, game)
    for (const { id, target } of medals) {
      const achieved = progress[id] >= target
      if (achieved) earned.add(id)
      const status = medalStatus(game, id)
      if (!status) expect(achieved, id).toBe(false)
      else expect(status.state, `${game.level.id} ${id}`).toBe(achieved ? 'achieved' : 'missed')
    }
  }
  for (const { pass, miss } of trials) {
    verify(pass)
    verify(miss)
  }
  for (const level of LEVELS) {
    const plans = campaign[level.id].slice(0, 2)
    if (level.id === 'brook') plans.push(bridge)
    for (const plan of plans) {
      const game = lastStep(level, plan)
      for (const { id } of medals) expect(medalStatus(game, id)?.state).not.toBe('achieved')
      game.step()
      expect(game.phase).toBe('won')
      verify(game)
    }
  }
  expect(earned).toEqual(new Set(medals.map(({ id }) => id)))
})
