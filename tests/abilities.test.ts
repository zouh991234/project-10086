import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS } from '../src/core/content'
import {
  type Command,
  type EnemyKind,
  HZ,
  LIGHT,
  type Site,
  TOWER_IDS,
  type TowerKind,
} from '../src/core/types'

const point = (x: number, y = 0) => ({ x, y })
const road = (x = 0, y = 0, length = 1800) => [point(x, y), point(x + length, y)]
const crystal = (x: number, y = 0, hp = 1) => ({ x, y, crystal: { hp, gold: 0 } })

// 一只敌人对应一个入口，便于精确构造并排、交汇、射程边界，不改运行中的局面。
function arena(kinds: EnemyKind[], sites: Site[] = [point(10)], paths = [road()], hpScale = 1) {
  const groups = kinds.map((kind, i) => ({
    kind,
    count: 1,
    gap: 1,
    at: 0,
    path: paths.length === 1 ? 0 : i,
  }))
  return new Battle({
    ...LEVELS[0],
    available: [...TOWER_IDS],
    gold: 5000,
    hpScale,
    sites,
    paths,
    waves: [{ title: '技能对照', groups }],
  })
}

function accept(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function advance(game: Battle, steps: number) {
  for (let i = 0; i < steps; i++) game.step()
}

const build = (kind: TowerKind, site = 0) => ({ op: 'build', site, kind }) as const
const clear = (site: number) => ({ op: 'focus', target: { type: 'crystal', site } }) as const
const launch = { op: 'launch' } as const
const sell = { op: 'sell', site: 0 } as const
const light = { op: 'light', site: 0 } as const

describe('穿透与连锁', () => {
  it('棘羽沿发射方向穿过目标前后，排除背后和偏离射线的敌人，一级最多三只', () => {
    const paths = [road(30, 0, 1200), road(12), road(255, 28), road(70, 29), road(-20), road(280)]
    const b = arena(
      paths.map(() => 'puff'),
      [point(0)],
      paths,
    )
    accept(b, build('quill'), launch)
    b.step()
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([35, 35, 35, 65, 65, 65])
    expect(b.drain().filter((event) => event.type === 'arc')).toMatchObject([
      { tower: 'quill', from: point(0), x: 12, y: 0 },
      { tower: 'quill', from: point(12), x: 30, y: 0 },
      { tower: 'quill', from: point(30), x: 255, y: 28 },
    ])
  })

  it('电萤每段从上一个目标就近跳转，等距取先出场者，伤害逐段保留四分之三', () => {
    const paths = [road(20), road(30), road(20, 10), road(35), road(36)]
    const b = arena(
      paths.map(() => 'puff'),
      [point(0)],
      paths,
    )
    accept(b, build('volt'), launch)
    b.step()
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([33, 41, 65, 47, 65])
    expect(b.drain().filter((event) => event.type === 'arc')).toMatchObject([
      { tower: 'volt', from: point(0), x: 20, amount: 32 },
      { tower: 'volt', from: point(20), x: 30, amount: 24 },
      { tower: 'volt', from: point(30), x: 35, amount: 18 },
    ])
  })

  it('棘羽沿途敌人多于可穿透数量时仍能命中锁定目标', () => {
    const paths = [road(35, 0, 1200), road(5), road(10), road(20), road(315)]
    const b = arena(
      paths.map(() => 'turtle'),
      [point(0)],
      paths,
    )
    accept(b, build('quill'), launch)
    b.step()
    // 物抗抵掉 6 点，沿途两只和锁定目标各扣 24 点。
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([224, 224, 224, 248, 248])
    expect(
      b
        .drain()
        .filter((event) => event.type === 'arc')
        .map((event) => event.enemyId),
    ).toEqual([2, 3, 1])
  })

  it('电萤无法越过过宽的间隔，发射后升级或出售不改变连锁等级', () => {
    const b = arena(['turtle', 'turtle', 'turtle'], [point(0)], [road(60), road(274), road(489)])
    accept(b, build('volt'), launch)
    b.step()
    accept(b, { op: 'upgrade', site: 0 }, sell)
    b.step()
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([216, 224, 248])
    expect(b.drain().filter((event) => event.type === 'arc')).toMatchObject([
      { enemyId: 1, grade: 1, amount: 32 },
      { enemyId: 2, amount: 24 },
    ])
  })

  it.each(['quill', 'volt', 'wax'] as const)('%s 点名蜜晶时不会波及旁边敌人和其他蜜晶', (kind) => {
    const b = arena(['seed'], [point(10), crystal(5), crystal(3)])
    accept(b, build(kind), clear(1), launch)
    b.step()
    expect(b.stats).toMatchObject({ damage: 1, hits: 1, cleared: 1 })
    expect(b.crystals.map((item) => item.site)).toEqual([2])
    expect(b.enemies[0].hp).toBe(ENEMIES.seed.hp)
    expect(b.enemies[0].burn).toBeUndefined()
  })
})

describe('灼伤、硬壳与护盾', () => {
  it('蜜蜡炉优先给血量最高的敌人附着，再找未灼烧的目标，点名仍优先', () => {
    const b = arena(['puff', 'snail', 'turtle'])
    accept(b, build('wax'), launch)
    advance(b, 25)
    const [, snail, turtle] = b.enemies
    expect(turtle.burn).toBe(15)
    expect(b.shots[0].target).toEqual({ type: 'enemy', id: snail.id })
    const target = { type: 'enemy', id: turtle.id } as const
    accept(b, { op: 'focus', target })
    advance(b, 24)
    expect(b.shots[0].target).toEqual(target)
  })

  it('铆钉螺初击减七，卖塔后仍按秒结算三次无视护甲的灼伤', () => {
    const b = arena(['snail'])
    accept(b, build('wax'), launch)
    b.step()
    expect(b.enemies[0].hp).toBe(155)
    accept(b, sell)
    for (const hp of [140, 125, 110]) {
      advance(b, HZ - 1)
      expect(b.enemies[0].hp).toBe(hp + 15)
      b.step()
      expect(b.enemies[0].hp).toBe(hp)
    }
    advance(b, HZ)
    expect(b.enemies[0].burn).toBeUndefined()
    expect(b.stats).toMatchObject({ damage: 50, hits: 4 })
    expect(b.drain().filter((event) => event.type === 'burn')).toHaveLength(3)
  })

  it('连续补蜡只延长终止时间，首跳和后续每秒伤害不会推迟或叠加', () => {
    const b = arena(['turtle'])
    accept(b, build('wax'), launch)
    advance(b, 60)
    expect(b.enemies[0]).toMatchObject({ hp: 248 - 3 * 12 - 15, burnNext: 61 })
    accept(b, sell)
    b.step()
    expect(b.enemies[0].hp).toBe(248 - 3 * 12 - 30)
    advance(b, 100)
    expect(b.stats).toMatchObject({ shots: 3, hits: 7, damage: 3 * 12 + 4 * 15 })
    expect(b.enemies[0].burn).toBeUndefined()
  })

  it('两炮同一步击中玻璃螯，先耗尽护盾，只把溢出的四点计入实伤', () => {
    const b = arena(['crab'], [point(10), point(15)])
    accept(b, build('nut'), build('nut', 1), launch)
    b.step()
    expect(b.enemies[0]).toMatchObject({ shield: 0, hp: 126 })
    expect(b.stats).toMatchObject({ hits: 2, damage: 4 })
    expect(b.drain().filter((event) => event.type === 'shield')).toMatchObject([
      { amount: 42 },
      { amount: 38 },
    ])
  })
})

describe('风车加速和逐光盏接力', () => {
  it('只有风车苔时可预选小兽，风车自身不能射击、清障或单独消耗萤火', () => {
    const b = arena(['puff'], [point(10), crystal(5), point(20)])
    accept(b, build('fan'), launch)
    b.step()
    expect(b.command(clear(1)).ok).toBe(false)
    const target = { type: 'enemy', id: b.enemies[0].id } as const
    accept(b, { op: 'focus', target })
    expect(b.focus).toEqual(target)
    expect(b.preselected).toBe(true)
    expect(b.stats.shots).toBe(0)
    accept(b, build('pod', 2), clear(1))
    b.step()
    accept(b, { op: 'sell', site: 2 })
    expect(b.links(0)).toEqual([])
    expect(b.command(light).ok).toBe(false)
    expect(b.sparks).toBe(1)
    expect(b.stats.lights).toBe(0)
  })

  it('风车范围包含边缘，重叠取最高，点灯时冷却按加速后的两倍推进', () => {
    const b = arena(['turtle'], [point(0), point(210), point(260), crystal(10), crystal(20, 0, 3000)])
    const upgrade = { op: 'upgrade', site: 2 } as const
    accept(b, build('pod'), build('fan', 1), build('fan', 2), upgrade, upgrade, clear(3), launch)
    b.step()
    expect(b.links(0)).toEqual([0])
    accept(b, light, clear(4))
    advance(b, 4)
    expect(b.towers[0].cooldown).toBe(2)
    b.step()
    expect(b.towers[0]).toMatchObject({ cooldown: 11.5, lastShot: 6 })
    accept(b, { op: 'sell', site: 2 })
    b.step()
    expect(b.towers[0].cooldown).toBe(9.26)
    expect(b.stats.shots).toBe(2)
  })

  function relayArena(farTower: TowerKind = 'prism') {
    const b = arena(
      ['turtle'],
      [
        point(500, 500),
        point(510, 500),
        point(530, 500),
        point(511, 500),
        point(1020, 500),
        point(0, 500),
        crystal(500, 510),
        crystal(520, 510),
      ],
    )
    accept(b, build('pod'), clear(6), launch)
    b.step()
    accept(b, clear(7))
    advance(b, 12)
    expect(b.sparks).toBe(2)
    accept(
      b,
      build('prism', 1),
      { op: 'upgrade', site: 1 },
      build('pod', 2),
      build('fan', 3),
      build(farTower, 4),
      build('nut', 5),
    )
    b.drain()
    return b
  }

  it('预览与实际名单一致，逐光盏等距取低塔位，接到余光的逐光盏不再接力', () => {
    const b = relayArena()
    expect(b.links(0)).toEqual([0, 1, 2, 4])
    accept(b, light)
    const until = b.tick + LIGHT.ticks
    expect(b.towers.map((tower) => tower.litUntil)).toEqual([until, until, until, 0, b.tick + 90, 0])
    expect(b.drain()).toMatchObject([
      { type: 'light', amount: 4 },
      { type: 'relay', from: point(510, 500), x: 1020, y: 500, site: 4, amount: 90 },
    ])
    expect(b.command(light).ok).toBe(false)
    expect(b.sparks).toBe(1)
  })

  it('接力跳过已点亮的远塔，保留其较长的强化时间', () => {
    const b = relayArena('pod')
    accept(b, { op: 'light', site: 4 })
    const original = b.towers[4].litUntil
    expect(b.links(0)).toEqual([0, 1, 2, 5])
    accept(b, light)
    expect(b.towers[4].litUntil).toBe(original)
    expect(b.towers[5].litUntil).toBe(b.tick + 90)
  })
})

describe('分裂、治疗与突进', () => {
  it('双生菇被击倒时沿同一路程原地分裂，幼菇不吃同一次爆炸也不再分裂', () => {
    const b = arena(['spore'], [point(50), point(55)], [road()], 0.3)
    accept(b, launch)
    advance(b, 12)
    const parent = b.enemies[0]
    accept(b, build('nut'))
    b.step()
    expect(b.phase).toBe('active')
    expect(b.enemies).toHaveLength(2)
    for (const bud of b.enemies) {
      expect(bud).toMatchObject({ kind: 'bud', path: parent.path, hp: 13, born: 13 })
      expect(bud.distance).toBeCloseTo(parent.distance + ENEMIES.bud.speed / HZ)
    }
    expect(b.stats).toMatchObject({ hits: 1, kills: 1, earned: ENEMIES.spore.gold })
    accept(b, build('nut', 1))
    b.step()
    expect(b.phase).toBe('won')
    expect(b.stats).toMatchObject({ kills: 3, earned: ENEMIES.spore.gold + 2 * ENEMIES.bud.gold })
    expect(b.drain().filter((event) => event.type === 'split')).toMatchObject([
      { enemy: 'spore', amount: 2 },
    ])
  })

  it('露珠医满两秒只治疗 155 内负伤的同伴，越界、自身和满血目标均不治疗', () => {
    const b = arena(
      ['turtle', 'turtle', 'medic', 'turtle'],
      [point(24, 155), point(0)],
      [road(24, 155), road(24, 156), road(0, 0, 1500), road(24, 30)],
    )
    accept(b, build('pod', 1), launch)
    b.step()
    accept(b, { op: 'sell', site: 1 }, build('nut'), {
      op: 'focus',
      target: { type: 'enemy', id: b.enemies[0].id },
    })
    b.step()
    accept(b, sell)
    advance(b, 2 * HZ - 2)
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([214, 214, 119, 248])
    b.step()
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([240, 214, 119, 248])
    expect(b.drain().filter((event) => event.type === 'heal')).toMatchObject([{ amount: 26, y: 155 }])
  })

  it('掘根鼹满四秒冲刺 18 步，暂停冻结，再过四秒可重复触发', () => {
    const b = arena(['mole'])
    accept(b, launch)
    advance(b, HZ * 4)
    const mole = b.enemies[0]
    const speed = ENEMIES.mole.speed / HZ
    expect(mole.distance).toBeCloseTo(120 * speed)
    b.step()
    accept(b, { op: 'pause' })
    advance(b, HZ)
    expect(mole.distance).toBeCloseTo((120 + 2.5) * speed)
    accept(b, { op: 'resume' })
    advance(b, 18)
    expect(mole.distance).toBeCloseTo((121 + 18 * 2.5) * speed)
    advance(b, 102)
    expect(b.drain().filter((event) => event.type === 'dash')).toHaveLength(2)
  })

  it('同一步致命灼伤先于治疗和越线，已被拦下的小兽不能复活或扣除灯火', () => {
    const b = arena(['snail', 'medic'], [point(10)], [road(0, 0, 181), road(0, 20)], 35 / ENEMIES.snail.hp)
    accept(b, build('wax'), launch)
    b.step()
    accept(b, sell)
    advance(b, 2 * HZ - 1)
    expect(b.enemies[0]).toMatchObject({ hp: 15, remaining: 1 })
    b.drain()
    b.step()
    expect(b.enemies.map((enemy) => enemy.kind)).toEqual(['medic'])
    expect(b.drain().map((event) => event.type)).toEqual(['burn', 'kill'])
    expect(b.stats).toMatchObject({ kills: 1, leaks: 0, damage: 35 })
  })

  it('月冠蛾王首次降到半血召来四只幼菇，后续命中不重复召唤也不加速', () => {
    // 一级豆荚每击扣 13 点，前两发要恰好打到半血。
    const b = arena(['moth'], [point(5), point(10), point(15)], [road()], 52 / ENEMIES.moth.hp)
    accept(b, build('pod'), build('pod', 1), launch)
    b.step()
    const boss = b.enemies[0]
    expect(boss).toMatchObject({ hp: 26, enraged: true })
    expect(b.enemies.map((enemy) => enemy.kind)).toEqual(['moth', 'bud', 'bud', 'bud', 'bud'])
    accept(b, build('pod', 2), { op: 'focus', target: { type: 'enemy', id: boss.id } })
    b.step()
    expect(boss.hp).toBe(13)
    expect(boss.distance).toBeCloseTo((2 * ENEMIES.moth.speed) / HZ)
    const events = b.drain()
    expect(events.filter((event) => event.type === 'boss')).toMatchObject([{ enemy: 'moth' }])
    expect(events.filter((event) => event.type === 'split')).toMatchObject([{ enemy: 'moth', amount: 4 }])
  })
})
