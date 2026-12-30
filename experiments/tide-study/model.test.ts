import { expect, test } from 'vitest'
import { LEVELS } from '../../src/core/content'
import { HERO_COOLDOWN } from '../../src/core/hero'
import { Path } from '../../src/core/path'
import { type Group, HZ } from '../../src/core/types'
import { validateLevel } from '../../src/core/validate'
import { type Choice, createTrial, defaultChoice, replay, routes } from './model'

const seeds = [10086, 1, 42, 2026]

test('试航独立于主线，三路同一终点，两阵花相同金币只挪塔位', () => {
  const { battle: battery } = createTrial(defaultChoice)
  const { battle: watch } = createTrial({ ...defaultChoice, preset: 'watch' })
  expect(LEVELS.some(({ id }) => id === battery.level.id)).toBe(false)
  const [short, long, ford] = routes.map((points) => new Path(points).length)
  expect(ford).toBeLessThan(short)
  expect(short).toBeLessThan(long)
  for (const battle of [battery, watch]) {
    expect(validateLevel(battle.level)).toEqual([])
    expect(battle.phase).toBe('ready')
    expect(battle.level.waves).toHaveLength(1)
    expect(battle.level.gold).toBe(1220)
    expect(battle.gold).toBe(0)
    expect(battle.towers.every(({ grade }) => grade === 2)).toBe(true)
    expect(battle.towers.map(({ kind }) => kind).sort()).toEqual([
      'bell',
      'bell',
      'nut',
      'nut',
      'pod',
      'pod',
    ])
  }
  expect(battery.towers).not.toEqual(watch.towers)
})

test('开波前可重选，换桥只改路线，编队、时刻、预算和塔位不变', () => {
  const timetable = ({ kind, at, count, gap }: Group) => ({ kind, at, count, gap })
  for (const scenario of ['surge', 'escort', 'relay'] as const) {
    const a = createTrial({ ...defaultChoice, scenario })
    const b = createTrial({ ...defaultChoice, scenario, bridge: 'long' })
    const { waves: short, ...left } = a.battle.level
    const { waves: long, ...right } = b.battle.level
    expect(left).toEqual(right)
    expect(a.battle.towers).toEqual(b.battle.towers)
    expect(validateLevel(b.battle.level)).toEqual([])
    expect(short[0].groups.map(timetable)).toEqual(long[0].groups.map(timetable))
    expect(short[0].groups.map((group) => group.path)).toEqual([0, 0, 0])
    expect(long[0].groups.map((group) => group.path)).toEqual(scenario === 'escort' ? [1, 2, 1] : [2, 1, 1])
  }
})

test.each(seeds)('种子 %i，两位守灯人不放大招时，最佳桥路和塔阵随战况反转', (seed) => {
  for (const hero of ['guo', 'wei'] as const) {
    for (const preset of ['battery', 'watch'] as const) {
      for (const bridge of ['short', 'long'] as const) {
        const setup = { hero, seed, preset, bridge }
        const surge = replay({ ...setup, scenario: 'surge' })
        const escort = replay({ ...setup, scenario: 'escort' })
        expect(surge.hearts).toBe(bridge === 'short' && preset === 'battery' ? 5 : 0)
        expect(escort.hearts).toBe(bridge === 'long' && preset === 'watch' ? 5 : 0)
        expect(surge.entered).toEqual(bridge === 'short' ? [23, 0, 0] : [0, 20, 3])
        expect(escort.entered).toEqual(bridge === 'short' ? [15, 0, 0] : [0, 14, 1])
        for (const run of [surge, escort]) {
          expect(run.phase).toBe(run.hearts ? 'won' : 'lost')
          expect(run.casts).toEqual([])
          expect(run.tick).toBeGreaterThanOrEqual(15 * HZ)
          expect(run.tick).toBeLessThanOrEqual(38 * HZ)
          expect(run.entered.reduce((a, b) => a + b)).toBe(run.leaks + run.kills + run.onRoad)
          expect(run.leaked.reduce((a, b) => a + b)).toBe(run.leaks)
          expect(run.leaksByEnemy).toHaveLength(run.leaks)
        }
      }
    }
  }
})

test.each(seeds)('两岸急件种子 %i，短渠炮阵和长渠哨阵纯塔均守住，单换桥就失守', (seed) => {
  for (const preset of ['battery', 'watch'] as const) {
    for (const bridge of ['short', 'long'] as const) {
      const trial = createTrial({ ...defaultChoice, scenario: 'relay', preset, bridge, seed })
      expect(trial.battle.command({ op: 'guard', resting: true }).ok).toBe(true)
      expect(trial.launch().ok).toBe(true)
      while (trial.battle.phase === 'active') trial.step()
      const held = bridge === 'short' ? preset === 'battery' : preset === 'watch'
      expect(trial.report()).toMatchObject({
        entered: bridge === 'short' ? [18, 0, 0] : [0, 15, 3],
        guardShots: 0,
        casts: [],
        hearts: held ? 5 : 0,
      })
    }
  }
})

test('两岸急件，短渠哨阵早弹退，长渠炮阵等到岔口聚够四只再群缓', () => {
  const short: Choice = { ...defaultChoice, scenario: 'relay', preset: 'watch' }
  const long: Choice = { ...defaultChoice, scenario: 'relay', bridge: 'long', hero: 'wei' }
  expect(replay(short, [5 * HZ]).hearts).toBe(5)
  expect(replay(short, [8 * HZ]).hearts).toBe(0)
  for (const seconds of [5, 8]) {
    const trial = createTrial(long)
    expect(trial.launch().ok).toBe(true)
    while (trial.battle.tick < seconds * HZ) trial.step()
    expect(trial.cast().ok).toBe(true)
    trial.step()
    expect(trial.battle.hero.last?.impact?.hits).toBe(seconds === 5 ? 2 : 4)
    while (trial.battle.phase === 'active') trial.step()
    expect(trial.report()).toMatchObject({
      hearts: seconds === 5 ? 0 : 5,
      skillHits: seconds === 5 ? 2 : 4,
      skillDamage: 0,
      skillShield: 0,
    })
  }
  expect(replay({ ...long, hero: 'guo' }, [8 * HZ]).hearts).toBe(0)
})

test('灯灭时仍在路上的小兽不算越线，漏怪、灯火和守灯普攻分别与核心事件核对', () => {
  const trial = createTrial({ ...defaultChoice, bridge: 'long' })
  expect(trial.launch().ok).toBe(true)
  expect(trial.report().entered).toEqual([0, 0, 0])
  trial.step()
  expect(trial.report().entered).toEqual([0, 0, 1])
  let cost = 0
  let leaks = 0
  while (trial.battle.phase === 'active') {
    for (const event of trial.step()) {
      if (event.type !== 'leak') continue
      cost += event.amount ?? 0
      leaks++
    }
  }
  expect(cost).toBe(5)
  expect(leaks).toBe(3)
  expect(trial.report()).toMatchObject({
    hearts: 0,
    kills: 10,
    leaked: [0, 3, 0],
    onRoad: 10,
    guardShots: 4,
    guardDamage: 64,
    skillHits: 0,
    skillDamage: 0,
    skillShield: 0,
  })
})

test('金蛋打中剩 21 点生命的岩甲龟时只记实扣，不把普攻加进大招', () => {
  const choice: Choice = { ...defaultChoice, scenario: 'relay', preset: 'watch' }
  expect(replay(choice, [8 * HZ])).toMatchObject({
    guardShots: 4,
    guardDamage: 64,
    skillHits: 1,
    skillDamage: 21,
    skillShield: 0,
  })
})

test('同一桥、同一塔阵和同一英雄，出招时机可单独改变胜负', () => {
  const short: Choice = { ...defaultChoice, preset: 'watch' }
  const long: Choice = { ...defaultChoice, scenario: 'escort', bridge: 'long' }
  expect(replay(short, [2 * HZ]).phase).toBe('won')
  expect(replay(short, [8 * HZ]).phase).toBe('lost')
  expect(replay(long, [5 * HZ]).phase).toBe('lost')
  expect(replay(long, [15 * HZ]).phase).toBe('won')
  expect(replay({ ...long, hero: 'wei' }, [5 * HZ]).phase).toBe('won')
  expect(replay({ ...long, hero: 'wei' }, [15 * HZ]).phase).toBe('lost')
})

test('潮群走长渠时相邻两步弹退仍会漏怪，暮冠走短渠时连放两次也拦不下', () => {
  const choice: Choice = { ...defaultChoice, bridge: 'long', preset: 'watch' }
  for (const tick of [53, 54, 92, 93]) {
    expect(replay({ ...choice, seed: 42 }, [tick]).phase).toBe('lost')
  }
  const short: Choice = { ...defaultChoice, scenario: 'escort' }
  const twice = replay(short, [HZ, HZ + HERO_COOLDOWN])
  expect(twice.phase).toBe('lost')
  expect(twice.casts).toEqual([HZ, HZ + HERO_COOLDOWN])
  expect(twice).toMatchObject({ skillHits: 2, skillDamage: 64, skillShield: 0 })
  expect(replay({ ...short, hero: 'wei' }, twice.casts)).toMatchObject({
    skillHits: 4,
    skillDamage: 0,
    skillShield: 0,
    guardDamage: 54,
  })
})

test('布阵、暂停、冷却和结算拒绝大招，重新选择不会改旧局，按成功步号可复演', () => {
  const input = { ...defaultChoice }
  const trial = createTrial(input)
  input.bridge = 'long'
  expect(trial.choice.bridge).toBe('short')
  expect(trial.cast().ok).toBe(false)
  expect(trial.launch().ok).toBe(true)
  expect(trial.launch().ok).toBe(false)
  expect(trial.cast().ok).toBe(false)
  for (let tick = 0; tick < 2 * HZ; tick++) trial.step()
  const before = trial.report()
  expect(trial.battle.command({ op: 'pause' }).ok).toBe(true)
  expect(trial.cast().ok).toBe(false)
  expect(trial.step()).toEqual([])
  expect(trial.report()).toEqual(before)
  expect(trial.battle.command({ op: 'resume' }).ok).toBe(true)
  expect(trial.cast().ok).toBe(true)
  expect(trial.cast().ok).toBe(false)
  expect(trial.report()).toMatchObject({ skillHits: 0, skillDamage: 0, skillShield: 0 })
  trial.step()
  const impact = trial.report()
  expect(impact).toMatchObject({ skillHits: 1, skillDamage: 32, skillShield: 0 })
  expect(trial.battle.command({ op: 'pause' }).ok).toBe(true)
  trial.step()
  expect(trial.report()).toEqual(impact)
  expect(trial.battle.command({ op: 'resume' }).ok).toBe(true)
  while (trial.battle.phase === 'active') trial.step()
  expect(trial.cast().ok).toBe(false)
  const score = trial.report()
  expect(score).toMatchObject({ guardShots: 0, guardDamage: 0, skillHits: 1, skillDamage: 32, skillShield: 0 })
  expect(score.casts).toEqual([2 * HZ])
  expect(replay(trial.choice, score.casts)).toEqual(score)
  expect(() => replay(trial.choice, [2 * HZ, 3 * HZ])).toThrow()
  expect(() => replay(trial.choice, [100 * HZ])).toThrow()
})
