import { describe, expect, it } from 'vitest'
import { evaluateAchievements, prismStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { CLASSIC_LEVELS, ENEMIES, LEVELS } from '../src/core/content'
import { HERO_COOLDOWN, HERO_IDS, type HeroId, heroBonus, nextHeroSkill } from '../src/core/hero'
import { type Command, type EnemyKind, HZ } from '../src/core/types'
import { readMedalProof } from '../src/player/proof'
import { Checkpoints, isCommand } from '../src/storage/checkpoint'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

const road = (y = 0, length = 6000) => [
  { x: 0, y },
  { x: length, y },
]
const launch = { op: 'launch' } as const
const cast = (hero: HeroId) => ({ op: 'hero', hero }) as const

function arena(
  kinds: EnemyKind[],
  paths = [road()],
  hpScale = 1,
  rules: 'current' | 'classic' = 'current',
) {
  const groups = kinds.map((kind, i) => ({
    kind,
    count: 1,
    gap: 1,
    at: 0,
    path: paths.length === 1 ? 0 : i,
  }))
  return new Battle(
    {
      ...(rules === 'classic' ? CLASSIC_LEVELS[0] : LEVELS[0]),
      paths,
      hpScale,
      available: ['pod', 'bell', 'wax'],
      sites: [
        { x: 0, y: 0 },
        { x: 0, y: 20, crystal: { hp: 500, gold: 1 } },
      ],
      waves: [{ title: '英雄试阵', groups }],
    },
    10086,
    rules,
  )
}

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function advance(game: Battle, steps: number) {
  for (let i = 0; i < steps; i++) game.step()
}

describe('手动出战与充能', () => {
  it.each(HERO_IDS)('%s 首波可用，等待出场、暂停、切换英雄和提前出手均不花次数', (id) => {
    const game = arena(['turtle'])
    expect(game.command(cast(id)).ok).toBe(false)
    issue(game, launch)
    expect(game.command(cast(id)).ok).toBe(false)
    expect(game.record).toHaveLength(1)
    game.step()
    issue(game, cast(id), { op: 'pause' })
    advance(game, 50)
    expect(game.tick).toBe(1)
    expect(game.command(cast(id)).ok).toBe(false)
    issue(game, { op: 'resume' })
    expect(HERO_COOLDOWN).toBe(24 * HZ)
    advance(game, HERO_COOLDOWN - 1)
    expect(game.command(cast(id)).ok).toBe(false)
    game.step()
    expect(game.command(cast(id === 'guo' ? 'xu' : 'guo')).ok).toBe(false)
    expect(game.hero).toMatchObject({ id, casts: 1, readyAt: game.tick })
    issue(game, cast(id))
    expect(game.hero.casts).toBe(2)
    expect(game.record.filter(({ command }) => command.op === 'hero')).toHaveLength(2)
  })

  it('优先点名小兽，点名蜜晶时另找最接近星灯的目标，不打断清障', () => {
    for (const enemyFocus of [true, false]) {
      const game = arena(['turtle', 'turtle'], [road(), road(60, 5900)])
      const target = enemyFocus
        ? ({ type: 'enemy', id: 1 } as const)
        : ({ type: 'crystal', site: 1 } as const)
      issue(game, { op: 'build', kind: 'pod', site: 0 }, launch)
      game.step()
      issue(game, { op: 'focus', target }, cast('guo'))
      expect(game.hero.last?.targets[0].id).toBe(enemyFocus ? 1 : 2)
      const hp = game.crystals[0].hp
      game.step()
      expect(game.focus).toEqual(target)
      expect(game.crystals[0].hp).toBe(hp)
      expect(game.stats.lights).toBe(0)
    }
  })

  it('断点只认有效英雄指令，出手与命中之间恢复也只结算一次', () => {
    const level = LEVELS[0]
    expect(isCommand(cast('king'), level)).toBe(false)
    expect(isCommand(cast('king'), level, true)).toBe(true)
    expect(isCommand({ op: 'hero', hero: 'unknown' }, level, true)).toBe(false)
    expect(isCommand({ ...cast('king'), power: 999 }, level, true)).toBe(false)
    const data = new Map<string, string>()
    const saves = new Checkpoints({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    })
    const game = new Battle(level)
    issue(game, launch)
    game.step()
    saves.save(game, 2)
    expect(JSON.parse(data.get('project10086.run') ?? '{}').version).toBe(5)
    issue(game, cast('king'))
    saves.save(game, 2)
    expect(JSON.parse(data.get('project10086.run') ?? '{}').version).toBe(5)
    const loaded = saves.load()
    if (!loaded) throw new Error(saves.warning)
    game.drain()
    expect(loaded.game).toEqual(game)
    advance(loaded.game, 3)
    advance(game, 3)
    expect(loaded.game).toEqual(game)
    expect(game.stats.damage).toBe(28)
  })

  it('晴风草甸同一套 720 金阵容，扎堆时适合金蛋群袭，暮冠兽落单后适合弹退', () => {
    const level = LEVELS[0]
    const plan = campaign.meadow[0]
    const baseline = simulate(level, {
      ...plan,
      purchases: plan.purchases.slice(0, 6),
      lights: [{ wave: 10, offset: 9 * HZ, site: 2 }],
    })
    expect(baseline).toMatchObject({ spent: 720, stars: 2, hearts: 5 })

    // 每次从头执行同一组成功指令，只在第十波插入一次施放，避免改动清障或点灯时机。
    function stars(hero: HeroId, second: number) {
      const game = new Battle(level, baseline.seed)
      let cursor = 0
      for (let tick = 0; tick < baseline.ticks + 2 * HZ && game.phase !== 'won'; tick++) {
        while (baseline.record[cursor]?.tick === tick) issue(game, baseline.record[cursor++].command)
        if (game.wave === 10 && tick - game.launchedAt === second * HZ) issue(game, cast(hero))
        game.step()
      }
      expect(cursor).toBe(baseline.record.length)
      expect(game.hero.casts).toBe(1)
      expect(prismStatus(game)).toMatchObject({ state: 'missed', reason: '已使用英雄技能' })
      expect(evaluateAchievements({}, game)['prism-meadow']).toBe(0)
      const medal = { id: 'prism-meadow', levelId: level.id }
      const proof = { version: 5, ...medal, seed: game.seed, tick: game.tick, record: game.record }
      expect(readMedalProof(proof, medal)).toBeUndefined()
      return game.stars
    }

    expect(stars('king', 8)).toBe(3)
    expect(stars('king', 20)).toBe(2)
    expect(stars('guo', 8)).toBe(2)
    expect(stars('guo', 20)).toBe(3)
  })
})

describe('唐王郭、徐教授与摸鱼伟', () => {
  it.each(['turtle', 'crown', 'moth'] as const)('金蛋让 %s 沿折线后退，精英和首领只退一半', (kind) => {
    const game = arena(
      [kind],
      [
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 6000 },
        ],
      ],
    )
    issue(game, launch)
    advance(game, 80)
    issue(game, cast('guo'))
    const before = game.enemies[0].distance
    game.step()
    const enemy = game.enemies[0]
    expect(game.hero.last?.impact?.damage).toBe(kind === 'crown' ? 32 : 26)
    const expected = before - (kind === 'turtle' ? 180 : 90) + ENEMIES[kind].speed / HZ
    expect(enemy.distance).toBeCloseTo(expected)
    expect(enemy.remaining).toBeCloseTo(6100 - expected)
    expect(enemy.x).toBeCloseTo(Math.min(100, expected))
    expect(enemy.y).toBeCloseTo(Math.max(0, expected - 100))
  })

  it('金蛋最多退到入口，铆钉螺先扣护甲，玻璃螯先扣盾', () => {
    for (const kind of ['snail', 'crab'] as const) {
      const game = arena([kind])
      issue(game, launch)
      game.step()
      issue(game, cast('guo'))
      game.step()
      expect(game.enemies[0].distance).toBeCloseTo(ENEMIES[kind].speed / HZ)
      expect(game.stats.damage).toBe(kind === 'snail' ? 25 : 0)
      if (kind === 'crab') expect(game.enemies[0].shield).toBe(48)
      expect(game.hero.last?.impact).toMatchObject({
        hits: 1,
        damage: game.stats.damage,
        shield: kind === 'crab' ? 32 : 0,
      })
    }
  })

  it('粉笔只加强被画重点的直接攻击，不放大灼伤，全程额外伤害最多 100', () => {
    const game = arena(['turtle'])
    issue(game, { op: 'build', kind: 'wax', site: 0 }, launch)
    game.step()
    issue(game, cast('xu'))
    advance(game, HZ)
    expect(game.stats.damage).toBe(12 + 20 + 18 + 15)
    expect(game.hero.bonusLeft).toBe(94)
    expect(heroBonus(game.hero, game.enemies[0], game.tick, 101)).toBe(50)
    expect(heroBonus(game.hero, game.enemies[0], game.tick, 200)).toBe(44)
    expect(heroBonus(game.hero, game.enemies[0], game.tick, 20)).toBe(0)
  })

  it('标记只跟原目标，第 120 步仍有效，第 121 步恢复普通伤害', () => {
    const game = arena(['turtle', 'turtle'])
    issue(game, launch)
    game.step()
    issue(game, cast('xu'))
    advance(game, 4 * HZ)
    expect(heroBonus(game.hero, game.enemies[1], game.tick, 20)).toBe(0)
    expect(heroBonus(game.hero, game.enemies[0], game.tick, 20)).toBe(10)
    game.step()
    expect(heroBonus(game.hero, game.enemies[0], game.tick, 20)).toBe(0)
  })

  it('摸鱼时间按距离选 4 只，圆周等距先取先出场者，持续恰好 60 步', () => {
    const paths = [0, 150, 1, -150, 149, 151].map((y) => road(y))
    const game = arena(
      paths.map(() => 'turtle'),
      paths,
    )
    issue(game, launch)
    game.step()
    issue(game, cast('wei'))
    expect(game.hero.last?.targets.map((enemy) => enemy.id)).toEqual([1, 3, 5, 2])
    advance(game, 2 * HZ)
    expect(game.enemies.map((enemy) => enemy.slow)).toEqual([0.75, 0.75, 0.75, 0, 0.75, 0])
    expect(game.hero.last?.impact).toMatchObject({ hits: 4, damage: 0, shield: 0 })
    expect(game.stats.damage).toBe(0)
    game.step()
    expect(game.enemies.every((enemy) => enemy.slow === 0)).toBe(true)
  })

  it('摸鱼时两种首领只减速一半，霜铃不会重复相乘或覆盖强减速', () => {
    const game = arena(['moth', 'crown'])
    issue(game, { op: 'build', kind: 'bell', site: 0 }, launch)
    game.step()
    issue(game, cast('wei'))
    advance(game, 30)
    expect(game.enemies.map((enemy) => enemy.slow)).toEqual([0.5, 0.5])
  })
})

describe('魔王郭与结算顺序', () => {
  it('M14 最多打 4 只，锁定的双生菇分裂后小菇不受同一击，金币只发一次', () => {
    const game = arena(['spore', 'spore', 'spore', 'spore', 'spore'], [road()], 0.2)
    issue(game, launch)
    game.step()
    issue(game, cast('king'))
    game.step()
    expect(game.stats).toMatchObject({ hits: 4, kills: 4, earned: 4 * ENEMIES.spore.gold })
    expect(game.hero.last?.impact).toMatchObject({ hits: 4, damage: game.stats.damage, shield: 0 })
    expect(game.enemies.map((enemy) => enemy.kind)).toEqual(['spore', ...Array(8).fill('bud')])
    expect(game.enemies.every((enemy) => enemy.hp === enemy.maxHp)).toBe(true)
    expect(game.drain().filter((event) => event.type === 'split')).toHaveLength(4)
  })

  it.each([
    { rules: 'classic', hp: 54, damage: 28, enraged: true },
    { rules: 'current', hp: 54, damage: 22, enraged: false },
    { rules: 'current', hp: 44, damage: 22, enraged: true },
  ] as const)(
    '$rules 蛾王 $hp 血，M14 扣血后才查半血召援，援军不吃同一轮金蛋',
    ({ rules, hp, damage, enraged }) => {
      const game = arena(['moth'], [road()], hp / ENEMIES.moth.hp, rules)
      issue(game, launch)
      game.step()
      issue(game, cast('king'))
      game.step()
      expect(game.enemies[0]).toMatchObject({ maxHp: hp, hp: hp - damage, enraged })
      expect(game.hero.last?.impact).toMatchObject({ hits: 1, damage })
      expect(game.enemies.slice(1).map((enemy) => enemy.kind)).toEqual(
        enraged ? ['bud', 'bud', 'bud', 'bud'] : [],
      )
      expect(game.drain().map((event) => event.type)).toEqual(
        enraged ? ['wave', 'boss', 'rage', 'split'] : ['wave', 'boss'],
      )
    },
  )

  it.each([
    { rules: 'classic', hp: 310, m14: 28, shot: 40, chase: 60 },
    { rules: 'current', hp: 248, m14: 22, shot: 32, chase: 48 },
  ] as const)('$rules 岩甲龟每击独立结算，红弹追击隔 12 步且不转移', ({ rules, hp, m14, shot, chase }) => {
    for (const scale of [1, 0.2]) {
      const game = arena(['turtle', 'turtle'], [road(), road(200)], scale, rules)
      const health = Math.round(hp * scale)
      issue(game, launch)
      game.step()
      issue(game, cast('king'))
      advance(game, HERO_COOLDOWN)
      expect(nextHeroSkill('king', game.hero.casts)).toBe('awm')
      issue(game, cast('king'))
      expect(nextHeroSkill('king', game.hero.casts)).toBe('m14')
      advance(game, 12)
      expect(game.stats.damage).toBe(scale === 1 ? m14 + shot : health)
      const first = game.hero.last?.impact
      expect(first).toMatchObject({ hits: 1, damage: scale === 1 ? shot : health - m14 })
      game.step()
      if (scale === 1) {
        expect(game.hero.last?.impact).toMatchObject({ tick: game.tick, hits: 1, damage: shot + chase })
        expect(game.hero.last?.followed).toBe(true)
      } else {
        expect(game.hero.last?.impact).toBe(first)
        expect(game.hero.last?.followed).toBeUndefined()
      }
      expect(game.stats.damage).toBe(scale === 1 ? m14 + shot + chase : health)
      const second = game.enemies.find((enemy) => enemy.id === 2)
      expect(second?.hp).toBe(health)
    }
  })

  it('灼伤先拦下已点名的小兽，不重复结算金蛋、击杀或金币', () => {
    const game = arena(['puff'], [road()], 0.4)
    issue(game, { op: 'build', kind: 'wax', site: 0 }, launch)
    advance(game, HZ)
    issue(game, cast('guo'))
    game.step()
    expect(game.phase).toBe('won')
    expect(game.stats).toMatchObject({ hits: 2, kills: 1, earned: ENEMIES.puff.gold, damage: 26 })
    expect(game.hero.last?.impact).toBeUndefined()
    expect(game.drain().filter((event) => event.type === 'kill')).toHaveLength(1)
  })
})
