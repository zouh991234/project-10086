import { describe, expect, it, vi } from 'vitest'
import matchups from '../data/matchups.json'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { type DamageType, type EnemyKind, HZ, type Level, LIGHT, type TowerKind } from '../src/core/types'
import { campaign, grottoPods } from '../tools/campaign-plans'
import {
  compareLights,
  coverage,
  meadowPlans,
  rangeReport,
  type Strategy,
  simulate,
  waveBudget,
} from '../tools/strategies'

const level = LEVELS[0]
const seed = 10086

function replay(run: ReturnType<typeof simulate>) {
  const game = new Battle(level, run.seed)
  let index = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[index]?.tick === tick) {
      expect(game.command(run.record[index++].command)).toEqual({ ok: true })
    }
    game.step()
    game.drain()
  }
  expect(game.record).toEqual(run.record)
  expect(game.stats).toEqual(run.stats)
  expect(game.phase).toBe(run.phase)
  expect(game.hearts).toBe(run.hearts)
  expect(game.stars).toBe(run.stars)
  expect(game.sparks).toBe(run.sparks)
  expect(game.gold).toBe(run.gold)
}

describe('首关打法与固定输入', () => {
  it('有两种首笔投资不同的过关打法，能无伤全清，开波后不操作会输', () => {
    const runs = meadowPlans.map((plan) => simulate(level, plan, seed))
    const idle = runs.find((run) => !run.towers.length)
    expect(idle?.record).toEqual([{ tick: 0, command: { op: 'launch' } }])
    expect(idle?.phase).toBe('lost')
    expect(idle?.stars).toBe(0)
    const perfect = runs.filter((run) => run.phase === 'won' && run.stars === 3)
    const openings = new Set(perfect.map((run) => JSON.stringify(run.record[0].command)))
    expect(openings.size).toBeGreaterThanOrEqual(2)
    for (const run of perfect) {
      expect(run.stats.cleared).toBe(level.sites.filter((site) => site.crystal).length)
      expect(run.stats.leaks).toBe(0)
      expect(run.hearts).toBe(level.hearts)
    }
    for (const run of runs) replay(run)
  })

  it('逐波实伤分开计算敌人与蜜晶，金币、射击、步数与终局相符', () => {
    const run = simulate(level, meadowPlans[2], seed)
    const waves = waveBudget(level)
    expect(run.waves).toHaveLength(level.waves.length)
    expect(run.gold).toBe(level.gold + run.stats.earned - run.spent)
    expect(run.stats.earned).toBe(run.waves.reduce((sum, wave) => sum + wave.earned, 0))
    expect(run.stats.shots).toBe(run.towers.reduce((sum, tower) => sum + tower.shots, 0))
    expect(run.ticks).toBe(run.waves.reduce((sum, wave) => sum + wave.ticks + wave.breakTicks, 0))
    const hp = level.sites.reduce((sum, site) => sum + (site.crystal?.hp ?? 0), 0)
    expect(run.stats.damage).toBe(run.enemyDamage + hp)
    for (const [i, wave] of run.waves.entries()) {
      expect(wave.enemyDamage).toBe(waves[i].hp)
      expect(wave.kills).toBe(waves[i].enemies)
      expect(wave.peakEnemies).toBeGreaterThan(0)
    }
  })

  it('阵容、操作和种子一致时，推迟点灯能挽救暮冠兽越线', () => {
    const runs = compareLights(level, seed)
    const [saved, early, timed, back] = runs
    for (const run of runs) {
      expect(run.towers.map(({ site, grade }) => [site, grade])).toEqual(
        saved.towers.map(({ site, grade }) => [site, grade]),
      )
      expect(run.record.filter(({ command }) => command.op !== 'light')).toEqual(saved.record)
      expect(run.waves.slice(0, 9)).toEqual(saved.waves.slice(0, 9))
      expect(run.sample?.ticks).toBe(LIGHT.ticks)
      replay(run)
    }
    expect(early.lights[0].sites).toEqual(timed.lights[0].sites)
    expect(timed.lights[0].tick - early.lights[0].tick).toBe(11 * HZ)
    expect(early.stats.lastLeak).toBe('crown')
    expect(timed.hearts).toBe(level.hearts)
    expect(timed.stars).toBe(3)
    expect(timed.sample?.enemyDamage).toBeGreaterThan(early.sample?.enemyDamage ?? 0)
    expect(timed.sample?.hits).toBeGreaterThan(early.sample?.hits ?? 0)
    expect(back.lights[0].tick).toBe(timed.lights[0].tick)
    expect(back.hearts).toBeLessThan(timed.hearts)
  })
})

describe('射程覆盖', () => {
  it('按线段截取圆内长度，拐角连续、相切忽略、圆外不计', () => {
    const path = [
      { x: -10, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 20 },
    ]
    expect(coverage(path, { x: 0, y: 0 }, 5)).toBeCloseTo(10)
    expect(coverage(path, { x: -5, y: -5 }, 5)).toBe(0)
    expect(coverage(path, { x: 3, y: 10 }, 5)).toBeCloseTo(8)
    expect(coverage(path, { x: 0, y: 0 }, 100)).toBeCloseTo(30)
    const ranges = rangeReport(level)
    expect(ranges).toHaveLength(level.sites.length)
    const span = (site: number) => ranges[site].towers[0].ranks[0].paths[0].length
    expect(span(3)).toBeGreaterThan(span(0))
  })
})

function nightBend(left: TowerKind, right: TowerKind): Strategy {
  return {
    name: '弯道两哨',
    clear: 'break',
    purchases: [
      [4, left],
      [6, right],
      [1, 'quill'],
      [2, 'quill'],
      [3, 'quill'],
      [5, 'quill'],
      [1, 'quill', 3],
      [2, 'quill', 3],
      [3, 'quill', 3],
      [5, 'quill', 3],
    ],
  }
}

it('蓝伞夜径同花 1760 金，换两座对空塔能守住飞行队，分段点灯可满星', () => {
  const stage = LEVELS[5]
  const ground = simulate(stage, nightBend('quill', 'quill'))
  const mixed = simulate(stage, nightBend('volt', 'pod'))
  const lit = simulate(stage, {
    ...nightBend('volt', 'pod'),
    lights: [
      { wave: 6, offset: 360, site: 4 },
      { wave: 7, offset: 420, site: 4 },
      { wave: 8, offset: 270, site: 4 },
      { wave: 8, offset: 450, site: 6 },
    ],
  })
  expect([ground.spent, mixed.spent, lit.spent]).toEqual([1760, 1760, 1760])
  expect(ground.phase).toBe('lost')
  expect(ground.stats).toMatchObject({ firstLeakWave: 3, lastLeak: 'medic', lights: 0 })
  expect(mixed.stats.lights).toBe(0)
  expect(mixed.hearts).toBe(6)
  expect(lit.stats.lights).toBe(4)
  expect(lit.stars).toBe(3)
})

const resistanceCases: {
  stage: Level
  wave: number
  kind: EnemyKind
  damage: DamageType
  plan: Strategy
}[] = [
  { stage: LEVELS[5], wave: 7, kind: 'medic', damage: 'magic', plan: nightBend('volt', 'volt') },
  {
    stage: LEVELS[6],
    wave: 8,
    kind: 'turtle',
    damage: 'physical',
    plan: { ...grottoPods, lights: grottoPods.lights?.slice(0, 2) },
  },
  {
    stage: LEVELS[9],
    wave: 10,
    kind: 'moth',
    damage: 'physical',
    plan: { ...campaign.sanctum[0], lights: [{ wave: 10, offset: 10 * HZ, site: 2 }] },
  },
]

it.each(resistanceCases)(
  '$stage.name 第 $wave 波起只去掉 $kind 的 $damage 抗性，同指令由漏怪变为满星',
  async ({ stage, wave, kind, damage, plan }) => {
    // 对照内核只读取测试私有副本。正式局始终用原始配置，地空、血量、甲盾和技能都不变。
    const copy = structuredClone(matchups)
    const rate = matchups.enemies[kind][damage]
    expect(rate).toBeGreaterThan(0)
    vi.resetModules()
    vi.doMock('../data/matchups.json', () => ({ default: copy }))
    try {
      const { Battle: Control } = await import('../src/core/battle')
      for (const trialSeed of [10086, 1, 7, 42]) {
        const run = simulate(stage, plan, trialSeed)
        expect(run.stats.firstLeakWave).toBeGreaterThanOrEqual(wave)
        const opening = run.waves[wave - 1].start
        copy.enemies[kind][damage] = rate
        const game = new Control(stage, trialSeed)
        let cursor = 0
        for (let tick = 0; tick < run.ticks && game.phase !== 'won' && game.phase !== 'lost'; tick++) {
          if (tick === opening) {
            expect(game.wave).toBe(wave)
            expect(game.launchedAt).toBe(opening)
            copy.enemies[kind][damage] = 0
          }
          while (run.record[cursor]?.tick === tick) {
            expect(game.command(run.record[cursor++].command).ok).toBe(true)
          }
          game.step()
          game.drain()
        }
        expect(game.record).toEqual(run.record)
        expect(game.towers.reduce((sum, tower) => sum + tower.spent, 0)).toBe(run.spent)
        expect(game.stars).toBe(3)
        expect(matchups.enemies[kind][damage]).toBe(rate)
      }
    } finally {
      vi.doUnmock('../data/matchups.json')
      vi.resetModules()
    }
  },
)
