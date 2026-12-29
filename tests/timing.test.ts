import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { FixedClock } from '../src/core/clock'
import { LEVELS } from '../src/core/content'
import { Viewport } from '../src/rendering/viewport'
import { meadowPlans, simulate } from '../tools/strategies'

test.each([10086, 0, 1, 0xffffffff])(
  '固定种子 %i 各档帧率和倍速下的首关结果相同',
  (seed) => {
    const level = LEVELS[0]
    const run = simulate(level, meadowPlans[2], seed)
    const results = new Map<number, string>()
    for (const speed of [1, 2] as const) {
      for (const frames of [[1000 / 30], [1000 / 60], [1000 / 120], [10, 73, 19, 217, 30]]) {
        const game = new Battle(level, seed)
        const clock = new FixedClock()
        let frame = 0,
          cursor = 0
        while (game.tick < run.ticks && frame < run.ticks * 6) {
          clock.advance(frames[frame++ % frames.length], speed, () => {
            if (game.tick >= run.ticks) return
            while (run.record[cursor]?.tick === game.tick) {
              const resp = game.command(run.record[cursor++].command)
              if (!resp.ok) throw new Error(resp.reason)
            }
            game.step()
            game.drain()
            if (game.tick % 90 === 0) {
              const key = game.tick
              const view = JSON.stringify([
                game.hearts,
                game.gold,
                game.wave,
                game.enemies,
                game.shots,
                game.towers,
                game.focus,
                game.stats,
              ])
              if (!results.has(key)) results.set(key, view)
              else expect(view).toEqual(results.get(key))
            }
          })
        }
        expect(game.tick).toBe(run.ticks)
        expect(game.phase).toBe(run.phase)
        expect(game.record).toEqual(run.record)
        expect(game.stats).toEqual(run.stats)
        expect(game.gold).toBe(run.gold)
        expect(game.stars).toBe(3)
      }
    }
  },
  20000,
)

test.each([
  [1440, 900],
  [390, 844],
  [568, 320],
  [320, 568],
  [768, 1024],
  [2560, 1080],
])('在 %i × %i 以同一矩阵绘制和选取所有塔位', (width, height) => {
  const v = new Viewport(width, height, { top: 64, bottom: 182 })
  for (const level of LEVELS) {
    for (const p of level.sites) {
      const screen = v.project(p)
      const world = v.unproject(screen)
      expect(world.x).toBeCloseTo(p.x, 8)
      expect(world.y).toBeCloseTo(p.y, 8)
      expect(screen.x).toBeGreaterThan(0)
      expect(screen.x).toBeLessThan(width)
      expect(screen.y).toBeGreaterThan(0)
      expect(screen.y).toBeLessThan(height)
    }
  }
})
