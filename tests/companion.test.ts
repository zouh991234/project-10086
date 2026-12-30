import { expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HERO_IDS } from '../src/core/hero'
import { Path } from '../src/core/path'
import type { Phase } from '../src/core/types'
import { drawHero } from '../src/rendering/actors'
import { frames, type Pictures } from '../src/rendering/atlas'
import { companionPlace, drawCompanion } from '../src/rendering/companion'
import { guardMotion } from '../src/rendering/guard'
import type { Pen } from '../src/rendering/paint'
import { Viewport } from '../src/rendering/viewport'

const screens = [
  [320, 320],
  [320, 568],
  [390, 844],
  [550, 620],
  [568, 320],
  [640, 667],
  [768, 1024],
  [844, 390],
  [1024, 1024],
  [1366, 768],
  [1672, 941],
  [2560, 1080],
]

test.each(screens)('%i × %i 十关栗栗站位在地形内，让开相邻塔身、来路与灯火条', (width, height) => {
  const compact = width <= 550
  const v = new Viewport(width, height, {
    top: 64,
    bottom: compact ? 152 : 192,
    landscapeTop: compact ? 58 : 0,
    landscapeBottom: compact ? 118 : 0,
  })
  const u = v.scale
  for (const level of LEVELS) {
    const points = level.paths[0]
    const goal = v.project(points[points.length - 1])
    const p = companionPlace(v, goal, level.map === 'hive')
    const { x, y, width: w } = p
    expect(w).toBeGreaterThan(16)
    expect(x - 0.55 * w).toBeGreaterThan(v.offsetX)
    expect(x + 0.55 * w).toBeLessThan(v.offsetX + v.mapWidth)
    expect(y - 1.12 * w).toBeGreaterThan(v.offsetY)
    expect(y + 0.05 * w).toBeLessThan(v.offsetY + v.mapHeight)
    if (!v.vertical) expect(p.side).toBe(level.id === 'falls' ? -1 : 1)
    if (v.vertical && goal.y > height / 2) {
      expect(Math.abs(x - goal.x) - w / 2).toBeGreaterThan(62.22 * u)
    }
    for (const site of level.sites) {
      const tower = v.project(site)
      const apart =
        Math.abs(x - tower.x) > 59 * u + 0.45 * w || y - w > tower.y + 42 * u || y < tower.y - 103 * u
      expect(apart, level.name).toBe(true)
    }
    // 终点前的短直线让给英雄接敌，另检查弯道和回廊外圈。
    for (const nodes of level.paths) {
      const path = new Path(nodes)
      let minimum = Infinity
      for (let distance = 0; distance < path.length - 118; distance += 4) {
        const spot = v.project(path.at(distance))
        minimum = Math.min(minimum, Math.hypot(x - spot.x, y - w / 2 - spot.y))
      }
      expect(minimum, level.name).toBeGreaterThan(100 * u)
    }
  }
})

const image = { width: 1254 } as HTMLImageElement
const art: Pictures = {
  actors: image,
  ranks: image,
  'thumbs/guardians': image,
  'guardians-cast': image,
  'thumbs/king-awm': { width: 360, height: 240 } as HTMLImageElement,
}

function pen() {
  const drawImage = vi.fn()
  const rotate = vi.fn()
  const translate = vi.fn()
  const c = {
    drawImage,
    rotate,
    translate,
    save() {},
    restore() {},
    scale() {},
    clip() {},
    rect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {},
    closePath() {},
    lineTo() {},
    ellipse() {},
    fill() {},
  } as unknown as Pen
  return { c, drawImage, rotate, translate }
}

test('栗栗抱灯、受惊和举星的裁片各自独立，低动态停止抖动，缺升级图仍抱灯', () => {
  const place = { x: 125, y: 190, width: 46, side: 1 }
  const at = (phase: Phase, alarm: boolean, hurt: number, time: number, pictures = art) => {
    const frame = pen()
    drawCompanion(frame.c, pictures, place, phase, alarm, time, hurt)
    expect(frame.drawImage).toHaveBeenCalledOnce()
    return {
      sx: frame.drawImage.mock.calls[0][1],
      angle: frame.rotate.mock.calls[0][0],
      feet: frame.translate.mock.calls[0][1],
    }
  }
  expect(at('ready', false, 0, 0)).toEqual({ sx: frames.hero[1], angle: 0, feet: 190 })
  expect(at('active', true, 0, 217).sx).toBe(frames.worried[1])
  expect(at('lost', false, 1, 0)).toEqual({ sx: frames.worried[1], angle: 0, feet: 190 })
  expect(at('active', false, 1, 217).angle).not.toBe(0)
  expect(at('won', false, 0, 164).sx).toBe(frames.happy[1])
  expect(at('won', false, 0, 164).feet).toBeLessThan(place.y)
  expect(at('active', true, 0, 217, { actors: image }).sx).toBe(frames.hero[1])
})

test.each(HERO_IDS)('%s 横竖屏向两侧出手，栗栗不会改变英雄的发射点与朝向', (leader) => {
  for (const level of [LEVELS[0], LEVELS[3], LEVELS[4]]) {
    for (const v of [new Viewport(1366, 768), new Viewport(320, 568)]) {
      const path = level.paths[0]
      const goal = v.project(path[path.length - 1])
      for (const side of [-1, 1]) {
        const target = { id: 1, ...v.unproject({ x: goal.x + 133 * side * v.scale, y: goal.y }) }
        const origin = (affinities: boolean, scoped: boolean) => {
          const game = new Battle({ ...level, affinities }, 10086, 'current', leader)
          if (!game.hero.guard) throw new Error('缺少终点英雄')
          if (scoped) game.hero.last = { skill: 'awm', targets: [target], tick: game.tick }
          else game.hero.guard.last = { ...target, tick: game.tick, damage: 8 }
          const { c, drawImage } = pen()
          const at = drawHero(c, art, v, game, 124, 0, leader, false, guardMotion(game, 0.5))
          expect(drawImage).toHaveBeenCalledTimes(affinities ? 2 : 1)
          if (!at) throw new Error('英雄出手时缺少发射点')
          return at
        }
        expect(origin(true, false)).toEqual(origin(false, false))
        if (leader === 'king') {
          const muzzle = origin(true, true)
          expect(muzzle).toEqual(origin(false, true))
          const buddy = companionPlace(v, goal, level.id === 'hive')
          if (v.vertical && side === buddy.side) {
            // 即使朝同侧架枪，枪口仍须高于叶芽。
            expect(muzzle.y + 6 * v.scale).toBeLessThan(buddy.y - buddy.width)
          }
        }
      }
    }
  }
})
