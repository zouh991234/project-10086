import { expect, test } from 'vitest'
import { medalStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS, TOWERS } from '../src/core/content'
import type { Command, TowerKind } from '../src/core/types'
import { meadowAdvice, nextSwarm } from '../src/ui/waves'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

function issue(game: Battle, command: Command) {
  expect(game.command(command)).toEqual({ ok: true })
}

function eighthWave(kind: TowerKind = 'pod') {
  const game = new Battle(LEVELS[0])
  issue(game, { op: 'build', site: 2, kind })
  issue(game, { op: 'launch' })
  game.wave = 8
  return game
}

test('预告仍报两种数量，进攻时提前为弯道留建炮费，钱够就能补炮', () => {
  const game = eighthWave()
  const price = TOWERS.nut.ranks[0].cost
  game.gold = price - 1
  game.sparks = 2
  expect(nextSwarm(game)).toBe('下波共 36 只 · 14 只岩甲龟')
  expect(meadowAdvice(game)).toBe(`攒够 ${price} 金，在弯道补爆栗炮`)
  game.gold++
  expect(meadowAdvice(game)).toBe('下波龟群扎堆，在弯道补爆栗炮')
  game.phase = 'break'
  expect(meadowAdvice(game)).toContain('弯道补爆栗炮')
  expect(game.record).toHaveLength(2)
  expect(game.gold).toBe(price)
  expect(game.sparks).toBe(2)
})

test('波间买不起炮时按萤火余量安排点灯，没有萤火则继续攒钱', () => {
  const game = eighthWave()
  game.phase = 'break'
  expect(meadowAdvice(game)).toContain('攒够')
  game.sparks = 1
  expect(meadowAdvice(game)).toBe('龟群到后弯，拖萤火到塔上')
  game.sparks = 2
  expect(meadowAdvice(game)).toBe('龟群过两道弯，分两次拖萤火')
})

test('先升出一座二级爆栗炮，再提示利用萤火，不要求把每座都升满', () => {
  const game = eighthWave('nut')
  const price = TOWERS.nut.ranks[1].cost
  game.gold = price - 1
  game.sparks = 1
  expect(meadowAdvice(game)).toBe(`攒够 ${price} 金，爆栗炮升二级`)
  game.gold++
  expect(meadowAdvice(game)).toBe('先把爆栗炮升到二级，拦住龟群')
  issue(game, { op: 'upgrade', site: 2 })
  expect(meadowAdvice(game)).toBe('下波龟群进弯，拖萤火到爆栗炮')
  game.gold = 400
  issue(game, { op: 'build', site: 3, kind: 'nut' })
  issue(game, { op: 'upgrade', site: 2 })
  expect(meadowAdvice(game)).toBe('下波龟群进弯，拖萤火到爆栗炮')
  game.sparks = 0
  expect(meadowAdvice(game)).toContain('波间打碎蜜晶')
  game.crystals = []
  expect(meadowAdvice(game)).toBe('下波集火龟群中间那只')
})

test('木台已满且没有萤火或蜜晶时，只建议集火', () => {
  const game = eighthWave()
  game.crystals = []
  game.gold = 1100
  for (const site of game.level.sites.keys()) {
    if (site !== 2) issue(game, { op: 'build', site, kind: 'pod' })
  }
  expect(meadowAdvice(game)).toBe('下波优先集火快到终点的岩甲龟')
})

test('一枝成林不引导混塔，同种炮可以升级，失去资格后只给普通战术', () => {
  const id = 'one-variety'
  const game = eighthWave()
  game.gold = 300
  expect(meadowAdvice(game, id)).toBe('波间打碎蜜晶，攒萤火拦龟群')
  game.sparks = 2
  expect(meadowAdvice(game, id)).toContain('分两次拖萤火')
  game.sparks = 1
  expect(meadowAdvice(game, id)).toContain('后弯，拖萤火到塔上')
  issue(game, { op: 'build', site: 3, kind: 'bell' })
  expect(medalStatus(game, id)?.state).toBe('missed')
  expect(meadowAdvice(game, id)).toBe(meadowAdvice(game))
  expect(meadowAdvice(eighthWave('nut'), id)).toContain('爆栗炮升二级')
})

test('其余首关目标允许补炮和点灯，沿用普通的龟群战术', () => {
  const game = eighthWave()
  game.stats.clearWave = 2
  game.stats.cleared = 4
  game.crystals = []
  game.sparks = 4
  game.gold = 300
  const goals = [
    'honey-harvest',
    'firefly-parade',
    'pod-pair',
    'frost-burst',
    'early-harvest',
    'second-spring',
  ]
  for (const id of goals) {
    expect(medalStatus(game, id)?.state).toBe('tracking')
    expect(meadowAdvice(game, id)).toContain('弯道补爆栗炮')
  }
  issue(game, { op: 'build', site: 8, kind: 'nut' })
  issue(game, { op: 'upgrade', site: 8 })
  for (const id of goals) expect(meadowAdvice(game, id)).toContain('拖萤火到爆栗炮')
})

test('一萤守草甸即使余额足也不追加投入，用过一次灯就只提示集火', () => {
  const id = 'prism-meadow'
  const game = new Battle(LEVELS[0])
  const plan = campaign.meadow[0]
  const { waves, record } = simulate(game.level, { ...plan, purchases: plan.purchases.slice(0, 6) })
  const eighth = waves[7]
  let cursor = 0
  for (let tick = 0; tick < eighth.start + eighth.ticks; tick++) {
    while (record[cursor]?.tick === tick) issue(game, record[cursor++].command)
    game.step()
    game.drain()
  }
  expect(game.phase).toBe('break')
  expect(game.gold).toBe(509)
  expect(medalStatus(game, id)?.summary).toBe('投入 720/720 金 · 点灯 0/1')
  expect(meadowAdvice(game, id)).toBe('把唯一一次点灯留给暮冠兽')
  issue(game, { op: 'light', site: 2 })
  expect(game.sparks).toBe(3)
  expect(meadowAdvice(game, id)).toBe('下波龟群进弯时，手动集火')
  issue(game, { op: 'upgrade', site: 2 })
  expect(medalStatus(game, id)?.state).toBe('missed')
  expect(meadowAdvice(game, id)).toBe(meadowAdvice(game))
  expect(meadowAdvice(eighthWave(), id)).toBe('波间打碎蜜晶，末波再点灯')
})
