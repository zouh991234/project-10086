import type { Enemy, Point } from '../core/types'
import { drawSprite, type Pictures } from './atlas'
import { oval, type Pen, star, TAU } from './paint'

/** 翼根藏在叶帽和药囊后。上翅是长水滴，下翅较短，折起时一起收回到背上。 */
function dewWing(c: Pen, side: number, beat: number) {
  c.save()
  c.scale(side, 1)
  c.translate(13, -4)
  c.rotate(beat * 0.29)
  c.scale(0.94 + 0.08 * beat, 1)
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(0, 6)
  c.quadraticCurveTo(11, -34, 50, -41)
  c.quadraticCurveTo(65, -43, 58, -25)
  c.quadraticCurveTo(54, -13, 39, -7)
  c.quadraticCurveTo(55, -10, 51, 0)
  c.quadraticCurveTo(44, 17, 0, 11)
  c.closePath()
  c.lineWidth = 6
  c.strokeStyle = '#164758'
  c.stroke()
  c.fillStyle = '#64dcd7'
  c.fill()
  c.lineWidth = 2.8
  c.strokeStyle = '#f0ffdc'
  c.stroke()
  c.beginPath()
  c.moveTo(6, 2)
  c.quadraticCurveTo(23, -37, 55, -37)
  c.quadraticCurveTo(55, -21, 24, -10)
  c.quadraticCurveTo(37, -19, 43, -29)
  c.quadraticCurveTo(18, -15, 6, 2)
  c.moveTo(17, 5)
  c.quadraticCurveTo(29, -4, 46, -3)
  c.quadraticCurveTo(40, 6, 17, 5)
  c.fillStyle = '#defffc'
  c.fill()
  c.restore()
}

/** 以命中重心为原点。露珠医展翅时伸腿，蛾王按原画的抬翅、平展、压翅和回收循环。 */
export function drawFlier(
  c: Pen,
  art: Pictures,
  enemy: Enemy,
  center: Point,
  width: number,
  flip: boolean,
  time: number,
  recoil: number,
) {
  const medic = enemy.kind === 'medic'
  const phase = time ? (time / (medic ? 415 : 640) + enemy.id * 0.37) % 1 : medic ? 0.5 : 0.25
  const beat = Math.cos(phase * TAU)
  const frame = Math.floor(phase * 4) as 0 | 1 | 2 | 3
  const sprite = art.wings ? (`${enemy.kind}${frame}` as const) : enemy.kind
  const unit = width / 100
  c.save()
  c.translate(center.x, center.y)
  c.scale(flip ? -unit : unit, unit)
  // 下方的两道气流在缺动作图或减少动态时仍标出飞行。光点留在身后，让开脸与血条。
  const wake = time ? beat * 2.5 : 0
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(-56, 18 + wake)
  c.quadraticCurveTo(-44, 35 + wake, -12, 43)
  c.quadraticCurveTo(-42, 42 + wake, -56, 18 + wake)
  c.moveTo(4, 46)
  c.quadraticCurveTo(22, 44, 33, 33 - wake)
  c.quadraticCurveTo(26, 47 - wake, 4, 46)
  c.strokeStyle = '#1e5475b0'
  c.lineWidth = 2.8
  c.stroke()
  c.fillStyle = '#acffef'
  c.fill()
  star(c, -48, 29 + wake, 6, '#ebffff')
  c.rotate(time ? beat * 0.045 - recoil * 0.11 : 0)
  if (medic) {
    dewWing(c, 1, beat)
    dewWing(c, -1, beat)
  }
  drawSprite(c, art, sprite, 0, 0, medic ? 84 : 100, 0.53)
  c.restore()
}

/** 影子落在路上，先于全队绘制，避免飞过地面小兽时把投影盖在同伴脸上。 */
export function flightShadow(c: Pen, p: Point, width: number, medic: boolean) {
  const x = p.x + width * 0.06
  const y = p.y + width * (medic ? 0.35 : 0.16)
  oval(c, x, y, width * 0.36, width * 0.086, '#16364641')
  oval(c, x, y, width * 0.25, width * 0.052, '#16254542')
}
