import { describe, expect, it } from 'vitest'
import { auditChapter } from '../experiments/affinities/audit'
import {
  build,
  coverage,
  createBattle,
  focus,
  focusStatus,
  preview,
  sell,
  sellPrice,
  startWave,
  step,
  upgrade,
} from '../experiments/affinities/combat'
import {
  type Battle,
  ENEMIES,
  type Enemy,
  type EnemyKind,
  GOLD,
  HEARTS,
  type Mode,
  PATH,
  SEED,
  SITES,
  TICKS,
  TOWERS,
  type TowerKind,
  WAVES,
} from '../experiments/affinities/rules'
import { OPENINGS } from '../experiments/affinities/scenarios'
import {
  adviceFor,
  compareOpenings,
  incoming,
  newAttempt,
  threat,
  warning,
} from '../experiments/affinities/tactics'

function arrange(
  opening: readonly [number, TowerKind][],
  mode: Mode = 'affinity',
  hero = false,
  seed = SEED,
) {
  const game = createBattle(mode, seed, hero)
  for (const [site, kind] of opening) expect(build(game, site, kind)).toBe(true)
  return game
}

function bends(front: TowerKind, middle: TowerKind, back: TowerKind): [number, TowerKind][] {
  return [
    [1, front],
    [2, middle],
    [3, back],
  ]
}

function wave(game: Battle) {
  expect(startWave(game)).toBe(true)
  while (game.phase === 'running' && game.waveTick < TICKS * 45) step(game)
  expect(game.phase).not.toBe('running')
}

function finish(game: Battle) {
  while (game.phase === 'ready') wave(game)
  return game
}

// 把目标摆在 3 号台正右方，只验一次齐射，避免碰巧选到不同的弯道路段。
function target(id: number, kind: EnemyKind, dx: number, dy = 0): Enemy {
  return {
    id,
    kind,
    x: SITES[2].x + dx,
    y: SITES[2].y + dy,
    distance: dx,
    hp: ENEMIES[kind].hp,
    speed: ENEMIES[kind].speed,
  }
}

function volley(kind: TowerKind, enemies: Enemy[], mode: Mode = 'affinity') {
  const game = arrange([[2, kind]], mode)
  startWave(game)
  game.spawned = WAVES[0].length
  game.enemies = enemies
  focus(game, enemies[0].id)
  step(game)
  return game
}

describe('目标层与伤害独立计算', () => {
  it('不能命中的飞行者与吃到减伤的地面目标给出不同结果，旧规则两者均吃满', () => {
    expect(preview('affinity', 'nut', 'medic')).toEqual({
      canHit: false,
      base: 42,
      resistance: 0,
      damage: 0,
    })
    expect(preview('affinity', 'nut', 'turtle')).toEqual({
      canHit: true,
      base: 42,
      resistance: 50,
      damage: 21,
    })
    expect(preview('affinity', 'pod', 'moth')).toMatchObject({ canHit: true, damage: 10 })
    expect(preview('affinity', 'volt', 'medic')).toMatchObject({ canHit: true, damage: 8 })
    expect(preview('affinity', 'volt', 'medic', 2)).toMatchObject({ base: 50, damage: 13 })
    expect(preview('affinity', 'volt', 'turtle').damage).toBe(32)
    for (const kind of ['medic', 'turtle'] as const) {
      expect(preview('classic', 'nut', kind)).toEqual({ canHit: true, base: 42, resistance: 0, damage: 42 })
    }
  })

  it('爆破复核目标层与射程，按各自抗性结算，溢伤不计入实扣', () => {
    const group = () => [
      target(1, 'puff', 205),
      target(2, 'medic', 220),
      target(3, 'turtle', 250),
      target(4, 'puff', 251),
      { ...target(5, 'puff', 150), hp: 3 },
      target(6, 'puff', 100),
    ]
    const game = volley('nut', group())
    expect(game.effects.map(({ id, damage }) => [id, damage])).toEqual([
      [1, 42],
      [3, 21],
      [5, 3],
    ])
    expect(game.effects[2]).toMatchObject({ killed: true, base: 42, radius: 92 })
    expect(game).toMatchObject({ kills: 1, damage: 66, gold: GOLD - 100 + ENEMIES.puff.gold })
    expect(volley('nut', group(), 'classic').effects.map((effect) => effect.id)).toEqual([1, 2, 3, 5])
  })

  it('跳电只选圈内最近活敌，逐跳衰减再看抗性，不能越圈或重复命中', () => {
    const game = volley('volt', [
      target(1, 'puff', 229),
      target(2, 'puff', 231),
      { ...target(3, 'puff', 228), hp: 0 },
      target(4, 'medic', 170),
      target(5, 'turtle', 85),
      target(6, 'moth', 10),
    ])
    expect(game.effects.map(({ id, base, damage }) => [id, base, damage])).toEqual([
      [1, 32, 32],
      [4, 24, 6],
      [5, 18, 18],
    ])
    expect(game.effects[2].from).toEqual(game.effects[1].to)
    expect(volley('volt', [target(1, 'puff', 220), target(2, 'puff', 40)]).effects).toHaveLength(1)
  })

  it('穿透保留点名者，按射线顺序填满剩余名额，跳过飞行、背后、偏轴和圈外目标', () => {
    const game = volley('quill', [
      target(1, 'puff', 230),
      target(2, 'moth', 20),
      target(3, 'puff', -10),
      target(4, 'puff', 25, 29),
      target(5, 'puff', 281),
      target(6, 'turtle', 70, 28),
      target(7, 'puff', 40),
      target(8, 'puff', 125),
    ])
    expect(game.effects.map(({ id, damage }) => [id, damage])).toEqual([
      [1, 30],
      [7, 30],
      [6, 15],
    ])
  })
})

describe('实战指令与结算顺序', () => {
  it('第一波前可原价重摆，开战后按总投入折价，拒绝越界、重复购买和透支', () => {
    const game = createBattle('affinity')
    expect(step(game)).toBe(false)
    expect(build(game, SITES.length, 'pod')).toBe(false)
    expect(build(game, 0, 'pod')).toBe(true)
    expect(build(game, 0, 'nut')).toBe(false)
    expect(upgrade(game, 0)).toBe(true)
    expect(upgrade(game, 0)).toBe(false)
    expect(sellPrice(game, 0)).toBe(190)
    expect(sell(game, 0)).toBe(true)
    expect(sell(game, 0)).toBe(false)
    expect(game.gold).toBe(GOLD)
    build(game, 0, 'quill')
    upgrade(game, 0)
    build(game, 1, 'volt')
    expect(upgrade(game, 1)).toBe(false)
    expect(build(game, 2, 'pod')).toBe(false)
    expect(game.gold).toBe(10)
    startWave(game)
    expect(startWave(game)).toBe(false)
    expect(sellPrice(game, 0)).toBe(142)
    sell(game, 0)
    expect(build(game, 0, 'pod')).toBe(true)
    expect(game.gold).toBe(52)
  })

  it('提前点名可取消，入圈后生效，击杀后解除，等待期间照常拦截前排', () => {
    const game = arrange([[2, 'pod']])
    startWave(game)
    expect(focus(game, 1)).toBe(false)
    while (game.waveTick < 46) step(game)
    expect(focus(game, 3)).toBe(true)
    expect(focusStatus(game)).toBe('waiting')
    focus(game, 3)
    expect(focusStatus(game)).toBe('none')
    focus(game, 3)
    while (focusStatus(game) === 'waiting' && game.waveTick < 140) step(game)
    expect(game.effects.some((effect) => effect.id === 1)).toBe(true)
    expect(focusStatus(game)).toBe('active')
    while (game.focusId !== null && game.waveTick < 220) step(game)
    expect(game.effects.some((effect) => effect.id === 3 && effect.killed)).toBe(true)
    expect(focusStatus(game)).toBe('none')
    expect(focus(game, 3)).toBe(false)
  })

  it('锁住飞行者后地面塔继续守路，卖掉唯一防空塔也会立刻改变预告', () => {
    const game = arrange([[2, 'nut']], 'affinity', true)
    startWave(game)
    game.enemies = [target(1, 'medic', 50), target(2, 'turtle', 40)]
    game.spawned = WAVES[0].length
    focus(game, 1)
    expect(focusStatus(game)).toBe('blocked')
    expect(coverage(game, 'medic')).toEqual([])
    build(game, 3, 'pod')
    expect(coverage(game, 'medic')).toEqual([3])
    expect(focusStatus(game)).toBe('waiting')
    sell(game, 3)
    expect(focusStatus(game)).toBe('blocked')
    step(game)
    expect(game.effects.map((effect) => effect.id)).toEqual([2])
    expect(game.focusId).toBe(1)
  })

  it('最后一步先按木台序扣血击杀，再到英雄，未拦下的飞行者才会越线灭灯', () => {
    const game = arrange(
      [
        [4, 'nut'],
        [3, 'pod'],
      ],
      'affinity',
      true,
    )
    startWave(game)
    game.spawned = WAVES[0].length
    const here = { ...PATH.at(PATH.length), distance: PATH.length - 1 }
    game.enemies = [
      { ...target(1, 'turtle', 0), ...here, hp: 20 },
      { ...target(2, 'moth', 0), ...here },
    ]
    game.hearts = 1
    step(game)
    expect(game.effects.map(({ kind, damage }) => [kind, damage])).toEqual([
      ['nut', 20],
      ['leak', 1],
    ])
    expect(game).toMatchObject({ phase: 'lost', heroDamage: 0, kills: 1, hearts: 0, leaks: ['moth'] })
    expect(step(game)).toBe(false)
    expect(startWave(game)).toBe(false)
    expect(sell(game, 4)).toBe(false)
    expect(build(game, 1, 'pod')).toBe(false)
    expect(upgrade(game, 4)).toBe(false)
  })

  it('英雄在终点仅补地面物理，不代替防空或影响纯塔成绩', () => {
    const game = arrange([], 'affinity', true)
    startWave(game)
    game.spawned = WAVES[0].length
    const here = { ...PATH.at(PATH.length - 40), distance: PATH.length - 40 }
    game.enemies = [
      { ...target(1, 'medic', 0), ...here },
      { ...target(2, 'turtle', 0), ...here },
    ]
    focus(game, 1)
    step(game)
    expect(game.effects[0]).toMatchObject({ kind: 'hero', id: 2, damage: 9, resistance: 50 })
    expect(game).toMatchObject({ heroDamage: 9, damage: 9 })
    expect(coverage(game, 'turtle')).toEqual([])
    expect(preview('classic', 'hero', 'medic')).toMatchObject({ canHit: true, damage: 18 })
    expect(finish(arrange(OPENINGS.before, 'affinity', true)).phase).toBe('lost')
  })
})

describe('同种子三波对照', () => {
  it('同阵旧规无伤，新规漏五只露珠医，等价只换后弯一塔即可翻盘', () => {
    const old = finish(arrange(OPENINGS.before, 'classic'))
    expect(old).toMatchObject({ phase: 'won', hearts: HEARTS, kills: 26, damage: 2563, heroDamage: 0 })
    const before = arrange(OPENINGS.before)
    const after = arrange(OPENINGS.after)
    expect(before.gold).toBe(0)
    expect(after.gold).toBe(0)
    expect(before.towers.slice(0, 2)).toEqual(after.towers.slice(0, 2))
    expect(before.towers[2]).toMatchObject({ site: 3, kind: 'volt' })
    expect(after.towers[2]).toMatchObject({ site: 3, kind: 'pod' })
    wave(before)
    wave(before)
    expect(before).toMatchObject({
      phase: 'ready',
      hearts: 2,
      gold: 94,
      leaks: ['medic', 'medic', 'medic'],
    })
    wave(before)
    expect(before).toMatchObject({ phase: 'lost', tick: 1407, kills: 21, leaks: Array(5).fill('medic') })
    finish(after)
    expect(after).toMatchObject({
      phase: 'won',
      tick: 1261,
      hearts: 5,
      kills: 26,
      damage: 2563,
      heroDamage: 0,
    })
    expect(after.rng).toBe(before.rng)
    expect(finish(arrange(OPENINGS.after))).toEqual(after)
  })

  it('两弯之间不用电萤枝仍有纯塔解，同阵省下末波前的一次升级会失败', () => {
    const route = bends('pod', 'nut', 'pod')
    expect(finish(arrange(route)).phase).toBe('lost')
    const game = arrange(route)
    wave(game)
    wave(game)
    expect(game.gold).toBe(121)
    expect(upgrade(game, 3)).toBe(true)
    wave(game)
    expect(game).toMatchObject({ phase: 'won', hearts: 5, heroDamage: 0, kills: 26, gold: 148 })
  })

  it('首波换后弯豆荚可无伤，第二波后才换仍能保住剩下两灯', () => {
    for (const afterWave of [1, 2]) {
      const game = arrange(OPENINGS.before)
      wave(game)
      if (afterWave === 2) wave(game)
      expect(game.gold).toBe(afterWave === 1 ? 47 : 94)
      expect(sellPrice(game, 3)).toBe(75)
      expect(sell(game, 3)).toBe(true)
      expect(build(game, 3, 'pod')).toBe(true)
      expect(game.gold).toBe(afterWave === 1 ? 22 : 69)
      finish(game)
      expect(game).toMatchObject(
        afterWave === 1
          ? { phase: 'won', hearts: 5, kills: 26, tick: 1261, damage: 2563, gold: 213 }
          : { phase: 'won', hearts: 2, kills: 23, tick: 1404, damage: 2403 },
      )
    }
  })

  it('把防线后移到 3、4、5 号台，末波前升 4 号豆荚能拦下最后一只月纹蛾', () => {
    const route: [number, TowerKind][] = [
      [2, 'nut'],
      [3, 'pod'],
      [4, 'pod'],
    ]
    expect(finish(arrange(route))).toMatchObject({ phase: 'won', hearts: 3, leaks: ['moth'] })
    const game = arrange(route)
    wave(game)
    wave(game)
    expect(game.gold).toBe(121)
    expect(upgrade(game, 3)).toBe(true)
    wave(game)
    expect(game).toMatchObject({
      phase: 'won',
      hearts: 5,
      kills: 26,
      tick: 1808,
      damage: 2563,
      heroDamage: 0,
      gold: 148,
    })
  })

  it('空场第一波失败，三地面炮无法打飞行，三豆荚换中弯电萤枝可无伤', () => {
    expect(finish(arrange([]))).toMatchObject({ phase: 'lost', wave: 1, kills: 0 })
    const ground = arrange(bends('nut', 'nut', 'nut'))
    wave(ground)
    wave(ground)
    expect(ground.leaks).toEqual(Array(4).fill('medic'))
    expect(finish(ground).phase).toBe('lost')
    expect(finish(arrange(bends('pod', 'pod', 'pod'))).phase).toBe('lost')
    expect(finish(arrange(bends('pod', 'volt', 'pod'))).hearts).toBe(5)
  })

  it('3、4、5 号全电萤能保住最后一灯，露珠医的高魔抗没有变成物理塔硬门槛', () => {
    const run = arrange([
      [2, 'volt'],
      [3, 'volt'],
      [4, 'volt'],
    ])
    expect(finish(run)).toMatchObject({
      phase: 'won',
      hearts: 1,
      kills: 22,
      leaks: Array(4).fill('medic'),
      tick: 1574,
      heroDamage: 0,
    })
  })

  it('固定 2、3、4 号各一座一级塔，对照所有 64 种开局，只开波不再消费', () => {
    const kinds = Object.keys(TOWERS) as TowerKind[]
    const results = { classic: Array(6).fill(0), affinity: Array(6).fill(0) }
    for (const a of kinds) {
      for (const b of kinds) {
        for (const c of kinds) {
          const route = bends(a, b, c)
          for (const mode of ['classic', 'affinity'] as const) {
            results[mode][finish(arrange(route, mode)).hearts]++
          }
        }
      }
    }
    expect(results).toEqual({ classic: [0, 0, 0, 0, 0, 64], affinity: [52, 0, 0, 7, 0, 5] })
  })

  it('另取 10087–10150 同种子成对复验，换塔和无电升级两条纯塔路线都能过关', () => {
    const afterHearts = Array(6).fill(0)
    for (let seed = 10087; seed <= 10150; seed++) {
      const before = finish(arrange(OPENINGS.before, 'affinity', false, seed))
      const after = finish(arrange(OPENINGS.after, 'affinity', false, seed))
      expect(before.phase).toBe('lost')
      afterHearts[after.hearts]++
      const alternate = arrange(bends('pod', 'nut', 'pod'), 'affinity', false, seed)
      wave(alternate)
      wave(alternate)
      expect(upgrade(alternate, 3)).toBe(true)
      wave(alternate)
      expect(alternate.hearts).toBe(HEARTS)
    }
    expect(afterHearts).toEqual([0, 0, 0, 17, 10, 37])
  })
})

describe('试炼预告与重摆', () => {
  it('三炮先报无对空，换电萤后更新为会被减伤，换豆荚后改报下一项弱点', () => {
    const game = arrange(bends('nut', 'nut', 'nut'))
    wave(game)
    expect(incoming(2)).toEqual([
      { kind: 'turtle', count: 2 },
      { kind: 'medic', count: 4 },
      { kind: 'puff', count: 2 },
    ])
    expect(warning(game, 2)).toEqual({ kind: 'medic', reason: 'blocked' })
    expect(adviceFor(game, 'medic')).toContain('会飞，有魔抗，4 号换豆荚')
    expect(adviceFor(game, 'moth')).toContain('会飞，有物抗，4 号换电萤')
    expect(game.gold).toBe(47)
    sell(game, 3)
    expect(build(game, 3, 'volt')).toBe(true)
    expect(warning(game, 2)).toEqual({ kind: 'medic', reason: 'resisted' })
    expect(threat(game, 'turtle')).toBe('covered')
    wave(game)
    expect(game).toMatchObject({ hearts: 1, gold: 60, leaks: Array(4).fill('medic') })
    expect(finish(game).phase).toBe('lost')

    for (const adjustment of ['nothing', 'upgrade', 'switch']) {
      const run = arrange(bends('nut', 'nut', 'nut'))
      wave(run)
      sell(run, 3)
      expect(build(run, 3, 'pod')).toBe(true)
      expect(warning(run, 2)).toEqual({ kind: 'turtle', reason: 'resisted' })
      wave(run)
      expect(run).toMatchObject({ hearts: 5, gold: 96 })
      expect(warning(run, 3)).toEqual({ kind: 'moth', reason: 'resisted' })
      expect(adviceFor(run, 'moth')).toContain('补电萤或升 4 号豆荚')
      if (adjustment === 'upgrade') expect(upgrade(run, 3)).toBe(true)
      if (adjustment === 'switch') {
        sell(run, 2)
        expect(build(run, 2, 'volt')).toBe(true)
      }
      expect(finish(run).hearts).toBe(adjustment === 'nothing' ? 0 : HEARTS)
    }
  })

  it('战报只模拟开局和开波，保留等级、英雄与种子，不继承局中购买或修改原局', () => {
    const opening = [
      [2, 'pod', 2],
      [3, 'volt', 1],
    ] as const
    const run = newAttempt('affinity', true, opening, 42)
    expect(run).toMatchObject({ seed: 42, hero: true, gold: 10, wave: 0, tick: 0 })
    expect(run.towers[0].grade).toBe(2)
    wave(run)
    sell(run, 2)
    const preserved = structuredClone(run)
    const result = compareOpenings(run, opening)
    expect(result.map(({ mode, hearts }) => [mode, hearts])).toEqual(
      (['classic', 'affinity'] as const).map((mode) => [
        mode,
        finish(newAttempt(mode, true, opening, 42)).hearts,
      ]),
    )
    expect(run).toEqual(preserved)
    expect(compareOpenings(run, [])).toEqual([
      { mode: 'classic', hearts: 0 },
      { mode: 'affinity', hearts: 0 },
    ])
    expect(() =>
      newAttempt(
        'classic',
        false,
        [
          [2, 'nut'],
          [2, 'pod'],
        ],
        1,
      ),
    ).toThrow()
  })

  it('核对首章原始编队与假设中的反例，不向关卡或炫彩写入新规则', () => {
    const chapter = auditChapter()
    expect(chapter).toHaveLength(10)
    expect(chapter.reduce((sum, stage) => sum + stage.waves, 0)).toBe(87)
    expect(chapter.map((stage) => stage.medics)).toEqual([0, 0, 0, 0, 0, 17, 6, 5, 9, 10])
    expect(chapter.filter((stage) => !stage.turtle.fullDamage.length).map((stage) => stage.level)).toEqual([
      'brook',
      'grotto',
    ])
    expect(chapter[4].medic.eligible).toEqual([])
    expect(chapter[4].airWaves).toEqual([])
    expect(chapter[8].medic).toEqual({ eligible: ['volt'], fullDamage: [], minimumGold: 150 })
    expect(chapter[9].moth.eligible).toEqual(['prism'])
    expect(chapter[9].mixedWithTurtle).toEqual([5, 9])
    expect(chapter[9].moths).toBe(1)
  })
})
