import { expect, test } from 'vitest'
import type { Enemy } from '../src/core/types'
import { arrangeBars } from '../src/rendering/health-bars'

function actor(id: number, x: number, y: number, priority = 0) {
  const enemy: Enemy = {
    id,
    x,
    y,
    hp: 5,
    maxHp: 10,
    remaining: 100 + id,
    distance: 250 - id,
    born: 0,
    hitAt: -1,
    path: 0,
    kind: priority === 1 ? 'crown' : 'turtle',
    enraged: false,
    slow: 0,
    slowUntil: 0,
  }
  return { enemy, pos: { x, y }, priority }
}

test('密集处优先留最接近终点的一条，远处另一队照常显示', () => {
  const bars = arrangeBars(
    [actor(3, 232, 380), actor(2, 236, 358), actor(1, 203, 363), actor(4, 497, 370)],
    [],
    1,
    0,
    900,
    0,
  )
  expect(bars.map(({ enemy }) => enemy.id)).toEqual([1, 4])
})

test('在塔底等级标记下方留出空间，塔上下都有遮挡时始终为点名对象保留血量', () => {
  const target = actor(5, 250, 340)
  const spot = { x: 242, y: 217 }
  const bars = arrangeBars([target], [spot], 1, 0, 900, 0)
  expect(bars[0].y).toBeGreaterThan(340)
  const occupied = [spot, { x: 239, y: 422 }]
  expect(arrangeBars([target], occupied, 1, 0, 900, 0)).toHaveLength(0)
  target.priority = 2
  expect(arrangeBars([target], occupied, 1, 0, 900, 0)[0].enemy).toBe(target.enemy)
})

test('点名和首领交叠时先选目标，两队分开后可同时显示满血首领和远处护盾', () => {
  const focus = actor(3, 130, 245, 2)
  const elite = actor(4, 131, 198, 1)
  const shield = actor(2, 380, 124)
  const plain = actor(1, 636, 143)
  for (const a of [elite, focus, shield, plain]) a.enemy.hp = a.enemy.maxHp
  shield.enemy.shield = 10
  const bars = arrangeBars([plain, shield, elite, focus], [], 0.62, 70, 670, 0)
  expect(bars.map(({ enemy }) => enemy.id)).toEqual([3, 4, 2])
  expect(bars.every(({ y }) => y >= 70 && y < 670)).toBe(true)
})

test('普通条让开暮冠兽的脸，先试脚下，脚下也被挡时只留精英条', () => {
  const crown = actor(5, 237, 158, 1)
  const turtle = actor(3, 245, 171)
  const show = (bottom: number) => arrangeBars([turtle, crown], [], 0.385, 66, bottom, 5140)
  const moved = show(660)
  expect(moved.map(({ enemy }) => enemy.id)).toEqual([5, 3])
  expect(moved[1].y).toBeGreaterThan(turtle.pos.y)
  expect(show(177).map(({ enemy }) => enemy.id)).toEqual([5])
})

test('未受伤小兽不显示空余信息，触屏缩放不改变敌人的坐标、护盾和血量', () => {
  const healthy = actor(4, 100, 65)
  healthy.enemy.hp = 10
  const targeted = actor(2, 100, 72, 2)
  const original = structuredClone(targeted)
  const bars = arrangeBars([healthy, targeted], [], 0.26, 64, 420, 0)
  expect(bars).toHaveLength(1)
  expect(bars[0].y).toBeGreaterThanOrEqual(64)
  expect(targeted).toEqual(original)
})
