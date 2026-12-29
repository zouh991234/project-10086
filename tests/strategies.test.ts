import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HZ, LIGHT } from '../src/core/types'
import {
  compareLights,
  coverage,
  meadowPlans,
  rangeReport,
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
