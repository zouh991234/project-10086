import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { type Command, type Group, HZ, type Level, LIGHT, type Target, type Wave } from '../src/core/types'

function road(length: number, y = 0) {
  return [
    { x: 0, y },
    { x: length, y },
  ]
}

function wave(...groups: Partial<Group>[]): Wave {
  return {
    title: '测试编队',
    groups: groups.map((group) => ({ kind: 'puff', path: 0, at: 0, count: 1, gap: 10, ...group })),
  }
}

// 短路线和紧邻的塔位用于制造同一步命中等精确时序，不依赖画面或修改运行中的状态。
function scenario(changes: Partial<Level> = {}): Level {
  return {
    ...LEVELS[0],
    gold: 1500,
    hearts: 10,
    hpScale: 1,
    paths: [road(1200)],
    sites: [{ x: 50, y: 0 }],
    waves: [wave({})],
    breakTicks: 5,
    ...changes,
  }
}

function advance(battle: Battle, steps: number) {
  for (let i = 0; i < steps; i++) battle.step()
}

function accept(battle: Battle, ...commands: Command[]) {
  for (const command of commands) expect(battle.command(command)).toEqual({ ok: true })
}

function reject(battle: Battle, command: Command) {
  const before = JSON.stringify(battle)
  expect(battle.command(command)).toMatchObject({ ok: false, reason: expect.stringMatching(/[一-龥]/) })
  expect(JSON.stringify(battle)).toBe(before)
}

const pod = { op: 'build', site: 0, kind: 'pod' } as const
const launch = { op: 'launch' } as const
const upgrade = { op: 'upgrade', site: 0 } as const
const sell = { op: 'sell', site: 0 } as const
const light = { op: 'light', site: 0 } as const
const crystal = { hp: 10, gold: 45 }

describe('建造与出售', () => {
  it('卖掉最后一座能清障的塔才解除集火，已发射的子弹继续结算', () => {
    const battle = new Battle(LEVELS[0])
    const target = { type: 'crystal', site: 8 } as const
    accept(battle, { ...pod, site: 2 }, { ...pod, site: 6 }, { op: 'focus', target }, launch)
    advance(battle, 1)
    expect(battle.shots).toHaveLength(2)
    accept(battle, { op: 'sell', site: 2 })
    expect(battle.focus).toEqual(target)
    accept(battle, { op: 'sell', site: 6 })
    expect(battle.focus).toBeNull()
    advance(battle, 30)
    expect(battle.crystals.find((c) => c.site === target.site)?.hp).toBe(128 - 2 * 16)
  })

  it.each(['pod', 'nut', 'bell'] as const)(
    '%s 逐次扣款，布阵全退，开波后按总投入的四分之三向下取整',
    (kind) => {
      const [first, second, third] = TOWERS[kind].ranks
      const gold = first.cost + second.cost + third.cost
      const b = new Battle(scenario({ gold }))
      const build = { ...pod, kind }
      accept(b, build)
      expect(b.gold).toBe(gold - first.cost)
      reject(b, build)
      accept(b, upgrade)
      expect(b.gold).toBe(third.cost)
      accept(b, upgrade)
      expect(b.gold).toBe(0)
      reject(b, upgrade)
      expect(b.refund(0)).toBe(gold)
      accept(b, sell)
      expect(b.gold).toBe(gold)
      accept(b, build, upgrade, upgrade, launch)
      expect(b.refund(0)).toBe(Math.floor(gold * 0.75))
      accept(b, sell)
      expect(b.gold).toBe(Math.floor(gold * 0.75))
      expect(b.refund(0)).toBe(0)
      reject(b, sell)
    },
  )

  it('差一金、未开放、塔位越界、重复建塔均无副作用', () => {
    const [first, second] = TOWERS.pod.ranks
    reject(new Battle(scenario({ gold: first.cost - 1 })), pod)
    const b = new Battle(scenario({ available: ['pod'], gold: first.cost + second.cost - 1 }))
    reject(b, { ...pod, kind: 'bell' })
    reject(b, { ...pod, site: -1 })
    accept(b, pod)
    reject(b, pod)
    reject(b, upgrade)
    reject(b, light)
  })
})

describe('先命中再越线', () => {
  it('关卡的终点标记不会覆盖结算事件', () => {
    const end = { type: 'end', x: 8, y: 0 }
    const b = new Battle(scenario({ paths: [[{ x: 0, y: 0 }, end]], hearts: 1 }))
    accept(b, launch)
    advance(b, 10)
    expect(b.drain().at(-1)).toMatchObject({ type: 'lost', x: 8, y: 0 })
  })

  it('同一步重复点亮同一组塔不扣掉第二枚萤火', () => {
    const b = new Battle(
      scenario({
        sites: [
          { x: 50, y: 0 },
          { x: 55, y: 0, crystal },
          { x: 60, y: 0, crystal },
        ],
      }),
    )
    accept(b, pod, { op: 'focus', target: { type: 'crystal', site: 1 } }, launch)
    advance(b, 3)
    accept(b, { op: 'focus', target: { type: 'crystal', site: 2 } })
    advance(b, 13)
    expect(b.sparks).toBe(2)
    accept(b, light)
    reject(b, light)
    expect(b.sparks).toBe(1)
  })

  it('第二步致命命中早于同一步的越线，同目标两发只奖励一次，只记录有效伤害', () => {
    const b = new Battle(
      scenario({
        paths: [road(8)],
        hearts: 1,
        hpScale: 0.2,
        sites: [
          { x: 50, y: 0 },
          { x: 55, y: 0 },
        ],
      }),
    )
    accept(b, pod, { ...pod, site: 1 }, launch)
    b.step()
    expect(b.shots).toHaveLength(2)
    expect(b.enemies[0].remaining).toBeLessThan(ENEMIES.puff.speed / HZ)
    const hp = b.enemies[0].hp
    b.step()
    expect(b).toMatchObject({ phase: 'won', hearts: 1, stars: 3, shots: [], enemies: [] })
    expect(b.stats).toMatchObject({ kills: 1, leaks: 0, earned: ENEMIES.puff.gold, hits: 1, damage: hp })
    expect(b.drain().map((event) => event.type)).toEqual([
      'build',
      'build',
      'wave',
      'fire',
      'fire',
      'impact',
      'kill',
      'won',
    ])
    reject(b, launch)
    advance(b, HZ)
    expect(b.tick).toBe(2)
    expect(b.drain()).toEqual([])
  })

  it('发射后升级、出售、原位重建，飞行中的弹道按原等级造成伤害', () => {
    const b = new Battle(scenario())
    accept(b, pod, launch)
    b.step()
    expect(b.shots[0]).toMatchObject({ x: 50 - TOWERS.pod.speed / HZ, grade: 1 })
    accept(b, upgrade, sell, { ...pod, kind: 'nut' })
    b.step()
    expect(b.enemies[0].hp).toBe(ENEMIES.puff.hp - TOWERS.pod.ranks[0].damage)
    expect(b.shots.map((shot) => shot.kind)).toEqual(['nut'])
  })

  it('最后一只致命越线优先判负，迟到的余弹随结算消失', () => {
    const b = new Battle(scenario({ paths: [road(4)], hearts: 1, hpScale: 0.2 }))
    accept(b, pod, launch)
    advance(b, 5)
    expect(b).toMatchObject({ tick: 1, phase: 'lost', hearts: 0, stars: 0, shots: [] })
    expect(b.stats).toMatchObject({ leaks: 1, firstLeakWave: 1, lastLeak: 'puff', kills: 0, earned: 0 })
    expect(b.drain().map((event) => event.type)).toEqual(['build', 'wave', 'fire', 'leak', 'lost'])
    reject(b, sell)
  })

  it('同时越线的敌人以耗尽灯火者作为失败原因，后续敌人不再扣血', () => {
    const b = new Battle(
      scenario({ paths: [road(3)], hearts: 1, waves: [wave({ kind: 'turtle' }, { kind: 'fox' })] }),
    )
    accept(b, launch)
    b.step()
    expect(b.stats).toMatchObject({ leaks: 1, lastLeak: 'turtle' })
    expect(b.drain().filter((event) => event.type === 'leak')).toMatchObject([
      { enemy: 'turtle', amount: 1 },
    ])
  })

  it('飞耳狐沿一秒路程恰好走满 30 步就越线', () => {
    const b = new Battle(scenario({ paths: [road(ENEMIES.fox.speed)], waves: [wave({ kind: 'fox' })] }))
    accept(b, launch)
    advance(b, HZ - 1)
    expect(b.phase).toBe('active')
    b.step()
    expect(b).toMatchObject({ phase: 'won', hearts: 9, stars: 2 })
  })
})

describe('目标选择与清障', () => {
  it('多入口先选剩余路程最短者，等距时取先出场者', () => {
    const b = new Battle(
      scenario({
        paths: [road(500), road(300, 5), road(300, 10)],
        waves: [wave({}, { path: 1 }, { path: 2 })],
      }),
    )
    accept(b, pod, launch)
    b.step()
    expect(b.shots[0].target).toEqual({ type: 'enemy', id: b.enemies[1].id })
    expect(b.enemies[1].y).toBe(5)
  })

  it('点名后排优先于前排，近塔先击倒后排会取消远塔的余弹', () => {
    const b = new Battle(
      scenario({
        sites: [
          { x: 150, y: 0 },
          { x: 10, y: 0 },
        ],
        paths: [road(300), road(500, 10)],
        waves: [wave({}, { path: 1 })],
        hpScale: 0.2,
      }),
    )
    accept(b, launch)
    b.step()
    const [front, back] = b.enemies
    const target = { type: 'enemy', id: back.id } as const
    accept(b, pod, { op: 'focus', target })
    b.step()
    expect(b.shots[0].target).toEqual(target)
    accept(b, { ...pod, site: 1 })
    b.step()
    expect(b.focus).toBeNull()
    expect(b.shots).toEqual([])
    expect(b.enemies.map((enemy) => enemy.id)).toEqual([front.id])
    expect(b.stats).toMatchObject({ shots: 2, kills: 1, hits: 1, earned: ENEMIES.puff.gold })
  })

  it('只有打得到的塔转火，重复点目标取消，切换与失效目标不重置蜜晶耐久', () => {
    const b = new Battle(
      scenario({
        sites: [
          { x: 0, y: 150 },
          { x: 150, y: 0 },
          { x: 0, y: 300, crystal: { ...crystal, hp: 80 } },
          { x: 0, y: 600, crystal },
        ],
      }),
    )
    const target: Target = { type: 'crystal', site: 2 }
    const focus = { op: 'focus', target } as const
    accept(b, pod, { ...pod, site: 1 }, focus)
    reject(b, { op: 'focus', target: { type: 'crystal', site: 3 } })
    reject(b, { op: 'focus', target: { type: 'enemy', id: 500 } })
    advance(b, HZ)
    expect(b).toMatchObject({ tick: 0, wave: 0, focus: target, shots: [], sparks: 0 })
    accept(b, launch)
    b.step()
    const enemy = { type: 'enemy', id: b.enemies[0].id } as const
    expect(b.shots.map((shot) => shot.target)).toEqual([target, enemy])
    accept(b, { op: 'focus', target: enemy }, focus, focus)
    expect(b.focus).toBeNull()
    advance(b, 4)
    expect(b.crystals[0].hp).toBe(80 - TOWERS.pod.ranks[0].damage)
    accept(b, focus, { op: 'focus', target: null })
    expect(b.crystals[0].hp).toBe(80 - TOWERS.pod.ranks[0].damage)
  })

  it('两发同时破晶只发一次金币和萤火，原塔位可立即建造', () => {
    const b = new Battle(
      scenario({
        sites: [
          { x: 10, y: 0 },
          { x: 40, y: 0 },
          { x: 25, y: 0, crystal },
        ],
      }),
    )
    const focus = { op: 'focus', target: { type: 'crystal', site: 2 } } as const
    reject(b, { ...pod, site: 2 })
    accept(b, pod, { ...pod, site: 1 }, focus, launch)
    const before = b.gold
    b.step()
    expect(b).toMatchObject({
      focus: null,
      crystals: [],
      sparks: 1,
      gold: before + crystal.gold,
      shots: [],
    })
    expect(b.stats).toMatchObject({ cleared: 1, firstClearWave: 1, clearWave: 1, damage: crystal.hp, hits: 1 })
    expect(b.drain().filter((event) => event.type === 'clear')).toHaveLength(1)
    reject(b, focus)
    accept(b, { ...pod, site: 2 })
    b.step()
    expect(b.stats.damage).toBe(crystal.hp + TOWERS.pod.ranks[0].damage)
  })

  it('射程边缘允许指定，超出一个像素拒绝', () => {
    const range = TOWERS.pod.ranks[0].range
    const b = new Battle(
      scenario({
        sites: [
          { x: 0, y: 0 },
          { x: range, y: 0, crystal },
          { x: range + 1, y: 0, crystal },
        ],
      }),
    )
    accept(b, pod, { op: 'focus', target: { type: 'crystal', site: 1 } })
    reject(b, { op: 'focus', target: { type: 'crystal', site: 2 } })
  })
})

describe('范围伤害、减速和首领', () => {
  it('群伤只计算爆点范围内的敌人，指定蜜晶时仅伤害该蜜晶', () => {
    const { radius, damage } = TOWERS.nut.ranks[0]
    const level = scenario({
      sites: [
        { x: 10, y: 0 },
        { x: 12, y: 0, crystal },
        { x: 14, y: 0, crystal },
      ],
      paths: [road(400), road(500, radius), road(600, radius + 1)],
      waves: [wave({}, { path: 1 }, { path: 2 })],
    })
    const nut = { ...pod, kind: 'nut' } as const
    const b = new Battle(level)
    accept(b, nut, launch)
    b.step()
    const hp = ENEMIES.puff.hp
    expect(b.enemies.map((enemy) => enemy.hp)).toEqual([hp - damage, hp - damage, hp])
    expect(b.stats).toMatchObject({ damage: damage * 2, hits: 2 })
    expect(b.crystals.map((item) => item.hp)).toEqual([crystal.hp, crystal.hp])

    const clearing = new Battle(level)
    accept(clearing, nut, { op: 'focus', target: { type: 'crystal', site: 1 } }, launch)
    clearing.step()
    expect(clearing.crystals.map((item) => item.site)).toEqual([2])
    expect(clearing.enemies.map((enemy) => enemy.hp)).toEqual([hp, hp, hp])
  })

  it('多座霜铃花取强减速，持续 45 步并恢复原速', () => {
    const bell = { ...pod, kind: 'bell' } as const
    const b = new Battle(
      scenario({
        sites: [
          { x: 10, y: 0 },
          { x: 20, y: 0 },
        ],
      }),
    )
    accept(b, bell, upgrade, upgrade, { ...bell, site: 1 }, launch)
    b.step()
    const enemy = b.enemies[0]
    const step = ENEMIES.puff.speed / HZ
    const slow = TOWERS.bell.ranks[2].slow
    expect(enemy.slow).toBe(slow)
    expect(enemy.distance).toBeCloseTo(step * (1 - slow))
    accept(b, sell, { ...sell, site: 1 })
    advance(b, 44)
    expect(enemy.distance).toBeCloseTo(45 * step * (1 - slow))
    const before = enemy.distance
    b.step()
    expect(enemy.slow).toBe(0)
    expect(enemy.distance - before).toBeCloseTo(step)
  })

  it('首领降到半血的这一步立即加速，后续命中不再次触发', () => {
    const b = new Battle(
      scenario({
        hpScale: 64 / ENEMIES.crown.hp,
        waves: [wave({ kind: 'crown' })],
        sites: [
          { x: 5, y: 0 },
          { x: 10, y: 0 },
          { x: 15, y: 0 },
        ],
      }),
    )
    accept(b, pod, { ...pod, site: 1 }, launch)
    b.step()
    const boss = b.enemies[0]
    expect(boss).toMatchObject({ enraged: true, hp: 32 })
    expect(boss.distance).toBeCloseTo((ENEMIES.crown.speed * 1.5) / HZ)
    accept(b, { ...pod, site: 2 })
    b.step()
    expect(boss.hp).toBe(16)
    expect(boss.distance).toBeCloseTo((ENEMIES.crown.speed * 3) / HZ)
    expect(b.drain().filter((event) => event.type === 'rage')).toHaveLength(1)
  })
})

describe('萤火点灯', () => {
  it('包含起点，按距离和塔位选至多三座，出售换塔不继承，重复点灯刷新时长', () => {
    const b = new Battle(
      scenario({
        sites: [
          { x: 500, y: 500 },
          { x: 600, y: 500 },
          { x: 500, y: 600 },
          { x: 400, y: 500 },
          { x: 500 + LIGHT.reach, y: 500 },
          { x: 501 + LIGHT.reach, y: 500 },
          { x: 500, y: 510, crystal },
          { x: 500, y: 520, crystal },
        ],
        waves: [wave({ at: 500 })],
      }),
    )
    expect(b.links(0)).toEqual([])
    accept(b, pod, { op: 'focus', target: { type: 'crystal', site: 6 } }, launch)
    expect(b.links(0)).toEqual([0])
    b.step()
    accept(b, light, { op: 'focus', target: { type: 'crystal', site: 7 } })
    expect(b.towers[0].litUntil).toBe(1 + LIGHT.ticks)
    advance(b, 6)
    expect(b.sparks).toBe(1)
    accept(b, { ...pod, site: 5 }, { ...pod, site: 4 })
    expect(b.links(0)).toEqual([0, 4])
    accept(b, { ...pod, site: 3 }, { ...pod, site: 2 }, { ...pod, site: 1 })
    expect(b.links(0)).toEqual([0, 1, 2])
    accept(b, light)
    expect(b.sparks).toBe(0)
    expect(
      b.towers.filter((tower) => tower.litUntil === b.tick + LIGHT.ticks).map((tower) => tower.site),
    ).toEqual([0, 2, 1])
    accept(b, sell, pod)
    expect(b.towers.find((tower) => tower.site === 0)?.litUntil).toBe(0)
    expect(b.towers.find((tower) => tower.site === 3)?.litUntil).toBe(0)
    reject(b, light)
  })

  it('双倍冷却推进 180 步，奇数间隔保留余量，到期恢复原间隔', () => {
    const level = scenario({
      sites: [
        { x: 0, y: 0 },
        { x: 10, y: 0, crystal },
        { x: 20, y: 0, crystal: { hp: 3000, gold: 0 } },
      ],
      waves: [wave({ at: 500 })],
    })
    const normal = new Battle(level)
    const lit = new Battle(level)
    for (const b of [normal, lit]) {
      accept(b, pod, upgrade, { op: 'focus', target: { type: 'crystal', site: 1 } }, launch)
      b.step()
      accept(b, { op: 'focus', target: { type: 'crystal', site: 2 } })
    }
    accept(lit, light)
    const fireTicks: number[] = []
    for (let i = 0; i < LIGHT.ticks; i++) {
      normal.step()
      lit.step()
      if (lit.towers[0].lastShot === lit.tick) fireTicks.push(lit.tick)
    }
    expect(fireTicks.slice(0, 4)).toEqual([7, 12, 18, 23])
    expect(lit.stats.shots - 1).toBe(32)
    expect(normal.stats.shots - 1).toBe(16)
    expect(lit.towers[0].cooldown).toBe(3)
    advance(lit, 3)
    expect(lit.towers[0].lastShot).toBe(lit.tick)
    expect(lit.towers[0].cooldown).toBe(11)
    advance(lit, 11)
    expect(lit.towers[0].lastShot).toBe(lit.tick)
  })
})

describe('波次、暂停与重放', () => {
  it('不同种子只改变散开入场的步号，编队首只、同刻编队和整体顺序一致', () => {
    const level = scenario({
      waves: [wave({ count: 5, gap: 4 }, { kind: 'fox', at: 4 }, { kind: 'turtle', at: 8 })],
    })
    const first = new Battle(level, 1)
    const second = new Battle(level, 999999)
    for (const b of [first, second]) {
      accept(b, launch)
      advance(b, 20)
      expect(b.enemies.map((enemy) => enemy.kind)).toEqual([
        'puff',
        'puff',
        'fox',
        'puff',
        'turtle',
        'puff',
        'puff',
      ])
      expect(b.enemies.slice(0, 5).map((enemy) => enemy.born)).toEqual([1, 5, 5, 9, 9])
      expect([13, 14]).toContain(b.enemies[5].born)
      expect([17, 18]).toContain(b.enemies[6].born)
    }
    expect(first.enemies.map((enemy) => enemy.born)).not.toEqual(second.enemies.map((enemy) => enemy.born))
  })

  it('波间能清障，倒计时满自动开波，手动开波不重复生成', () => {
    const level = scenario({
      paths: [road(4)],
      waves: [wave({}), wave({ at: 2 })],
      sites: [
        { x: 20, y: 0 },
        { x: 30, y: 0, crystal },
      ],
    })
    const b = new Battle(level)
    accept(b, launch)
    b.step()
    expect(b).toMatchObject({ wave: 1, phase: 'break', breakLeft: 5 })
    accept(b, pod, { op: 'focus', target: { type: 'crystal', site: 1 } })
    advance(b, 4)
    expect(b).toMatchObject({ phase: 'break', breakLeft: 1, sparks: 1, crystals: [] })
    b.step()
    expect(b).toMatchObject({ phase: 'active', breakLeft: 0, wave: 2 })
    advance(b, 2)
    expect(b.stats.leaks).toBe(1)
    b.step()
    expect(b).toMatchObject({ phase: 'won', stars: 2, hearts: 8 })

    const early = new Battle(level)
    accept(early, launch)
    early.step()
    accept(early, launch)
    reject(early, launch)
    advance(early, 3)
    expect(early).toMatchObject({ tick: 4, phase: 'won', stars: 1, hearts: 8, wave: 2 })
  })

  it('暂停冻结弹道、减速和点灯，拒绝所有战斗输入，恢复后同一步的多条操作可以复跑', () => {
    const level = scenario({
      sites: [
        { x: 10, y: 0 },
        { x: 20, y: 0, crystal },
        { x: 15, y: 0 },
        { x: 210, y: 0 },
      ],
      waves: [wave({ count: 6, gap: 12 })],
    })
    const b = new Battle(level, 12345)
    const target: Target = { type: 'crystal', site: 1 }
    accept(b, pod, { op: 'focus', target }, launch)
    target.site = 2
    b.step()
    accept(b, light, { ...pod, site: 2, kind: 'bell' }, { ...pod, site: 3 })
    b.step()
    expect(b.enemies[0].slow).toBeGreaterThan(0)
    expect(b.shots.length).toBeGreaterThan(0)
    expect(b.towers[0].litUntil).toBeGreaterThan(b.tick)
    accept(b, { op: 'pause' })
    const before = JSON.stringify(b)
    advance(b, 100)
    reject(b, sell)
    reject(b, { op: 'focus', target: null })
    expect(JSON.stringify(b)).toBe(before)
    accept(b, { op: 'resume' }, upgrade)
    advance(b, 80)
    const replay = new Battle(level, b.seed)
    for (const entry of b.record) {
      advance(replay, entry.tick - replay.tick)
      accept(replay, entry.command)
    }
    advance(replay, b.tick - replay.tick)
    expect(replay).toEqual(b)
  })

  it('首关只开波不建塔会失败，重新开局战斗状态相互独立', () => {
    const b = new Battle(LEVELS[0])
    accept(b, launch)
    advance(b, 3000)
    expect(b).toMatchObject({ phase: 'lost', hearts: 0, stars: 0, shots: [] })
    expect(b.stats).toMatchObject({ kills: 0, leaks: LEVELS[0].hearts, firstLeakWave: 1, lastLeak: 'puff' })
    const retry = new Battle(LEVELS[0])
    expect(retry).toMatchObject({
      tick: 0,
      wave: 0,
      phase: 'ready',
      hearts: LEVELS[0].hearts,
      gold: LEVELS[0].gold,
      record: [],
      enemies: [],
      shots: [],
      focus: null,
      sparks: 0,
      paused: false,
    })
  })
})
