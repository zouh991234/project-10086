import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HERO_COOLDOWN } from '../src/core/hero'
import { awmAim } from '../src/rendering/hero-aim'

function duel(hpScale: number, length = 6000) {
  const game = new Battle({
    ...LEVELS[0],
    hpScale,
    paths: [0, 220].map((y) => [
      { x: 0, y },
      { x: length, y },
    ]),
    waves: [
      {
        title: '红弹追击',
        groups: [0, 1].map((path) => ({ kind: 'puff', count: 1, at: 0, gap: 1, path })),
      },
    ],
  })
  game.command({ op: 'launch' })
  game.step()
  const fire = { op: 'hero', hero: 'king' } as const
  expect(game.command(fire).ok).toBe(true)
  expect(awmAim(game)).toBeUndefined()
  for (let i = 0; i < HERO_COOLDOWN; i++) game.step()
  expect(game.command(fire).ok).toBe(true)
  return game
}

test('第二枪跟随原目标，击杀后保留落点，特效结束时释放', () => {
  const game = duel(1.5)
  const target = game.enemies[0]
  const start = target.x
  expect(awmAim(game)?.enemy).toBe(target)
  for (let i = 0; i < 12; i++) game.step()
  const at = target.x
  expect(at).toBeGreaterThan(start)
  expect(awmAim(game, target)?.follow).toBe(true)
  game.step()
  expect(game.enemies.map((e) => e.id)).toEqual([2])
  expect(awmAim(game, target)).toMatchObject({ enemy: { id: 1, hp: 0, x: at }, follow: true })
  expect(awmAim(game)).toBeUndefined()
  for (let i = 0; i < 14; i++) game.step()
  expect(awmAim(game, target)).toBeUndefined()
})

test('第一枪已拦下，不向旁边的小兽发出第二枪', () => {
  const game = duel(1)
  const target = game.enemies[0]
  game.step()
  expect(awmAim(game, target)).toMatchObject({ enemy: { hp: 0 }, follow: false })
  for (let i = 0; i < 11; i++) game.step()
  expect(game.enemies.map((e) => e.id)).toEqual([2])
  expect(awmAim(game, target)).toBeUndefined()
})

test('预定追击的同一步被灼伤先拦下，不把灼伤当作第二枪', () => {
  const game = duel(1.5)
  const target = game.enemies[0]
  target.burn = target.hp
  target.burnNext = game.tick + 13
  target.burnUntil = game.tick + 13
  for (let i = 0; i < 13; i++) game.step()
  expect(target.hp).toBe(0)
  expect(game.hero.last?.followed).toBeUndefined()
  expect(awmAim(game, target)).toBeUndefined()
  expect(game.enemies.map((e) => e.id)).toEqual([2])
})

test('越线的小兽没有击杀落点', () => {
  const game = duel(2, 3570)
  const target = game.enemies[0]
  for (let i = 0; i < 5; i++) game.step()
  expect(game.stats.leaks).toBe(2)
  expect(awmAim(game, target)).toBeUndefined()
})
