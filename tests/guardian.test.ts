import { describe, expect, it } from 'vitest'
import { evaluateAchievements, prismStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { FixedClock } from '../src/core/clock'
import { ENEMIES, LEVELS } from '../src/core/content'
import {
  AWM_SNIPE,
  GUARD_ATTACKS,
  GUARD_RANGE,
  HERO_COOLDOWN,
  HERO_IDS,
  type HeroId,
} from '../src/core/hero'
import { type Command, type EnemyKind, HZ } from '../src/core/types'
import { towerRecord } from '../src/player/proof'
import { Checkpoints, isCommand, RUN_KEY } from '../src/storage/checkpoint'

function field(leader: HeroId, kinds: EnemyKind[], length = GUARD_RANGE, hpScale = 1) {
  return new Battle(
    {
      ...LEVELS[0],
      paths: [
        [
          { x: 0, y: 0 },
          { x: length, y: 0 },
        ],
      ],
      sites: [
        { x: 195, y: 20 },
        { x: 50, y: 40, crystal: { hp: 1000, gold: 5 } },
      ],
      hpScale,
      waves: [
        {
          title: '守灯',
          groups: kinds.map((kind) => ({ kind, path: 0, at: 0, count: 1, gap: 1 })),
        },
      ],
    },
    10086,
    'current',
    leader,
  )
}

const launch = { op: 'launch' } as const
const snipe = { op: 'hero', hero: 'king' } as const
const rest = { op: 'guard', resting: true } as const
const fight = { op: 'guard', resting: false } as const
const pause = { op: 'pause' } as const
const resume = { op: 'resume' } as const
const pick = (id: number) => ({ op: 'focus', target: { type: 'enemy', id } }) as const

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function dataStore() {
  const data = new Map<string, string>()
  const checkpoints = new Checkpoints({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  })
  return { data, checkpoints }
}

describe('守灯普攻', () => {
  it.each(HERO_IDS)('%s 进圈才开火，按间隔连击，暂停冻结，守灯与技能相互独立', (leader) => {
    const game = field(leader, ['turtle'], GUARD_RANGE + 1)
    issue(game, launch)
    game.step()
    expect(game.hero.id).toBeUndefined()
    expect(game.hero.guard?.shots).toBe(0)
    game.step()
    const attack = GUARD_ATTACKS[leader]
    expect(game.hero).toMatchObject({
      id: leader,
      readyAt: 0,
      casts: 0,
      guard: {
        leader,
        shots: 1,
        damage: attack.power,
        last: { id: 1, tick: 2, damage: attack.power },
      },
    })
    expect(game.towers).toHaveLength(0)
    expect(game.crystals[0].hp).toBe(1000)
    expect(game.stats.shots).toBe(0)
    issue(game, pause)
    for (let i = 0; i < 2 * attack.interval; i++) game.step()
    expect(game.tick).toBe(2)
    issue(game, resume)
    for (let i = 1; i < attack.interval; i++) game.step()
    expect(game.hero.guard?.shots).toBe(1)
    game.step()
    expect(game.hero.guard?.shots).toBe(2)
    expect(game.enemies[0].hp).toBe(ENEMIES.turtle.hp - 2 * attack.power)
    expect(game.command({ op: 'hero', hero: leader === 'king' ? 'guo' : 'king' }).ok).toBe(false)
    issue(game, { op: 'hero', hero: leader })
    expect(game.hero.readyAt).toBe(game.tick + HERO_COOLDOWN)
    expect(game.stats.lights).toBe(0)
    expect(game.gold).toBe(game.level.gold)
    expect(towerRecord(game)).toBeUndefined()
  })

  it('M14 不越界，AWM 可狙击远处点名目标，单发扣甲，不补枪，冷却结束仍是狙击', () => {
    const game = field('king', ['turtle', 'snail'], 6000)
    issue(game, launch)
    expect(game.command(snipe).ok).toBe(false)
    game.step()
    issue(game, pick(2), snipe)
    expect(game.hero.last).toMatchObject({ skill: 'awm', targets: [{ id: 2 }] })
    game.step()
    expect(game.hero.last?.impact).toMatchObject({ damage: 153, hits: 1, tick: 2 })
    expect(game.enemies[1].hp).toBe(7)
    expect(game.enemies[0].hp).toBe(310)
    expect(game.hero.guard?.shots).toBe(0)
    for (let i = 2; i < HERO_COOLDOWN; i++) game.step()
    expect(game.hero.last?.followed).toBeUndefined()
    expect(game.command(snipe).ok).toBe(false)
    game.step()
    issue(game, pick(1), snipe)
    game.step()
    expect(game.hero.last?.impact?.damage).toBe(AWM_SNIPE.power)
    expect(game.hero.casts).toBe(2)
  })

  it('M14 就近守灯并按点名转火，盾和生命分开结算，不占用大招', () => {
    const game = field('king', ['turtle', 'crab'])
    issue(game, launch)
    game.step()
    expect(game.hero.guard?.last?.id).toBe(1)
    issue(game, pick(2))
    for (let i = 0; i < 15; i++) game.step()
    expect(game.hero.guard?.last).toMatchObject({ id: 2, damage: 8 })
    expect(game.enemies[1]).toMatchObject({ hp: 130, shield: 72 })
    issue(game, snipe)
    game.step()
    expect(game.hero.last?.impact).toMatchObject({ hits: 1, shield: 72, damage: 88 })
    expect(game.hero.guard?.damage).toBe(16)
  })

  it('同伴在途范围弹即将炸到两只时暂缓补刀，临近越线则直接拦截', () => {
    for (const length of [GUARD_RANGE, 24]) {
      const game = field('king', ['puff', 'puff'], length, 0.1)
      issue(game, rest, { op: 'build', site: 0, kind: 'nut' }, launch)
      game.step()
      expect(game.shots).toHaveLength(1)
      issue(game, fight)
      game.step()
      if (length === 24) {
        expect(game.hero.guard?.shots).toBe(1)
        expect(game.stats.kills).toBe(1)
      } else {
        for (let i = 0; i < 12; i++) game.step()
        expect(game.hero.guard?.shots).toBe(0)
        expect(game.stats.kills).toBe(2)
        expect(game.stars).toBe(2)
      }
    }
  })

  it('低帧、高帧与 2× 在同一步的生命、护盾、普攻、技能和经济一致', () => {
    function sample(fps: number, speed: 1 | 2) {
      const game = new Battle(LEVELS[0], 7, 'current', 'king')
      const clock = new FixedClock()
      issue(game, launch)
      for (let i = 0; i < (22 * fps) / speed; i++)
        clock.advance(1000 / fps, speed, () => {
          if (game.tick === 145) issue(game, pick(3), snipe)
          game.step()
        })
      expect(game.tick).toBe(660)
      expect(game.hero.guard?.shots).toBeGreaterThan(1)
      return game
    }
    const reference = sample(60, 1)
    for (const fps of [10, 30, 120]) expect(sample(fps, 2)).toEqual(reference)
  })
})

describe('守灯断点和炫彩', () => {
  it('普攻已参战后不能追溯成纯塔，操作记录不逐枪膨胀', () => {
    const game = new Battle(LEVELS[0], 10086, 'current', 'xu')
    issue(game, launch)
    for (let i = 0; i < 500; i++) game.step()
    expect(game.hero.guard?.shots).toBeGreaterThan(1)
    expect(game.record).toHaveLength(1)
    expect(prismStatus(game)?.state).toBe('missed')
    expect(prismStatus(game)?.reason).toContain('普攻')
    issue(game, pause, rest)
    const { data, checkpoints } = dataStore()
    checkpoints.save(game, 2, 'prism-meadow')
    expect(JSON.parse(data.get(RUN_KEY) ?? '{}')).toMatchObject({ version: 4, guardian: 'xu' })
    const restored = checkpoints.load()
    expect(restored?.game.hero).toEqual(game.hero)
    expect(restored?.game.enemies).toEqual(game.enemies)
    expect(restored?.game.hearts).toBe(game.hearts)
    expect(restored?.game.paused).toBe(false)
    expect(restored?.tracking).toBe('prism-meadow')
    expect(restored?.speed).toBe(2)
    expect(game.command(resume).ok).toBe(true)
    expect(game.command({ op: 'hero', hero: 'xu' }).ok).toBe(false)
    expect(evaluateAchievements({}, game)['prism-meadow'] ?? 0).toBe(0)
  })

  it('追踪副本丢失、损坏或滞后时，断点中的休战决定优先，取消后也不会错误恢复', () => {
    const { data, checkpoints } = dataStore()
    const game = new Battle(LEVELS[0], 10086, 'current', 'wei')
    issue(game, launch)
    for (let i = 0; i < 390; i++) game.step()
    issue(game, pause)
    checkpoints.save(game, 1, 'one-variety')
    const old = data.get('project10086.watch') as string
    issue(game, rest)
    checkpoints.save(game, 1, 'prism-meadow')
    const fresh = data.get('project10086.watch') as string
    for (const stale of [undefined, 'meadow:bad', old]) {
      if (stale) data.set('project10086.watch', stale)
      else data.delete('project10086.watch')
      const run = checkpoints.load()
      expect(run?.tracking).toBe('prism-meadow')
      for (let i = 0; i < HZ; i++) run?.game.step()
      expect(run?.game.hero.guard?.shots).toBe(0)
    }
    issue(game, fight)
    checkpoints.save(game, 1)
    data.set('project10086.watch', fresh)
    expect(checkpoints.load()?.tracking).toBeUndefined()
  })

  it('出战人、版本字段、休战命令的形状都须验证，非法原档不覆盖', () => {
    const { data, checkpoints } = dataStore()
    const game = new Battle(LEVELS[0], 10086, 'current', 'king')
    issue(game, rest, launch)
    game.step()
    checkpoints.save(game, 1, 'prism-meadow')
    const raw = JSON.parse(data.get(RUN_KEY) ?? '{}')
    expect(isCommand(rest, game.level)).toBe(false)
    expect(isCommand(rest, game.level, true, true)).toBe(false)
    for (const changes of [
      { guardian: 7 },
      { guardian: 'stranger' },
      { guardian: null },
      { version: 3 },
      { bonus: 12 },
      { record: [{ tick: 0, command: { op: 'guard', resting: 1 } }, ...raw.record] },
    ]) {
      const invalid = JSON.stringify({ ...raw, ...changes })
      data.set(RUN_KEY, invalid)
      expect(checkpoints.load()).toBeUndefined()
      checkpoints.save(game, 2)
      expect(data.get(RUN_KEY)).toBe(invalid)
    }
  })
})
