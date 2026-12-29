import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HZ } from '../src/core/types'
import { millEntrance, millEntranceFrame } from '../src/rendering/mill-entrance'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

const mill = LEVELS[1]
const plan = simulate(mill, campaign.mill[0])

test('只有风车麦丘的第二扇门使用这组提示', () => {
  expect(LEVELS.map(millEntrance).filter(Boolean)).toEqual([{ wave: 5, at: 221 }])
})

test.each(['自动', '提前'])('第四波歇息到第五波%s开波，箭头保留至首只下路灰籽团出洞', (mode) => {
  const gate = millEntrance(mill)
  if (!gate) throw new Error('风车麦丘未找到第二入口')
  const game = new Battle(mill, plan.seed)
  const frame = (motion = true) => millEntranceFrame(gate, game, motion)
  const fourth = plan.waves[3]
  let cursor = 0
  for (let tick = 0; tick < fourth.start + fourth.ticks; tick++) {
    while (plan.record[cursor]?.tick === tick)
      expect(game.command(plan.record[cursor++].command).ok).toBe(true)
    if (frame()) throw new Error(`第 ${tick} 步提前提示了第二入口`)
    game.step()
    game.drain()
  }
  expect(game.phase).toBe('break')
  expect(game.wave).toBe(4)
  const preview = frame()
  expect(preview?.arrows).toBeGreaterThan(0)
  expect(preview).toMatchObject({ opening: 0, glow: 0 })
  const wait = mode === '提前' ? HZ : mill.breakTicks
  for (let i = 0; i < wait; i++) {
    expect(frame()).toEqual(preview)
    expect(frame(false)).toEqual(preview)
    game.step()
  }
  if (mode === '提前') expect(game.command({ op: 'launch' }).ok).toBe(true)
  expect(game.wave).toBe(5)
  expect(game.launchedAt).toBe(game.tick)
  expect(frame()).toEqual(preview)

  // 直接按战斗实际生成的小兽检查，避免测试和绘制同时算错第一步。
  for (let step = 0; step < 222; step++) {
    expect(game.enemies.some((enemy) => enemy.path === 1)).toBe(false)
    expect(frame()?.arrows).toBeGreaterThan(0)
    expect(frame(false)?.arrows).toBeGreaterThan(0)
    expect(frame(false)?.opening).toBe(0)
    if (step < 222 - 2.5 * HZ) expect(frame()).toEqual(preview)
    else expect(frame()?.glow).toBe(1)
    if (step <= 222 - HZ) expect(frame()?.opening).toBe(0)
    else expect(frame()?.opening).toBeGreaterThan(0)
    game.step()
  }
  expect(game.enemies.find((enemy) => enemy.path === 1)?.kind).toBe('seed')
  expect(frame()).toEqual({ arrows: 1, glow: 1, opening: 1 })
  expect(frame(false)).toEqual(frame())
  for (let i = 0; i < HZ / 2; i++) game.step()
  expect(frame()?.arrows).toBe(0)
  for (let i = 0; i < HZ * 2; i++) game.step()
  expect(frame()).toEqual({ arrows: 0, glow: 0, opening: 1 })
})
