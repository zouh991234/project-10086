import { TOWERS } from '../core/content'
import { type Grade, HZ, type Point, type Shot, type TowerKind } from '../core/types'
import { frames, towerArt } from './atlas'
import type { Viewport } from './viewport'

type Port = readonly [number, number]
type Barrel = readonly [Port, ...Port[]]

// 每级从左上角量取裁片内的发射点，坐标以千分比表示。升级后的多管仍只为一发子弹选一个出口。
const ports: Record<Exclude<TowerKind, 'fan'>, [Barrel, Barrel, Barrel]> = {
  pod: [
    [[833, 399]],
    [
      [836, 532],
      [887, 383],
    ],
    [
      [749, 357],
      [812, 207],
      [914, 357],
    ],
  ],
  nut: [
    [[801, 418]],
    [[857, 406]],
    [
      [658, 261],
      [859, 284],
    ],
  ],
  bell: [
    [[662, 519]],
    [
      [499, 622],
      [774, 533],
    ],
    [
      [325, 628],
      [582, 542],
      [844, 509],
    ],
  ],
  quill: [
    [[906, 239]],
    [
      [881, 214],
      [921, 375],
    ],
    [
      [892, 189],
      [892, 314],
      [891, 426],
    ],
  ],
  volt: [[[570, 359]], [[530, 329]], [[474, 287]]],
  wax: [
    [[861, 216]],
    [[790, 171]],
    [
      [852, 150],
      [852, 373],
    ],
  ],
  prism: [[[684, 542]], [[509, 372]], [[464, 201]]],
}

export function towerPose(
  v: Viewport,
  at: Point,
  kind: TowerKind,
  grade: Grade,
  aim: Point | null,
  age: number,
  sway = 0,
) {
  const { x, y } = v.project(at)
  const u = v.scale
  const target = aim && v.project(aim)
  const flip = !!target && target.x < x
  const kick = Math.max(0, 1 - age / 5)
  const tall = kind === 'fan' || kind === 'prism' || kind === 'volt'
  const width = u * (tall ? 94 + grade * 10 : 121 + grade * 8)
  const tilt = target ? Math.max(-0.1, Math.min(0.12, (target.y - y) / (600 * u) + 0.045)) : sway
  return {
    x,
    y,
    px: x + (flip ? 1 : -1) * kick * 7 * u,
    py: y + (38 + kick * 4) * u,
    width,
    flip,
    angle: (flip ? -1 : 1) * (tilt - 0.08 * kick),
    anchor: 0.99,
    sprite: towerArt(kind, grade),
  }
}

// 顺序与 drawSprite 一致，先按塔身比例定位，再镜像、绕底座旋转。风车没有射击动作。
export function muzzle(pose: ReturnType<typeof towerPose>, kind: TowerKind, grade: Grade, tick: number) {
  if (kind === 'fan') return { x: pose.x, y: pose.y }
  const options = ports[kind][grade - 1]
  const period = TOWERS[kind].ranks[grade - 1].interval
  const [cx, cy] = options[Math.floor(tick / period) % options.length]
  const [, , , w, h] = frames[pose.sprite]
  const dx = (cx / 1000 - 0.5) * pose.width * (pose.flip ? -1 : 1)
  const dy = (cy / 1000 - pose.anchor) * pose.width * (h / w)
  const cos = Math.cos(pose.angle)
  const sin = Math.sin(pose.angle)
  return { x: pose.px + dx * cos - dy * sin, y: pose.py + dx * sin + dy * cos }
}

/** 射程和命中仍按模拟坐标判定。画面沿投影后的抛物线飞行，尾迹顺着当前位置的切线。 */
export function flight(
  shot: Shot,
  tick: number,
  fraction: number,
  target: Point,
  start: Point,
  end: Point,
  scale: number,
) {
  const speed = TOWERS[shot.kind].speed / HZ
  const elapsed = tick - shot.born
  // 模拟在发射步已经走过一小段，屏幕与小兽一样显示前一步和当前步之间的位置。
  const remaining = Math.hypot(shot.x - target.x, shot.y - target.y)
  const t = ((elapsed + fraction) * speed) / ((elapsed + 1) * speed + remaining)
  const dx = end.x - start.x
  const dy = end.y - start.y
  const arc = shot.kind === 'nut' ? 72 : shot.kind === 'wax' ? 30 : 0
  const height = arc && Math.min(arc * scale, Math.hypot(dx, dy) * 0.46)
  return {
    x: start.x + dx * t,
    y: start.y + dy * t - 4 * height * t * (1 - t),
    angle: Math.atan2(dy - 4 * height * (1 - 2 * t), dx),
  }
}
