import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS, TOWERS } from '../src/core/content'
import { type Command, HZ, type Point, type Shot, TOWER_IDS } from '../src/core/types'
import { drawShots } from '../src/rendering/effects'
import { flight, muzzle, towerPose } from '../src/rendering/tower-pose'
import { Viewport } from '../src/rendering/viewport'

const desktop = new Viewport(1366, 768)
const portrait = new Viewport(390, 844)
const site = { x: 636, y: 521 }

describe('炮口与弹道', () => {
  it.each([desktop, portrait])('七种攻击塔共 32 个出口，横向反射后仍落在对应的同一塔身位置', (v) => {
    const { x, y } = v.project(site)
    let quantity = 0
    for (const kind of TOWER_IDS) {
      if (kind === 'fan') continue
      for (const grade of [1, 2, 3] as const) {
        const frame = (dx: number) =>
          towerPose(v, site, kind, grade, v.unproject({ x: x + dx, y: y - 20 }), 0)
        const a = frame(94),
          b = frame(-94)
        expect(a.flip).toBe(false)
        expect(b.flip).toBe(true)
        const outlets = new Set<string>()
        const period = TOWERS[kind].ranks[grade - 1].interval
        for (let i = 0; i < 3; i++) {
          const p = muzzle(a, kind, grade, period * i)
          const q = muzzle(b, kind, grade, period * i)
          expect(p.x + q.x).toBeCloseTo(2 * x, 8)
          expect(p.y).toBeCloseTo(q.y, 8)
          expect(p.y).toBeLessThan(y)
          expect(Math.abs(p.x - x)).toBeLessThan(a.width * 0.57)
          outlets.add(JSON.stringify(p))
        }
        quantity += outlets.size
      }
    }
    expect(quantity).toBe(32)
  })

  it('爆栗炮弧顶在两端之上，前后半段切线相反，显示帧可落在两步之间', () => {
    const start = { x: 100, y: 200 },
      end = { x: 300, y: 200 }
    const travel = TOWERS.nut.speed / HZ
    const shot: Shot = {
      x: travel,
      y: 0,
      kind: 'nut',
      site: 1,
      grade: 2,
      from: { x: 0, y: 0 },
      target: { type: 'enemy', id: 1 },
      born: 100,
    }
    const sample = (fraction: number) => flight(shot, 100, fraction, shot, start, end, 1)
    expect(sample(0)).toMatchObject(start)
    expect(sample(0).angle).toBeLessThan(0)
    expect(sample(0.5)).toEqual({ x: 200, y: 128, angle: 0 })
    expect(sample(1)).toMatchObject(end)
    expect(sample(1).angle).toBeGreaterThan(0)
  })

  it('出膛后立即升级、售塔和转屏，余弹的发射点和实际伤害仍取原塔', () => {
    const game = new Battle(LEVELS[0])
    const issue = (command: Command) => expect(game.command(command).ok).toBe(true)
    issue({ op: 'build', kind: 'pod', site: 2 })
    issue({ op: 'focus', target: { type: 'crystal', site: 8 } })
    issue({ op: 'launch' })
    game.step()
    expect(game.shots).toHaveLength(1)
    const axes = new WeakMap<Shot, Point>()
    const shot = structuredClone(game.shots[0])
    const target = game.crystals.find((c) => c.site === 8)
    if (!target) throw new Error('草甸第九个塔位缺少蜜晶')
    const drawn = (v: Viewport) => {
      const positions: Point[] = []
      const c = {
        translate(x: number, y: number) {
          positions.push({ x, y })
        },
        save() {},
        restore() {},
        rotate() {},
        beginPath() {},
        moveTo() {},
        quadraticCurveTo() {},
        fill() {},
        ellipse() {},
      } as unknown as CanvasRenderingContext2D
      drawShots(c, game, v, [], axes, 0)
      return positions
    }
    const port = (v: Viewport) => muzzle(towerPose(v, site, 'pod', 1, target, 0), 'pod', 1, shot.born)
    expect(drawn(desktop)).toEqual([port(desktop)])
    issue({ op: 'upgrade', site: 2 })
    expect(drawn(desktop)).toEqual([port(desktop)])
    issue({ op: 'sell', site: 2 })
    expect(drawn(portrait)).toEqual([port(portrait)])
    expect(game.shots).toEqual([shot])
    for (let i = 0; i < 12; i++) game.step()
    expect(drawn(portrait)).toEqual([])
    expect(target.maxHp - target.hp).toBe(TOWERS.pod.ranks[0].damage)
  })
})
