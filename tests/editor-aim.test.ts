import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { LEVELS } from '../src/core/content'
import { type Command, WORLD } from '../src/core/types'
import { Trial } from '../src/editor/trial'
import { enemyAnchor } from '../src/rendering/actors'
import { Board } from '../src/rendering/board'
import { Viewport } from '../src/rendering/viewport'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

test('工坊选塔后误点已建塔和蜜晶，保留建造选择且只在点中空木台时扣款', () => {
  const game = new Battle(LEVELS[0])
  expect(game.command({ op: 'build', kind: 'pod', site: 2 }).ok).toBe(true)
  game.command({ op: 'launch' })
  const messages: string[] = []
  const trial: Trial = Object.assign(Object.create(Trial.prototype), {
    game, board: new Board(game.level, {}), view: { viewport: new Viewport(WORLD.width, WORLD.height) },
    selection: { site: null, kind: 'pod', lighting: false },
    refresh: (message: string) => messages.push(message),
    send: (command: Command) => game.command(command),
  })
  trial.hit(game.level.sites[2])
  trial.hit(game.level.sites[8])
  expect(messages[0]).toContain('已有防御塔')
  expect(messages[1]).toContain('蜜晶')
  expect(game.focus).toBeNull()
  expect(game.gold).toBe(90)
  trial.hit(game.level.sites[0])
  expect(game.gold).toBe(0)
  expect(game.towers.map((tower) => tower.site)).toEqual([2, 0])
})

test('工坊试跑按实际绘制步点击暮冠兽重心，重叠时可选中并取消', () => {
  const level = LEVELS.find((item) => item.id === 'falls')
  if (!level) throw new Error('缺少丹枫瀑布')
  const run = simulate(level, campaign.falls[0])
  const game = new Battle(level, run.seed)
  const board = new Board(level, {})
  const viewport = new Viewport(WORLD.width, WORLD.height)
  // 与试跑画布相同的设计坐标。绕过 DOM 控件，保留 Trial.hit 与实际战斗指令。
  const trial: Trial = Object.assign(Object.create(Trial.prototype), {
    game, board, view: { viewport },
    selection: { site: null, kind: null, lighting: false },
    refresh: () => {},
    send: (command: Command) => game.command(command),
  })
  let cursor = 0
  let samples = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[cursor]?.tick === tick) expect(game.command(run.record[cursor++].command).ok).toBe(true)
    game.step()
    game.drain()
    const boss = game.enemies.find((enemy) => enemy.kind === 'crown')
    if (!boss || !game.towers.some((tower) => inRange(tower, boss))) continue
    const point = enemyAnchor(boss, game.tick, board.position(viewport, boss), viewport.scale)
    trial.hit(point)
    expect(game.focus, `第 ${game.tick} 步`).toEqual({ type: 'enemy', id: boss.id })
    trial.hit(point)
    expect(game.focus).toBeNull()
    samples++
  }
  expect(samples).toBeGreaterThan(0)
  expect(game.stats).toEqual(run.stats)
})
