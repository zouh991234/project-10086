import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { coveredByTower, resolveStrike } from '../src/core/combat'
import { CLASSIC_LEVELS, ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import type { HeroId } from '../src/core/hero'
import {
  type BattleRules,
  type Command,
  type EnemyKind,
  HZ,
  type Level,
  TOWER_IDS,
  type TowerKind,
} from '../src/core/types'

const point = (x: number, y = 0) => ({ x, y })
const road = (x = 0, y = 0, length = 1800) => [point(x, y), point(x + length, y)]
const build = (kind: TowerKind, site = 0) => ({ op: 'build', kind, site }) as const
const focus = (id: number) => ({ op: 'focus', target: { type: 'enemy', id } }) as const
const launch = { op: 'launch' } as const
const sell = { op: 'sell', site: 0 } as const

type Setup = Partial<Pick<Level, 'sites' | 'paths' | 'hpScale'>> & {
  base?: Level
  rules?: BattleRules
  leader?: HeroId
}

// 每条路的起点就是第一步受击前的位置，等长时按出场顺序选敌。
function arena(
  kinds: EnemyKind[],
  { base = LEVELS[0], paths = [road()], sites = [point(0)], hpScale = 1, rules, leader }: Setup = {},
) {
  const groups = kinds.map((kind, index) => ({
    kind,
    path: paths.length === 1 ? 0 : index,
    count: 1,
    gap: 1,
    at: 0,
  }))
  const level = {
    ...base,
    gold: 5000,
    hearts: 10,
    hpScale,
    available: [...TOWER_IDS],
    paths,
    sites,
    waves: [{ title: '同刻入场', groups }],
  }
  return new Battle(level, 10086, rules, leader)
}

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function advance(game: Battle, steps: number) {
  for (let i = 0; i < steps; i++) game.step()
}

describe('关卡规则来源', () => {
  it('十关默认启用克制，指定旧规则时保留对应旧关的真实引用', () => {
    for (const [index, level] of LEVELS.entries()) {
      const current = new Battle(level)
      expect(current.level).toBe(level)
      expect(current.rules).toBe('current')
      expect(current.level.affinities).toBe(true)
      const old = CLASSIC_LEVELS[index]
      expect(new Battle(old).level).toBe(old)
      for (const rules of ['classic', '0.4.0'] as const) {
        const replay = new Battle(level, 1, rules)
        expect(replay.rules).toBe(rules)
        expect(replay.level).toBe(old)
        expect(replay.level.affinities).toBeUndefined()
        expect(replay.gold).toBe(old.gold)
        expect(replay.crystals.map((c) => c.hp)).toEqual(old.sites.flatMap((s) => s.crystal?.hp ?? []))
      }
    }
  })

  it.each(['current', 'classic', '0.4.0'] as const)(
    '%s 同名自定义关无标记时按旧血量、旧射界结算',
    (rules) => {
      const game = arena(['medic', 'turtle'], { base: CLASSIC_LEVELS[6], rules, hpScale: 1.5 })
      expect(game.level.id).toBe(LEVELS[6].id)
      expect(game.level).not.toBe(CLASSIC_LEVELS[6])
      issue(game, build('nut'), launch)
      game.step()
      expect(game.enemies.map((e) => e.hp)).toEqual([203 - 42, 465 - 42])
      expect(game.enemies[1]).not.toHaveProperty('resistedAt')
      expect(game.drain().find((e) => e.type === 'impact')).not.toHaveProperty('enemyId')
    },
  )

  it('只有 0.4.0 漏蛾王扣六盏，之后的旧局和新局都扣十盏', () => {
    for (const rules of ['0.4.0', 'classic', 'current'] as const) {
      const base = rules === 'current' ? LEVELS[9] : CLASSIC_LEVELS[9]
      const game = arena(['moth'], { base, rules, paths: [road(0, 0, 1)] })
      issue(game, launch)
      game.step()
      expect(game.hearts).toBe(rules === '0.4.0' ? 4 : 0)
      expect(game.phase).toBe(rules === '0.4.0' ? 'won' : 'lost')
    }
  })
})

describe('点名、主目标和余弹', () => {
  it.each(['nut', 'quill', 'wax'] as const)('%s 只有飞行小兽时不空放，点名后由补建的豆荚接手', (kind) => {
    const game = arena(['medic', 'moth'], { sites: [point(10), point(15)] })
    issue(game, build(kind), launch)
    game.step()
    const target = game.enemies[1]
    issue(game, focus(target.id))
    expect(game.preselected).toBe(true)
    expect(coveredByTower(game, target)).toBe(false)
    game.step()
    expect(game.stats.shots).toBe(0)
    expect(game.towers[0]).toMatchObject({ cooldown: 0, aim: null })
    issue(game, build('pod', 1))
    expect(coveredByTower(game, target)).toBe(true)
    game.step()
    expect(game.focus).toEqual(focus(2).target)
    expect(game.stats).toMatchObject({ shots: 1, hits: 1, damage: 13 })
    expect(target).toMatchObject({ hp: 2687, resistedAt: 3, resistedType: 'physical' })
    expect(game.drain().find((e) => e.type === 'impact')).toMatchObject({ enemyId: 2, tower: 'pod' })
  })

  it('地面炮绕过空中点名，爆点内逐只抵抗，飞行小兽不吃溅射', () => {
    const game = arena(['medic', 'puff', 'turtle', 'moth'])
    issue(game, launch)
    game.step()
    issue(game, focus(1), build('nut'))
    game.step()
    expect(game.focus).toEqual(focus(1).target)
    expect(game.enemies.map((e) => e.hp)).toEqual([135, 23, 214, 2700])
    expect(game.enemies[2]).toMatchObject({ maxHp: 248, resistedAt: 2, resistedType: 'physical' })
    expect(game.drain().find((e) => e.type === 'impact')).toMatchObject({ enemyId: 2, radius: 92 })
  })

  it.each(['pod', 'nut', 'quill', 'wax', 'volt', 'bell', 'prism'] as const)(
    '%s 命中蜜晶保留原伤害，不波及同位置的地面和空中小兽',
    (kind) => {
      const game = arena(['medic', 'turtle'], {
        sites: [point(10), { ...point(0), crystal: { hp: 100, gold: 5 } }],
      })
      issue(game, build(kind), { op: 'focus', target: { type: 'crystal', site: 1 } }, launch)
      game.step()
      expect(game.crystals[0].hp).toBe(100 - TOWERS[kind].ranks[0].damage)
      expect(game.enemies.map((e) => e.hp)).toEqual([135, 248])
      expect(game.stats.hits).toBe(1)
      const impact = game.drain().find((e) => e.type === 'impact')
      expect(impact?.radius).toBe(0)
      expect(impact).not.toHaveProperty('enemyId')
    },
  )

  it('发射后升级、卖出、原位补魔法塔，老弹仍按一级豆荚扣物抗', () => {
    const game = arena(['turtle'], { sites: [point(160)] })
    issue(game, build('pod'), launch)
    game.step()
    issue(game, { op: 'upgrade', site: 0 }, sell, build('prism'))
    advance(game, 3)
    expect(game.enemies[0].hp).toBe(248 - 21)
    expect(game.enemies[0].resistedAt).toBeUndefined()
    game.step()
    expect(game.enemies[0]).toMatchObject({ hp: 248 - 21 - 13, resistedAt: 5, resistedType: 'physical' })
    expect(
      game
        .drain()
        .filter((e) => e.type === 'impact')
        .map((e) => e.tower),
    ).toEqual(['prism', 'pod'])
  })
})

describe('跨层命中与状态', () => {
  it('穿透按沿途顺序跳过空中目标，不占名额，保留 28 像素边界及锁定目标', () => {
    const game = arena(['puff', 'medic', 'turtle', 'puff', 'puff', 'puff'], {
      paths: [road(30), road(5), road(10), road(255, 28), road(20, 29), road(-5)],
    })
    issue(game, build('quill'), launch)
    game.step()
    expect(game.enemies.map((e) => e.hp)).toEqual([35, 135, 224, 35, 65, 65])
    const events = game.drain()
    expect(events.find((e) => e.type === 'impact')?.enemyId).toBe(1)
    const arcs = events.filter((e) => e.type === 'arc')
    expect(arcs.map((e) => [e.x, e.enemyId])).toEqual([
      [10, 3],
      [30, 1],
      [255, 4],
    ])
    expect(arcs[0].grade).toBe(1)
    expect(arcs.slice(1).every((e) => !('grade' in e))).toBe(true)
  })

  it.each([214, 215])('跳电穿过露珠医，第三段距离 %i，按上一落点量距，单独折算每段抗性', (gap) => {
    const game = arena(['puff', 'medic', 'puff', 'puff'], {
      paths: [road(20), road(234), road(234 + gap), road(20, 214)],
    })
    issue(game, build('volt'), launch)
    game.step()
    // 两只与第一目标等距，先入场的医生承接第二段。第三段基于 32 × 0.75²，不延续医生的魔抗。
    expect(game.enemies.map((e) => e.hp)).toEqual([33, 135 - 17, gap === 214 ? 47 : 65, 65])
    expect(game.enemies[1]).toMatchObject({ resistedAt: 1, resistedType: 'magic' })
    expect(game.stats.hits).toBe(gap === 214 ? 3 : 2)
    const arcs = game.drain().filter((e) => e.type === 'arc')
    expect(arcs.map((e) => e.enemyId)).toEqual(gap === 214 ? [1, 2, 3] : [1, 2])
    expect(arcs[0].grade).toBe(1)
  })

  it('卖出二级电萤后仅新版首段保留出膛等级，旧版事件不新增字段', () => {
    for (const base of [LEVELS[0], CLASSIC_LEVELS[0]]) {
      const game = arena(['puff', 'puff'], { base, paths: [road(65), road(95)] })
      issue(game, build('volt'), { op: 'upgrade', site: 0 }, launch)
      game.step()
      issue(game, sell)
      game.step()
      const arcs = game.drain().filter((e) => e.type === 'arc')
      expect(arcs.map((e) => e.amount)).toEqual([50, 38])
      if (base.affinities) {
        expect(arcs).toMatchObject([{ enemyId: 1, grade: 2 }, { enemyId: 2 }])
        expect(arcs[1]).not.toHaveProperty('grade')
      } else {
        expect(arcs.every((e) => !('enemyId' in e) && !('grade' in e))).toBe(true)
      }
    }
  })

  it('霜铃花范围内同时命中地空，减速强度和时长不受魔抗影响', () => {
    const game = arena(['puff', 'medic', 'moth'], { paths: [road(10), road(10, 85), road(10, 86)] })
    issue(game, build('bell'), launch)
    game.step()
    expect(game.enemies.map((e) => e.hp)).toEqual([55, 128, 2700])
    expect(game.enemies.map((e) => e.slow)).toEqual([0.32, 0.32, 0])
    expect(game.enemies[1].slowUntil).toBe(1 + 1.5 * HZ)
  })

  it('蜜蜡炉跳过高血飞行首领，直击扣甲，卖塔后灼伤仍无视护甲，每秒结算一次', () => {
    const game = arena(['moth', 'snail', 'puff'])
    issue(game, build('wax'), launch)
    game.step()
    expect(game.enemies[1]).toMatchObject({ hp: 155, burn: 15, burnNext: 1 + HZ })
    expect(game.enemies[1].resistedAt).toBeUndefined()
    issue(game, sell)
    advance(game, 3 * HZ)
    expect(game.enemies.map((e) => e.hp)).toEqual([2700, 110, 65])
    expect(game.enemies.every((e) => e.burn === undefined)).toBe(true)
    expect(
      game
        .drain()
        .filter((e) => e.type === 'burn')
        .map((e) => e.amount),
    ).toEqual([15, 15, 15])
  })

  it('抗性取整没有减少伤害时不标记，只有实际减伤才更新命中步', () => {
    const game = arena(['medic'])
    issue(game, launch)
    game.step()
    const target = { ...game.enemies[0] }
    expect(resolveStrike(target, 1, 'magic', 2, true)).toBe(1)
    expect(target.resistedAt).toBeUndefined()
    expect(resolveStrike(target, 15, 'magic', 3, true, true)).toBe(11)
    expect(target).toMatchObject({ resistedAt: 3, resistedType: 'magic' })
    expect(resolveStrike(target, 16, 'physical', 4, true)).toBe(16)
    expect(target.resistedAt).toBe(3)
  })

  it('击杀双生菇后新生的两只幼菇不吃同一炮，空中伙伴也不受伤', () => {
    const game = arena(['spore', 'medic'], { hpScale: 0.3 })
    issue(game, build('nut'), launch)
    game.step()
    expect(game.stats).toMatchObject({ kills: 1, hits: 1, earned: ENEMIES.spore.gold })
    expect(game.enemies.map((e) => e.kind)).toEqual(['medic', 'bud', 'bud'])
    expect(game.enemies.every((e) => e.hp === e.maxHp)).toBe(true)
  })

  it('蛾王按物抗后的实扣血判半血，存活才召四只，后续命中不再召援', () => {
    for (const hp of [52, 13]) {
      const game = arena(['moth'], {
        hpScale: hp / ENEMIES.moth.hp,
        sites: [point(0), point(5), point(10)],
      })
      issue(game, build('pod'), launch)
      game.step()
      expect(game.drain().some((e) => e.type === 'rage')).toBe(false)
      if (hp === 13) {
        expect(game.phase).toBe('won')
        expect(game.enemies).toHaveLength(0)
        continue
      }
      expect(game.enemies[0]).toMatchObject({ hp: 39, enraged: false })
      issue(game, build('pod', 1))
      game.step()
      expect(game.enemies[0]).toMatchObject({ hp: 26, enraged: true })
      expect(game.enemies.slice(1).map((e) => e.kind)).toEqual(['bud', 'bud', 'bud', 'bud'])
      issue(game, focus(1), build('pod', 2))
      game.step()
      expect(game.enemies[0].hp).toBe(13)
      expect(game.drain().filter((e) => e.type === 'split')).toHaveLength(1)
    }
  })
})

describe('英雄出招和守灯', () => {
  it.each([
    ['guo', 'moth', 13, 'physical'],
    ['king', 'moth', 6, 'physical'],
    ['xu', 'medic', 9, 'magic'],
    ['wei', 'medic', 13, 'magic'],
  ] as const)('%s 普攻可以拦空，命中 %s 后按英雄属性计算实伤', (leader, kind, damage, type) => {
    const game = arena([kind], { paths: [road(0, 0, 200)], leader })
    issue(game, launch)
    game.step()
    expect(game.hero.guard).toMatchObject({ shots: 1, damage, last: { id: 1, tick: 1, damage } })
    expect(game.enemies[0]).toMatchObject({
      hp: ENEMIES[kind].hp - damage,
      resistedAt: 1,
      resistedType: type,
    })
    expect(coveredByTower(game, game.enemies[0])).toBe(false)
  })

  it('金蛋和狙击均可命中远处点名的蛾王，物抗不缩短击退距离', () => {
    for (const leader of ['guo', 'king'] as const) {
      const game = arena(['puff', 'moth'], { leader })
      issue(game, launch)
      advance(game, 50)
      const target = game.enemies[1]
      const before = target.distance
      issue(game, focus(2), { op: 'hero', hero: leader })
      game.step()
      const damage = leader === 'guo' ? 26 : 128
      expect(game.hero.last?.impact).toEqual({ tick: 51, hits: 1, damage, shield: 0 })
      expect(target).toMatchObject({ hp: 2700 - damage, resistedAt: 51, resistedType: 'physical' })
      expect(target.distance).toBeCloseTo(before + ENEMIES.moth.speed / HZ - (leader === 'guo' ? 90 : 0))
      expect(game.hero.guard?.shots).toBe(0)
    }
  })

  it('摸鱼时间跨地空减速，粉笔命中飞行小兽扣魔抗，放大后的直击仍用塔的属性', () => {
    const slow = arena(['medic', 'turtle', 'moth'])
    issue(slow, launch)
    slow.step()
    issue(slow, { op: 'hero', hero: 'wei' })
    slow.step()
    expect(slow.enemies.map((e) => e.slow)).toEqual([0.75, 0.75, 0.5])
    expect(slow.enemies.every((e) => e.resistedAt === undefined)).toBe(true)

    for (const kind of ['medic', 'turtle'] as const) {
      const game = arena([kind])
      issue(game, launch)
      game.step()
      issue(game, { op: 'hero', hero: 'xu' }, build('pod'))
      game.step()
      const magic = kind === 'medic' ? 14 : 20
      const physical = kind === 'medic' ? 24 : 19
      expect(game.hero.last?.impact).toMatchObject({ damage: magic, hits: 1 })
      expect(game.hero.bonusLeft).toBe(92)
      expect(game.stats.damage).toBe(magic + physical)
      expect(game.enemies[0].resistedType).toBe(kind === 'medic' ? 'magic' : 'physical')
    }
  })

  it('塔先削盾，英雄命中时先扣剩余护盾再扣血，技能统计分别记录', () => {
    const game = arena(['crab'], { leader: 'king' })
    issue(game, build('nut'), launch)
    game.step()
    expect(game.enemies[0]).toMatchObject({ shield: 38, hp: 130 })
    expect(game.stats.damage).toBe(0)
    issue(game, { op: 'hero', hero: 'king' })
    game.step()
    expect(game.hero.last?.impact).toMatchObject({ shield: 38, damage: 122 })
    expect(game.enemies[0]).toMatchObject({ shield: 0, hp: 8 })
    expect(game.stats.damage).toBe(122)
  })
})

describe('在途范围弹与补刀', () => {
  const rest = { op: 'guard', resting: true } as const
  const fight = { op: 'guard', resting: false } as const
  const paths = [road(0, 0, 180)]

  it.each(['medic', 'puff'] as const)('炮旁只有一只 %s 时，仅在能炸到第二只的情况下让弹', (other) => {
    const game = arena(['puff', other], { paths, leader: 'king', sites: [point(150)], hpScale: 0.1 })
    issue(game, rest, build('nut'), launch)
    game.step()
    expect(game.shots).toHaveLength(1)
    issue(game, fight)
    game.step()
    expect(game.hero.guard?.shots).toBe(other === 'medic' ? 1 : 0)
    expect(game.stats.kills).toBe(other === 'medic' ? 1 : 0)
  })

  it.each([16, 17])('露珠医剩 %i 血，使用全队考虑魔抗后的最高单发 16 判断，不提前写减伤提示', (hp) => {
    const game = arena(['medic', 'puff'], {
      paths,
      leader: 'king',
      sites: [point(150)],
      hpScale: hp / ENEMIES.medic.hp,
    })
    issue(game, rest, build('bell'), launch)
    game.step()
    issue(game, focus(1), fight)
    game.step()
    expect(game.hero.guard?.shots).toBe(hp === 16 ? 0 : 1)
    expect(game.enemies[0].resistedAt).toBeUndefined()
  })

  it.each([31, 32])('岩甲龟剩 %i 血，按豆荚 13 加最高普攻 18 判断能否抢先合击', (hp) => {
    const game = arena(['turtle', 'puff'], {
      paths,
      leader: 'wei',
      sites: [point(150), point(160)],
      hpScale: hp / 248,
    })
    issue(game, rest, build('pod'), build('nut', 1), launch)
    game.step()
    expect(game.shots).toHaveLength(2)
    issue(game, focus(1), fight)
    game.step()
    expect(game.hero.guard?.shots).toBe(hp === 31 ? 0 : 1)
    expect(game.enemies[0].resistedAt).toBeUndefined()
  })
})
