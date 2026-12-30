import { afterEach, expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { ENEMIES, LEVELS } from '../src/core/content'
import type { Command, Enemy, Point } from '../src/core/types'
import { Board } from '../src/rendering/board'
import { hitsHero } from '../src/rendering/actors'
import { Viewport } from '../src/rendering/viewport'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

// 从暮冠兽的落脚点、起伏和受击位移独立算出画面准星，避免直接复用命中检测的坐标。
function crownReticle(enemy: Enemy, tick: number, feet: Point, scale: number) {
  const stride = (enemy.distance / 73 + enemy.id * 0.27) % 1
  const hop = Math.sin(stride * Math.PI) * 3
  const recoil = Math.max(0, 1 - (tick - enemy.hitAt) / 5)
  return { x: feet.x, y: feet.y + (12 - hop - recoil * 6 - ENEMIES.crown.size * 0.36) * scale }
}

afterEach(() => vi.unstubAllGlobals())

test.each([[320, 568], [390, 844], [844, 390], [1366, 768], [1024, 1024]])(
  '全章 %i × %i 终点英雄按画面朝向响应头部、胸口和脚下，身后空地不出招',
  (width, height) => {
    const v = new Viewport(width, height)
    for (const level of LEVELS) {
      const path = level.paths[0]
      const goal = v.project(path[path.length - 1])
      const game = new Battle(level)
      for (const y of [-119, -42, 0, 38])
        expect(hitsHero(game, v, { x: goal.x, y: goal.y + y * v.scale })).toBe(true)
      for (const side of [-1, 1])
        expect(hitsHero(game, v, { x: goal.x + side * 120 * v.scale, y: goal.y })).toBe(false)
      expect(hitsHero(game, v, { x: goal.x, y: goal.y + 104 * v.scale })).toBe(false)
    }
  },
)

test.each([
  [390, 844],
  [1366, 768],
])('丹枫瀑布 %i × %i 密集敌群中点暮冠兽准星，再点一次取消', async (width, height) => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  const { Session } = await import('../src/ui/session')
  const level = LEVELS.find((l) => l.id === 'falls')
  if (!level) throw new Error('缺少丹枫瀑布')
  const run = simulate(level, campaign.falls[0])
  const game = new Battle(level, run.seed)
  const board = new Board(level, {})
  const v = new Viewport(width, height, { top: 64, bottom: 182 })

  // 保留战场选取和战斗指令，跳过 DOM、音效和绘制。误点塔位同样计为未点中首领。
  const session: InstanceType<typeof Session> = Object.assign(Object.create(Session.prototype), {
    game,
    board,
    v,
    drag: { preview: undefined },
    selection: { site: null, kind: null, lighting: false },
    clock: { fraction: 0 },
    sound: { cue: vi.fn() },
    site: vi.fn(),
    refresh: vi.fn(),
    send: (command: Command) => game.command(command).ok,
  })
  let cursor = 0
  let samples = 0
  let misses = 0
  let failedCancels = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[cursor]?.tick === tick) {
      expect(game.command(run.record[cursor++].command).ok).toBe(true)
    }
    game.step()
    game.drain()
    const boss = game.enemies.find((enemy) => enemy.kind === 'crown')
    if (!boss || !game.towers.some((tower) => inRange(tower, boss))) continue
    samples++
    const point = crownReticle(boss, game.tick, board.position(v, boss, 0), v.scale)
    session.hit(point)
    if (game.focus?.type !== 'enemy' || game.focus.id !== boss.id) {
      misses++
      // 即使首次点偏，也从确已点名首领的状态独立检查取消。
      expect(game.command({ op: 'focus', target: { type: 'enemy', id: boss.id } }).ok).toBe(true)
    }
    session.hit(point)
    if (game.focus) {
      failedCancels++
      game.command({ op: 'focus', target: null })
    }
  }
  expect(game.phase).toBe('won')
  expect(game.stats).toEqual(run.stats)
  expect(samples).toBeGreaterThan(0)
  expect({ misses, failedCancels }, `可点名 ${samples} 步`).toEqual({ misses: 0, failedCancels: 0 })
})
