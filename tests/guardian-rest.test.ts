import { expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HERO_IDS } from '../src/core/hero'
import { battleLayers } from '../src/platform/images'
import { drawHero } from '../src/rendering/actors'
import { frames, type Pictures, type SpriteId } from '../src/rendering/atlas'
import type { Pen } from '../src/rendering/paint'
import { Viewport } from '../src/rendering/viewport'

const view = new Viewport(320, 568)
const opening: Pictures = Object.fromEntries(
  battleLayers(LEVELS[0]).opening.map((key) => [
    key,
    { width: key === 'thumbs/guardians' ? 384 : 960 } as HTMLImageElement,
  ]),
)

function checkPose(game: Battle, pose: SpriteId | SpriteId[], art = opening, hurt = 0) {
  const drawImage = vi.fn()
  const roundRect = vi.fn()
  const pen = {
    drawImage,
    roundRect,
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {},
    closePath() {},
    lineTo() {},
    ellipse() {},
    fill() {},
  } as unknown as Pen
  const origin = drawHero(pen, art, view, game, 0, hurt, game.hero.guard?.leader ?? 'guo')
  const poses = Array.isArray(pose) ? pose : [pose]
  expect(drawImage).toHaveBeenCalledTimes(poses.length)
  for (const [index, name] of poses.entries()) {
    const [sheet, sx, sy] = frames[name]
    const image = art[sheet] ?? art[`thumbs/${sheet}`]
    expect(drawImage.mock.calls[index][0]).toBe(image)
    expect(drawImage.mock.calls[index][1]).toBeCloseTo((sx * image.width) / 1254)
    expect(drawImage.mock.calls[index][2]).toBeCloseTo((sy * image.width) / 1254)
  }
  return { origin, barY: roundRect.mock.calls[0]?.[1] }
}

test.each(HERO_IDS)('%s 追踪炫彩时栗栗抱灯，解除后原英雄回到终点', (leader) => {
  const game = new Battle(LEVELS[0], 10086, 'current', leader)
  const { origin } = checkPose(game, ['hero', leader])
  expect(origin).toBeDefined()
  expect(game.command({ op: 'guard', resting: true }).ok).toBe(true)
  expect(checkPose(game, 'hero').origin).toBeUndefined()
  expect(game.command({ op: 'guard', resting: false }).ok).toBe(true)
  expect(checkPose(game, ['hero', leader]).origin).toEqual(origin)
  expect(checkPose(new Battle(LEVELS[0], 10086, 'classic', leader), leader).origin).toEqual(origin)
})

test('升级图迟到时栗栗仍然可见，图到后受惊和欢呼，竖屏灯火条留在脚下', () => {
  const game = new Battle(LEVELS[0], 10086, 'current', 'king')
  game.command({ op: 'guard', resting: true })
  const art = { ...opening }
  const path = game.level.paths[0]
  const goal = view.project(path[path.length - 1])
  const { barY } = checkPose(game, 'hero', art, 1)
  expect(barY).toBeGreaterThan(goal.y)
  art.ranks = { width: 960 } as HTMLImageElement
  expect(checkPose(game, 'worried', art, 1).barY).toBe(barY)
  game.phase = 'won'
  checkPose(game, 'happy', art)
})

test('无守灯机制的旧局仍显示带队英雄', () => {
  expect(checkPose(new Battle(LEVELS[0]), 'guo').origin).toBeDefined()
})
