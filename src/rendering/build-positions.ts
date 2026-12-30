import type { Point } from '../core/types'
import type { Viewport } from './viewport'

type Rect = { left: number; top: number; width: number; height: number }

function distanceToBox(p: Point, box: Rect) {
  const x = Math.max(0, box.left - p.x, p.x - box.left - box.width)
  const y = Math.max(0, box.top - p.y, p.y - box.top - box.height)
  return Math.hypot(x, y)
}

/** 从木台向外展开。优先横向扇形，靠边时旋转或收窄。角上的塔位仍要留给手指。 */
export function pickerLayout(
  view: Viewport,
  points: readonly Point[],
  site: number,
  count: number,
  controls: readonly Rect[],
) {
  const p = points[site]
  const short = view.height < 154
  const regular = Math.round(Math.min(99, Math.max(short ? 44 : 58, 44 + view.scale * 55)))
  const edge = short ? 2 : 7
  const clearance = Math.max(22, view.scale * 55)
  const room = Math.max(18, Math.min(33, view.scale * 50))
  let best = Infinity
  let choice: Rect[] = []

  // 每个按钮单独判断遮挡，允许枝杈和道路透过中间的空隙。
  function scoreBox(box: Rect) {
    if (
      box.left < edge ||
      box.top < edge ||
      box.left + box.width > view.width - edge ||
      box.top + box.height > view.height - edge ||
      distanceToBox(p, box) < clearance
    )
      return Infinity
    let penalty = 0
    for (const obstacle of controls) {
      if (
        obstacle.left < box.left + box.width + 3 &&
        obstacle.left + obstacle.width + 3 > box.left &&
        obstacle.top < box.top + box.height + 3 &&
        obstacle.top + obstacle.height + 3 > box.top
      )
        penalty += 10000
    }
    for (const other of points) {
      if (p === other) continue
      const d = distanceToBox(other, box)
      if (d < 3) penalty += 2000
      if (d < room) penalty += (room - d) * 5
    }
    return penalty
  }

  const offsets = short ? [0, 20, 46, 72, 96, 120] : [0, 20, 34, 46, 72]
  // 先调扇面朝向和距离。窄到需要把价格与塔身挤在一起的布局，只在大卡会挡住操作时使用。
  for (const size of [regular, 54, 44]) {
    const height = size === 44 ? 44 : Math.round(1.1 * size)
    const gap = size >= 60 ? 8 : 4
    for (const vertical of [false, true]) {
      const step = (vertical ? height : size) + gap
      const span = count * step - gap
      const cross = vertical ? size : height
      const center = vertical ? p.y : p.x
      const extent = vertical ? view.height : view.width
      if (span > extent - edge * 2) continue
      for (const sign of [-1, 1]) {
        const axis = vertical ? p.x : p.y
        const above = !vertical && sign < 0
        const reach = above ? Math.max(clearance, view.scale * 88) : clearance
        for (const ratio of [0.5, 0.25, 0.75, 0.08, 0.92]) {
          const origin = Math.round(Math.max(edge, Math.min(extent - edge - span, center - span * ratio)))
          const shift = Math.abs(center - origin - span / 2)
          // 中间一枚抬高，侧两枚落在木台两旁。实在拥挤才改成靠边的一列。
          for (const rise of [0.68, 0.36, 0]) {
            for (const extra of offsets) {
              let score =
                (regular - size) * 4 +
                (size < 54 ? 360 : 0) +
                (vertical ? 32 : 0) +
                (above ? 0 : 9) +
                shift * 0.65 +
                (1 - rise) * 48 +
                extra
              if (score >= best) continue
              const slots: Rect[] = []
              for (let i = 0; i < count; i++) {
                const near = i === (count - 1) / 2 ? 0 : rise * size
                const across = origin + i * step
                const out = Math.round(axis + sign * (reach + cross / 2 + 9 + extra - near) - cross / 2)
                const box = {
                  left: vertical ? out : across,
                  top: vertical ? across : out,
                  width: size,
                  height,
                }
                score += scoreBox(box)
                if (score >= best) break
                slots.push(box)
              }
              if (score < best) {
                best = score
                choice = slots
              }
            }
          }
        }
      }
    }
  }
  // 小游戏扣掉系统菜单与操作条后可能不足三枚按钮高。将横排挪到台侧。
  if (best >= 1000 && view.height < 170) {
    const span = count * 48 - 4
    for (const shift of [-4, 4, -28, 28, -52, 52, -76, 76, -100, 100]) {
      const left = Math.round(p.x + shift + (shift < 0 ? -clearance - span : clearance))
      for (const y of [p.y - 22, edge, view.height - edge - 44]) {
        const slots = Array.from({ length: count }, (_, i) => ({
          left: left + i * 48,
          top: Math.round(y),
          width: 44,
          height: 44,
        }))
        const score = slots.reduce((sum, box) => sum + scoreBox(box), Math.abs(shift))
        if (score < best) {
          best = score
          choice = slots
        }
      }
    }
  }
  return choice
}
