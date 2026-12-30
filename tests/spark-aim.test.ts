import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { LIGHT, TOWER_IDS } from '../src/core/types'
import { aimSpark } from '../src/rendering/spark-aim'
import { Viewport } from '../src/rendering/viewport'

function field() {
  // 0 号居中，等距 1/2 按站位排。3 号在圈缘，4 号在圈外，5 号为风车。
  const game = new Battle({
    ...LEVELS[0],
    gold: 6000,
    available: [...TOWER_IDS],
    sites: [
      { x: 800, y: 450 },
      { x: 550, y: 450 },
      { x: 1050, y: 450 },
      { x: 800 + LIGHT.reach, y: 450 },
      { x: 800 - LIGHT.reach - 1, y: 450 },
      { x: 800, y: 200 },
      { x: 800, y: 750 },
    ],
  })
  for (const site of [4, 3, 2, 1, 0, 5]) {
    const kind = site === 5 ? 'fan' : site === 0 ? 'prism' : 'pod'
    expect(game.command({ op: 'build', kind, site }).ok).toBe(true)
  }
  game.sparks = 2
  return game
}

test.each([
  [1366, 768],
  [390, 844],
  [568, 320],
  [320, 568],
])('%i×%i 点亮范围随实际投影，预览直连和余光与松手时相同', (w, h) => {
  const game = field()
  const view = new Viewport(w, h)
  const at = (site: number) => aimSpark(game, view, view.project(game.level.sites[site]))
  const before = JSON.stringify(game.record)
  expect(at(5).state).toBe('blocked')
  expect(at(6).state).toBe('empty')
  const drop = at(0)
  expect(drop.state).toBe('aim')
  expect(drop.targets.filter((t) => !t.from).map((t) => t.tower.site)).toEqual([0, 1, 2])
  expect(drop.targets.filter((t) => t.from).map((t) => t.tower.site)).toEqual([4])
  expect(game.sparks).toBe(2)
  expect(JSON.stringify(game.record)).toBe(before)
  expect(game.command({ op: 'light', site: 0 })).toEqual({ ok: true })
  expect(game.sparks).toBe(1)
  for (const { tower, until } of drop.targets) expect(tower.litUntil).toBe(until)
  expect(at(0).state).toBe('blocked')
  expect(game.command({ op: 'light', site: 0 }).ok).toBe(false)
  expect(game.sparks).toBe(1)
})

test('只给圈缘内的攻击塔直连。暂停或无萤火时不能投放', () => {
  const game = field()
  for (const site of [1, 2]) expect(game.command({ op: 'sell', site }).ok).toBe(true)
  const view = new Viewport(780, 360)
  const at = () => aimSpark(game, view, view.project(game.level.sites[0]))
  expect(
    at()
      .targets.filter((t) => !t.from)
      .map((t) => t.tower.site),
  ).toEqual([0, 3])
  game.sparks = 0
  expect(at().state).toBe('blocked')
  game.sparks = 1
  expect(game.command({ op: 'pause' }).ok).toBe(true)
  expect(at().state).toBe('blocked')
})
