import type { Point } from './types'

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** 道路折线与射程圆相交的长度，供策略模拟和玩家来路预览共用。 */
export function coverage(path: Point[], center: Point, range: number) {
  let length = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const dx = path[i].x - a.x
    const dy = path[i].y - a.y
    const segment = Math.hypot(dx, dy)
    const x = center.x - a.x
    const y = center.y - a.y
    const along = (x * dx + y * dy) / segment
    const across = (x * dy - y * dx) / segment
    if (Math.abs(across) >= range) continue
    const half = Math.sqrt(range ** 2 - across ** 2)
    length += Math.max(0, Math.min(segment, along + half) - Math.max(0, along - half))
  }
  return length
}

/** 先排除横向或纵向已超出半径的目标，圆周上的判定保持原来的精度。 */
export function within(a: Point, b: Point, radius: number): boolean {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.abs(dx) <= radius && Math.abs(dy) <= radius && Math.hypot(dx, dy) <= radius
}

/** 路程按折线的实际长度累计。每个入口独立计量，拐弯时保留走过拐点的余量。 */
export class Path {
  private readonly lengths = [0]
  readonly length: number

  constructor(private readonly points: Point[]) {
    let total = 0
    for (let i = 1; i < points.length; i++) {
      total += distance(points[i - 1], points[i])
      this.lengths.push(total)
    }
    this.length = total
  }

  at(travelled: number): Point {
    const point = { x: 0, y: 0 }
    this.place(point, travelled)
    return point
  }

  /** 移动时直接更新敌人坐标，避免每步为每名敌人另建临时点。 */
  place(point: Point, travelled: number) {
    if (travelled <= 0 || travelled >= this.length) {
      const { x, y } = this.points[travelled <= 0 ? 0 : this.points.length - 1]
      point.x = x
      point.y = y
      return
    }
    let start = 0
    let end = this.points.length - 1
    while (end - start > 1) {
      const mid = Math.floor((start + end) / 2)
      if (this.lengths[mid] < travelled) start = mid
      else end = mid
    }
    const a = this.points[start]
    const b = this.points[end]
    const t = (travelled - this.lengths[start]) / (this.lengths[end] - this.lengths[start])
    point.x = a.x + (b.x - a.x) * t
    point.y = a.y + (b.y - a.y) * t
  }
}
