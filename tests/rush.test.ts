import { describe, expect, it } from 'vitest'
import { evaluateAchievements, medalStatus, prismStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS } from '../src/core/content'
import { type Command, HZ } from '../src/core/types'
import { readMedalProof } from '../src/player/proof'
import { Checkpoints, RUN_KEY } from '../src/storage/checkpoint'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'
import { classicPrisms } from './classic-records'

const launch = { op: 'launch' } as const
const rush = { op: 'rush' } as const
const build = { op: 'build', kind: 'pod', site: 0 } as const
const clear = { op: 'focus', target: { type: 'crystal', site: 1 } } as const

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function advance(game: Battle, steps: number) {
  for (let i = 0; i < steps; i++) game.step()
}

function until(game: Battle, ready: () => boolean) {
  for (let i = 0; i < 300 * HZ && !ready(); i++) game.step()
  expect(ready()).toBe(true)
}

// 第一波分两批，相隔两秒。蜜晶在塔旁，点名后的第一发就能清掉。
function arena(length = 720) {
  return new Battle({
    ...LEVELS[0],
    paths: [
      [
        { x: 0, y: 0 },
        { x: length, y: 0 },
      ],
    ],
    sites: [
      { x: 0, y: 105 },
      { x: 0, y: 125, crystal: { hp: 1, gold: 20 } },
    ],
    waves: [[0, 2 * HZ], [0], [0], [0]].map((times) => ({
      title: '玻璃螯',
      groups: times.map((at) => ({ kind: 'crab', count: 1, at, gap: 1, path: 0 })),
    })),
  })
}

function field({ tick, towers, enemies, focus, hero, shots, stats, gold, sparks, hearts }: Battle) {
  return { tick, towers, enemies, focus, hero, shots, stats, gold, sparks, hearts }
}

describe('提前迎战', () => {
  it.each([
    { order: '先清晶', late: false },
    { order: '先出齐', late: true },
  ])('$order，两个条件都满足后再等一秒，暂停和连点不重复开波', ({ late }) => {
    const game = arena()
    expect(game.command(rush).ok).toBe(false)
    if (!late) issue(game, build, clear)
    issue(game, launch)
    advance(game, late ? 3 * HZ : 2 * HZ)
    expect(game.enemies).toHaveLength(late ? 2 : 1)
    expect(game.crystals).toHaveLength(late ? 1 : 0)
    expect(game.allowsRush).toBe(!late)
    expect(game.command(rush).ok).toBe(false)
    if (late) issue(game, build, clear)
    game.step()
    expect(game.crystals).toHaveLength(0)
    expect(game.enemies).toHaveLength(2)
    expect(game.allowsRush).toBe(true)
    advance(game, HZ - 1)
    expect(game.canRush).toBe(false)
    expect(game.command(rush).ok).toBe(false)
    game.step()
    expect(game.canRush).toBe(true)
    expect(game.command(launch).ok).toBe(false)
    issue(game, { op: 'pause' })
    const tick = game.tick
    advance(game, HZ)
    expect(game.canRush).toBe(true)
    expect(game.command(rush).ok).toBe(false)
    issue(game, { op: 'resume' }, rush)
    expect(game.command(rush).ok).toBe(false)
    expect(game.record.filter(({ command }) => command.op === 'rush')).toEqual([{ tick, command: rush }])
    expect(game).toMatchObject({ wave: 2, lastRush: 2, launchedAt: tick, allowsRush: false })
  })

  it('最后一只在等待期内离场，休息时仍按普通方式开波', () => {
    const game = arena(ENEMIES.crab.speed)
    issue(game, build, clear, launch)
    advance(game, 3 * HZ + 1)
    expect(game).toMatchObject({ phase: 'break', enemies: [], canRush: false, allowsRush: false })
    expect(game.command(rush).ok).toBe(false)
    issue(game, launch)
    expect(game).toMatchObject({ wave: 2, lastRush: 0 })
  })

  it('保留旧怪、护盾、减速、点名、在途弹道和加速，下一步才加入新怪', () => {
    const game = arena()
    issue(game, build, clear, launch)
    until(game, () => game.canRush)
    const target = { type: 'enemy', id: game.enemies[1].id } as const
    issue(game, { op: 'focus', target }, { op: 'light', site: 0 }, { op: 'hero', hero: 'wei' })
    game.step()
    until(game, () => game.shots.length > 0)
    expect(game.shots[0].target).toEqual(target)
    expect(game.enemies[1].slow).toBeGreaterThan(0)
    expect(game.enemies[1].shield).toBeGreaterThan(0)
    expect(game.towers[0].litUntil).toBeGreaterThan(game.tick)
    const before = structuredClone(field(game))
    game.drain()
    issue(game, rush)
    expect(field(game)).toEqual(before)
    expect(game.drain()).toEqual([expect.objectContaining({ type: 'wave', amount: 2 })])
    game.step()
    expect(game.enemies.map((enemy) => enemy.id)).toEqual([1, 2, 3])
    expect(game.enemies[2].born).toBe(before.tick + 1)
    until(game, () => game.stats.hits > before.stats.hits)
    expect(game.enemies[1].shield).toBeLessThan(before.enemies[1].shield ?? 0)
  })

  it('合波未守完不能叫第三波，正常开波后恢复机会，末波和结算后不再开放', () => {
    const game = arena()
    issue(game, build, clear, launch)
    until(game, () => game.canRush)
    issue(game, rush)
    advance(game, HZ + 1)
    expect(game.enemies).toHaveLength(3)
    expect(game.canRush).toBe(false)
    expect(game.command(rush).ok).toBe(false)
    until(game, () => game.wave === 3)
    advance(game, HZ + 1)
    expect(game.canRush).toBe(true)
    until(game, () => game.wave === 4)
    advance(game, HZ + 1)
    expect(game).toMatchObject({ phase: 'active', canRush: false })
    expect(game.command(rush).ok).toBe(false)
    until(game, () => game.phase === 'lost')
    expect(game.command(rush).ok).toBe(false)
  })
})

describe('提前迎战的续玩和奖章', () => {
  const level = LEVELS[0]
  const plan = campaign.meadow[0]
  const baseline = simulate(level, {
    ...plan,
    purchases: plan.purchases.slice(0, 6),
    lights: [{ wave: 10, offset: 11 * HZ, site: 2 }],
  })

  function meadow(rules: 'current' | 'classic' = 'current') {
    const source = rules === 'classic' ? classicPrisms[0] : baseline
    const game = new Battle(level, source.seed, rules)
    for (const { tick, command } of source.record) {
      if (command.op === 'light') break
      advance(game, tick - game.tick)
      issue(game, command)
    }
    until(game, () => game.canRush)
    return game
  }

  it.each([
    { version: 1, hero: false, wrong: 3 },
    { version: 2, hero: true, wrong: 3 },
    { version: 3, hero: false, wrong: 1 },
    { version: 3, hero: true, wrong: 2 },
    { version: 5, hero: false, wrong: 4 },
    { version: 5, hero: true, wrong: 4 },
  ])('v$version 续玩并保留普通目标，误标为 v$wrong 则保留原档', ({ version, hero, wrong }) => {
    const data = new Map<string, string>()
    const port = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    }
    const game = meadow(version === 5 ? 'current' : 'classic')
    if (hero) issue(game, { op: 'hero', hero: 'wei' })
    if (version >= 3) issue(game, rush)
    new Checkpoints(port).save(game, 2, 'honey-harvest')
    const raw = JSON.parse(data.get(RUN_KEY) ?? '{}')
    expect(raw.version).toBe(version)
    const loaded = new Checkpoints(port).load()
    if (!loaded) throw new Error('应能复演晴风草甸')
    expect(loaded).toMatchObject({ speed: 2, tracking: 'honey-harvest' })
    expect(loaded.game.level).toBe(game.level)
    expect(loaded.game.record).toEqual(game.record)
    expect(loaded.game.lastRush).toBe(game.lastRush)
    expect(loaded.game.canRush).toBe(game.canRush)
    expect(field(loaded.game)).toEqual(field(game))
    advance(loaded.game, HZ)
    advance(game, HZ)
    expect(field(loaded.game)).toEqual(field(game))

    const invalid = JSON.stringify({ ...raw, version: wrong })
    data.set(RUN_KEY, invalid)
    const blocked = new Checkpoints(port)
    expect(blocked.load()).toBeUndefined()
    expect(blocked.warning).toContain('已保留原档')
    blocked.save(game, 1)
    blocked.clear(game)
    expect(data.get(RUN_KEY)).toBe(invalid)
  })

  it.each([
    { mode: '正常开波', early: false },
    { mode: '提前迎战', early: true },
  ])('$mode，同一套 720 金三星阵容核对普通奖章、炫彩资格及凭证', ({ early }) => {
    const game = meadow()
    if (early) {
      issue(game, rush)
      expect(game.sparks).toBe(4)
      expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '已提前迎战' })
    }
    until(game, () => game.wave === 10)
    advance(game, 11 * HZ)
    issue(game, { op: 'light', site: 2 })
    until(game, () => game.phase === 'won')
    expect(game.command(rush).ok).toBe(false)
    expect(game.towers.reduce((sum, tower) => sum + tower.spent, 0)).toBe(720)
    expect(game.stars).toBe(3)
    expect(medalStatus(game, 'honey-harvest')?.state).toBe('achieved')
    expect(evaluateAchievements({}, game)).toMatchObject({
      'first-trio': 3,
      'honey-harvest': 4,
      'prism-meadow': early ? 0 : 1,
    })
    const medal = { id: 'prism-meadow', levelId: level.id }
    const proof = { version: 5, ...medal, seed: game.seed, tick: game.tick, record: game.record }
    expect(Boolean(readMedalProof(proof, medal))).toBe(!early)
  })
})
