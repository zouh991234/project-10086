import type { Point } from './types'

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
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
    if (travelled <= 0 || travelled >= this.length) {
      const { x, y } = this.points[travelled <= 0 ? 0 : this.points.length - 1]
      return { x, y }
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
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  }
}
