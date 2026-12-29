import { describe, expect, it } from 'vitest'
import { distance, Path } from '../src/core/path'

describe('入口路线', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 3, y: 4 },
    { x: 3, y: 9 },
    { x: 1, y: 9 },
  ]
  const path = new Path(points)

  it('按斜边和直段累计路程，越过拐点后保留多走的距离', () => {
    expect(distance(points[0], points[1])).toBe(5)
    expect(path.length).toBe(12)
    expect(path.at(2.5)).toEqual({ x: 1.5, y: 2 })
    expect(path.at(5)).toEqual(points[1])
    expect(path.at(6)).toEqual({ x: 3, y: 5 })
    expect(path.at(11)).toEqual({ x: 2, y: 9 })
  })

  it('越界取入口与终点，返回坐标不改动关卡原始点位', () => {
    expect(path.at(-1)).toEqual(points[0])
    expect(path.at(13)).toEqual(points[3])
    const end = path.at(12)
    end.x = 99
    expect(path.at(12)).toEqual({ x: 1, y: 9 })
  })
})
