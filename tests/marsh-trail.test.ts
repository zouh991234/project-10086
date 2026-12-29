import { expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { distance } from '../src/core/path'
import { HZ } from '../src/core/types'
import { drawMarshTrail } from '../src/rendering/marsh-trail'
import type { Pen } from '../src/rendering/paint'
import { Viewport } from '../src/rendering/viewport'
import { hint } from '../src/ui/hud'

const marsh = LEVELS[7]
const wide = new Viewport(1280, 720)

function frame(game: Battle, view = wide, time = 0) {
  const pen = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn<(x: number, y: number) => void>(),
    rotate: vi.fn<(angle: number) => void>(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn<(x: number, y: number) => void>(),
    stroke: vi.fn(),
  }
  drawMarshTrail(pen as unknown as Pen, view, game, time)
  expect(pen.save.mock.calls.length).toBe(pen.restore.mock.calls.length)
  if (!pen.stroke.mock.calls.length) return []
  return pen.translate.mock.calls.map(([x, y], i) => ({
    x,
    y,
    angle: pen.rotate.mock.calls[i][0],
    tips: pen.lineTo.mock.calls.slice(i * 4, i * 4 + 4).filter(([, dy]) => dy === 0),
  }))
}

function rest(level = marsh, sites = [2, 5]) {
  const game = new Battle(level)
  for (const site of sites) expect(game.command({ op: 'build', kind: 'nut', site }).ok).toBe(true)
  expect(frame(game)).toEqual([])
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  expect(frame(game)).toEqual([])
  for (let i = 0; i < 20 * HZ && game.phase === 'active'; i++) game.step()
  expect(game.phase).toBe('break')
  expect(game.wave).toBe(1)
  return game
}

test.each(['提前', '自动'])('月莲环池%s开波，两侧箭头分别在灰籽团和紫绒球转出中路时收起', (mode) => {
  const game = rest()
  const preview = frame(game)
  expect(preview).toHaveLength(2)
  const clear = { kind: null, site: null, lighting: false }
  expect(hint(game, clear, true, false)).toContain('下波绕外圈')
  expect(hint(game, { ...clear, site: 2 }, true, false)).not.toContain('下波绕外圈')
  const wait = mode === '提前' ? HZ : marsh.breakTicks
  for (let i = 1; i < wait; i++) game.step()
  expect(frame(game)).toEqual(preview)
  game.step()
  if (mode === '提前') expect(game.command({ op: 'launch' }).ok).toBe(true)
  expect(game.wave).toBe(2)
  expect(hint(game, clear, true, false)).not.toContain('下波绕外圈')
  expect(frame(game)).toEqual(preview)

  // 炮台在桥头，领头小兽会实际走过两个分叉。
  for (let step = 1; step <= 148; step++) {
    game.step()
    if (step === 41 || step === 42) {
      const seed = game.enemies.find((enemy) => enemy.path === 0)
      expect(seed?.kind).toBe('seed')
      expect(seed && seed.y <= 374).toBe(step === 42)
      expect(frame(game)).toEqual(step === 41 ? preview : preview.slice(1))
    }
    if (step === 147 || step === 148) {
      const puff = game.enemies.find((enemy) => enemy.path === 3)
      expect(puff?.kind).toBe('puff')
      expect(puff && puff.y >= 480).toBe(step === 148)
      expect(frame(game)).toEqual(step === 147 ? preview.slice(1) : [])
    }
  }
  for (let i = 0; i < 20 * HZ && game.phase === 'active'; i++) game.step()
  expect(game.phase).toBe('break')
  expect(frame(game)).toEqual([])
})

test('入口拦下领头小兽后，同路后续编队不会重新点亮箭头', () => {
  const game = rest(marsh, [0, 1])
  const kills = game.stats.kills
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  for (let i = 0; i < 42; i++) game.step()
  expect(game.stats.kills).toBeGreaterThan(kills)
  expect(frame(game)).toHaveLength(1)
  for (let i = 42; i < 160; i++) game.step()
  expect(game.enemies.some((enemy) => enemy.kind === 'fox')).toBe(true)
  expect(frame(game)).toEqual([])
})

test('只在月莲环池第二波实际使用的外侧分支上画箭头', () => {
  expect(frame(rest({ ...marsh, id: 'other' }))).toEqual([])
  expect(frame(rest({ ...marsh, map: 'other' }))).toEqual([])
  const level = structuredClone(marsh)
  level.waves[1].groups = level.waves[1].groups.filter((group) => group.path === 0)
  expect(frame(rest(level))).toEqual(frame(rest()).slice(0, 1))
})

test('横竖屏箭头顺路而行，避开木台，减少动态效果时位置固定', () => {
  const game = rest()
  for (const view of [wide, new Viewport(568, 320), new Viewport(320, 568), new Viewport(390, 844)]) {
    const still = frame(game, view)
    expect(still).toHaveLength(2)
    for (const [i, arrow] of still.entries()) {
      const path = marsh.paths[i === 0 ? 0 : 3]
      const start = view.project(path[5])
      const end = view.project(path[6])
      expect(arrow).toMatchObject(start)
      expect(arrow.angle).toBeCloseTo(Math.atan2(end.y - start.y, end.x - start.x))
      expect(arrow.tips).toHaveLength(2)
      for (const [index, [dx]] of arrow.tips.entries()) {
        const tip = {
          x: arrow.x + Math.cos(arrow.angle) * dx * view.scale,
          y: arrow.y + Math.sin(arrow.angle) * dx * view.scale,
        }
        expect(distance(tip, index === 0 ? start : end) / view.scale).toBeLessThan(12)
        for (const site of marsh.sites)
          expect(distance(view.project(site), tip) / view.scale).toBeGreaterThan(95)
      }
    }
    expect(frame(game, view, 400)).not.toEqual(still)
    game.step()
    expect(frame(game, view)).toEqual(still)
  }
})
