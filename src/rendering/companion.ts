import type { Phase, Point } from '../core/types'
import { drawSprite, type Pictures } from './atlas'
import { oval, type Pen, shadow, star } from './paint'
import type { Viewport } from './viewport'

// 横屏留在终点外侧的前景，竖屏移到道路旁。蜂蜜回廊两侧都有路，内圈只留了半个木台的空隙。
export function companionPlace(v: Viewport, goal: Point, hive: boolean) {
  const u = v.scale
  const left = goal.x - v.offsetX
  const side = left < v.mapWidth / 3 || (hive && v.vertical) ? -1 : 1
  if (v.vertical) {
    // 瀑布的终点在上方，下一座木台紧靠右下角。栗栗与英雄并排，避开这座塔的炮口。
    const falls = goal.y < v.offsetY + v.mapHeight / 3
    return {
      x: goal.x + side * (hive ? 110 : falls ? 168 : 125) * u,
      y: goal.y + (hive ? 69 : 74) * u,
      width: (hive ? 84 : 88) * u,
      side,
    }
  }
  const space = side < 0 ? left : v.mapWidth - left
  const width = Math.min((hive ? 96 : 110) * u, space * 0.87)
  return {
    x: goal.x + side * Math.min(78 * u, space - width * 0.62),
    y: goal.y + (hive ? 86 * u : width + 10 * u),
    width,
    side,
  }
}

/** 以栗栗脚底为支点，星灯和双手一起翻转。升级图未到时用首屏已有的抱灯姿态。 */
export function drawCompanion(
  c: Pen,
  art: Pictures,
  place: ReturnType<typeof companionPlace>,
  phase: Phase,
  alarm: boolean,
  time: number,
  hurt: number,
) {
  const { x, y, width: w, side } = place
  const won = phase === 'won'
  const danger = alarm || hurt > 0 || phase === 'lost'
  const pose = art.ranks && won ? 'happy' : art.ranks && danger ? 'worried' : 'hero'
  const pulse = Math.sin(time / (won ? 117 : danger ? 158 : 396))
  const lift = won ? Math.max(0, pulse) * 0.12 : pulse * (danger ? 0.03 : 0.018)
  const flinch = time ? Math.sin(time / 31) * hurt : 0
  shadow(c, x, y - 0.018 * w, w * (0.93 - lift))
  c.save()
  c.translate(x + side * flinch * 0.03 * w, y - lift * w)
  c.scale(side, 1)
  c.rotate(pulse * (danger ? 0.048 : 0.027) + flinch * 0.1)
  drawSprite(c, art, pose, 0, 0, w, 0.97)
  // 三张裁片中星灯相对脚底的位置各不相同。欢呼时把星举到脸旁。
  const sx = w * (pose === 'happy' ? -0.35 : pose === 'worried' ? -0.31 : -0.28)
  const sy = w * (pose === 'happy' ? -0.61 : pose === 'worried' ? -0.3 : -0.27)
  oval(c, sx, sy, w * 0.18, w * 0.18, '#fff98338')
  star(c, sx - w * 0.045, sy - w * 0.055, w * (0.072 + pulse * 0.028), '#fffed7')
  c.restore()
}
