import { expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import type { Point } from '../src/core/types'
import { Effects } from '../src/rendering/effects'
import { Viewport } from '../src/rendering/viewport'

const wide = new Viewport(1280, 720)
const tall = new Viewport(390, 844)
const cash = { x: 86, y: 32 }
const kill = Object.freeze({ type: 'kill', x: 260, y: 369, amount: 7 } as const)

// 从星币外沿与金额文字的实际绘制中记录位置，不访问特效队列。
function frame(
  effects: Effects,
  now: number,
  view = wide,
  reduce = false,
  sites: Point[] = [],
  bars: (Point & { width: number; height: number })[] = [],
) {
  const coins: Point[] = []
  const labels: (Point & { text: string })[] = []
  const pen = {
    save: vi.fn(),
    restore: vi.fn(),
    strokeText: vi.fn(),
    fillText(text: string, x: number, y: number) {
      labels.push({ text, x, y })
    },
    beginPath: vi.fn(),
    arc: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    ellipse(x: number, y: number) {
      coins.push({ x, y })
    },
  }
  effects.draw(pen as unknown as CanvasRenderingContext2D, view, {}, now, reduce, cash, { sites, bars })
  return { coins, labels, texts: labels.map((label) => label.text) }
}

test('单次立即反馈，连续击杀只累计显示金额，原事件和首枚飞币的寿命不变', () => {
  const effects = new Effects()
  effects.receive(kill, 0)
  const first = frame(effects, 0)
  expect(first.texts).toEqual(['+7'])
  expect(first.coins).toHaveLength(1)
  expect(first.coins[0].y).toBeLessThan(wide.project(kill).y - 120 * wide.scale)
  effects.receive({ ...kill, x: 310 }, 110)
  effects.receive({ ...kill, amount: 8 }, 319)
  const merged = frame(effects, 320)
  expect(merged.texts).toEqual(['+22'])
  expect(merged.coins).toHaveLength(1)
  expect(merged.coins[0].x).toBe(first.coins[0].x)
  expect(kill.amount).toBe(7)
  const flying = frame(effects, 679)
  expect(flying.texts).toEqual([])
  expect(flying.coins).toHaveLength(1)
  expect(Math.hypot(flying.coins[0].x - cash.x, flying.coins[0].y - cash.y)).toBeLessThan(4)
  expect(frame(effects, 680).coins).toHaveLength(0)
})

test('金额遇到木台时让到另一侧，币和数字仍作为一个整体移动', () => {
  const effects = new Effects()
  effects.receive(kill, 0)
  const drawn = frame(effects, 0)
  const center = wide.project(kill)
  const blocked = [drawn.labels[0]]
  const shifted = frame(effects, 0, wide, false, blocked)
  expect(shifted.coins[0].x).toBeLessThan(center.x)
  expect(shifted.labels[0].x).toBeLessThan(shifted.coins[0].x)
  effects.receive(kill, 80)
  const larger = frame(effects, 120, wide, false, blocked)
  expect(larger.texts).toEqual(['+14'])
  expect(larger.coins[0].x).toBe(shifted.coins[0].x)
})

test('飞币让开正在显示的血条，血条消失和合并金额时沿原路径上浮', () => {
  const sites: Point[] = []
  const sample = new Effects()
  sample.receive(kill, 0)
  const original = frame(sample, 0).labels[0]
  const bars = [{ x: original.x, y: original.y - 2, width: 32, height: 5 }]
  const effects = new Effects()
  effects.receive(kill, 0)
  const moved = frame(effects, 0, wide, false, sites, bars).labels[0]
  expect(moved.x).toBeLessThan(wide.project(kill).x)
  effects.receive(kill, 120)
  const merged = frame(effects, 200, wide, false, sites).labels[0]
  expect(merged.x).toBeLessThan(moved.x)
  expect(merged.y).toBeLessThan(moved.y)
  expect(merged.text).toBe('+14')
  const rotated = frame(effects, 240, tall, false, sites).labels[0]
  expect(rotated.x).toBeLessThan(tall.project(kill).x)
  expect(rotated.x).toBeGreaterThan(0)
})

test('靠边击杀首领时给三位数奖励和上浮留出空间', () => {
  for (const view of [wide, tall, new Viewport(320, 568), new Viewport(1024, 1550)]) {
    const size = Math.max(13, 24 * view.scale)
    for (const x of [0, 6 * size, view.width - 6 * size, view.width]) {
      const effects = new Effects()
      const p = view.unproject({ x, y: view.offsetY + 30 })
      effects.receive({ type: 'kill', ...p, amount: 100 }, 0)
      const { labels, coins } = frame(effects, 400, view)
      expect(labels[0].x).toBeGreaterThan(1.5 * size)
      expect(labels[0].x).toBeLessThan(view.width - 1.5 * size)
      expect(labels[0].y).toBeGreaterThanOrEqual(view.offsetY + size)
      expect(coins[0].y).toBeCloseTo(labels[0].y)
    }
  }
})

test('合并始终以首只小兽为准，圆外、到时、清障和售塔独立', () => {
  const effects = new Effects()
  effects.receive(kill, 0)
  effects.receive({ ...kill, x: kill.x + 112 }, 100)
  effects.receive({ ...kill, x: kill.x + 180, amount: 18 }, 150)
  effects.receive({ ...kill, x: kill.x - 80, y: kill.y + 80, amount: 4 }, 180)
  effects.receive({ ...kill, type: 'clear', amount: 45 }, 190)
  effects.receive({ ...kill, type: 'sell', amount: 67 }, 200)
  expect(frame(effects, 200, tall, true).texts).toEqual(['+14', '+18', '+4', '+45', '+67'])
  effects.receive({ ...kill, amount: 8 }, 320)
  expect(frame(effects, 450, wide, true).texts).toEqual(['+18', '+4', '+45', '+67', '+8'])
})

test('竖屏让出来怪的纵列，减少动态效果时原地显示合计且不飞币', () => {
  const effects = new Effects()
  effects.receive(kill, 0)
  effects.receive({ ...kill, amount: 8 }, 80)
  const still = frame(effects, 100, tall, true)
  expect(still.texts).toEqual(['+15'])
  for (const p of [...still.coins, ...still.labels]) {
    expect(p.x).toBeLessThan(tall.project(kill).x - 60 * tall.scale)
    expect(p.y).toBeGreaterThan(tall.offsetY)
  }
  expect(frame(effects, 290, tall, true)).toEqual(still)
  expect(frame(effects, 500, tall, true).coins).toHaveLength(0)
})

test('已有 52 组效果仍显示合并金额，新增一组才移除最早一组', () => {
  const effects = new Effects()
  effects.receive(kill, 0)
  const hit = { type: 'impact', x: 600, y: 600 } as const
  for (let i = 0; i < 51; i++) effects.receive(hit, 10)
  effects.receive(kill, 20)
  expect(frame(effects, 20, wide, true).texts).toEqual(['+14'])
  effects.receive(hit, 30)
  expect(frame(effects, 30, wide, true).coins).toHaveLength(0)
})

test('末波同一炮击杀两只，未绘制时即已胜利并全额入账', () => {
  const game = new Battle({
    ...LEVELS[0],
    hpScale: 0.5,
    sites: [{ x: 100, y: 300 }],
    waves: [{ title: '末波', groups: [{ kind: 'puff', count: 2, at: 0, gap: 1, path: 0 }] }],
  })
  expect(game.command({ op: 'build', site: 0, kind: 'nut' }).ok).toBe(true)
  const initial = game.gold
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  for (let i = 0; i < 30 && game.phase === 'active'; i++) game.step()
  expect(game.phase).toBe('won')
  expect(game.gold).toBe(initial + 14)
  const effects = new Effects()
  const kills = game.drain().filter((event) => event.type === 'kill')
  for (const event of kills) effects.receive(event, 0)
  expect(kills.map((event) => event.amount)).toEqual([7, 7])
  expect(frame(effects, 0).texts).toEqual(['+14'])
  expect(game.gold).toBe(initial + 14)
})
