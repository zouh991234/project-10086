import { towerProfile } from '../core/matchups'
import type { Enemy, EnemyKind, Point, TowerKind } from '../core/types'
import { oval, type Pen, star, TAU } from './paint'

// 发射、命中和减伤共用一套材质。铜盾有铆钉，晶盾有切面，缩小时仍能区分轮廓。
const bronze = { edge: '#662e18', body: '#c76422', light: '#ffb938', shine: '#fff6b6' }
const violet = { edge: '#402158', body: '#7651ca', light: '#b499ff', shine: '#dfffff' }

export function drawResistance(
  c: Pen,
  enemy: Enemy,
  p: Point,
  width: number,
  tick: number,
  quiet: boolean,
) {
  if (enemy.resistedAt !== enemy.hitAt || !enemy.resistedType) return
  const age = tick - enemy.resistedAt
  if (age < 0 || age >= 9) return
  const magic = enemy.resistedType === 'magic'
  const paint = magic ? violet : bronze
  const kick = quiet ? 0 : Math.max(0, 1 - age / 4)
  const r = Math.max(4.8, Math.min(13, width * 0.145)) * (1 + kick * 0.14)
  c.save()
  c.translate(p.x - width * 0.26, p.y + width * 0.21)
  c.scale(r, r)
  c.globalAlpha = Math.min(1, (9 - age) / 3)
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(0, -1)
  c.lineTo(0.94, -0.68)
  if (magic) {
    c.lineTo(0.78, 0.37)
    c.lineTo(0, 1.06)
    c.lineTo(-0.78, 0.37)
    c.lineTo(-0.94, -0.68)
  } else {
    c.quadraticCurveTo(1, 0.65, 0, 1.06)
    c.quadraticCurveTo(-1, 0.65, -0.94, -0.68)
  }
  c.closePath()
  c.strokeStyle = paint.edge
  c.lineWidth = 0.48
  c.stroke()
  c.fillStyle = paint.body
  c.fill()
  c.strokeStyle = paint.shine
  c.lineWidth = 0.16
  c.stroke()
  c.beginPath()
  c.moveTo(0, -0.86)
  c.lineTo(-0.8, -0.59)
  c.lineTo(-0.62, 0.26)
  c.lineTo(0, 0.87)
  c.fillStyle = paint.light
  c.fill()
  if (magic) star(c, 0, -0.09, 0.66, paint.shine)
  else {
    oval(c, 0, -0.06, 0.39, 0.39, paint.edge)
    oval(c, 0, -0.1, 0.26, 0.26, paint.shine)
  }
  if (kick) star(c, -0.78, -0.62, kick * 0.8, '#fff')
  c.restore()
}

export function sightRadius(kind: EnemyKind, width: number) {
  return Math.max(11, width * (kind === 'moth' ? 0.54 : 0.59))
}

/** 外圈露出四个缺口，准星落在胸口，受击时只收紧刻线。 */
export function drawSight(c: Pen, p: Point, r: number, time: number, recoil: number) {
  c.save()
  c.translate(p.x, p.y)
  c.rotate(time * 0.00063)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    c.rotate(TAU / 4)
    c.moveTo(Math.cos(0.48) * r, -Math.sin(0.48) * r)
    c.arc(0, 0, r, -0.48, 0.48)
  }
  c.lineWidth = Math.max(3.1, r * 0.135)
  c.strokeStyle = '#742125'
  c.stroke()
  c.lineWidth *= 0.69
  c.strokeStyle = '#ff4c35'
  c.stroke()
  c.lineWidth *= 0.39
  c.strokeStyle = '#fff1ac'
  c.stroke()
  const size = Math.max(2.3, Math.min(7, r * 0.115))
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    c.rotate(TAU / 4)
    c.moveTo(r - size * (time ? 1 + recoil * 0.8 : 1), 0)
    c.lineTo(r + size * 0.56, -size * 0.83)
    c.lineTo(r + size * 1.28, 0)
    c.lineTo(r + size * 0.56, size * 0.83)
    c.closePath()
  }
  c.lineWidth = size * 0.56
  c.strokeStyle = '#c2381c'
  c.stroke()
  c.fillStyle = '#fff5ba'
  c.fill()
  c.restore()
}

export function drawFlash(c: Pen, at: Point, aim: Point, radius: number, kind: TowerKind) {
  const magic = towerProfile(kind).damage === 'magic'
  const paint = magic ? violet : bronze
  c.save()
  c.translate(at.x, at.y)
  c.rotate(Math.atan2(aim.y - at.y, aim.x - at.x))
  c.scale(radius, radius)
  if (magic) {
    star(c, 0.21, 0, 1.35, paint.body)
    star(c, 0.21, 0, 1.02, '#a8faff')
    star(c, 1.67, 0, 0.42, '#f9efff')
  } else {
    c.beginPath()
    c.moveTo(-0.26, 0)
    c.lineTo(0.28, -0.93)
    c.lineTo(0.5, -0.42)
    c.lineTo(2.02, -0.08)
    c.lineTo(0.54, 0.41)
    c.lineTo(0.3, 0.91)
    c.closePath()
    c.fillStyle = '#ff8526'
    c.fill()
    c.lineWidth = 0.13
    c.strokeStyle = paint.body
    c.stroke()
  }
  star(c, 0.32, 0, 0.83, paint.shine)
  oval(c, 0.21, 0, 0.42, 0.31, '#fff')
  c.restore()
}

export function drawStrike(c: Pen, p: Point, kind: TowerKind, u: number, progress: number, quiet: boolean) {
  if (progress >= 0.8) return
  const magic = towerProfile(kind).damage === 'magic'
  const paint = magic ? violet : bronze
  const t = quiet ? 0.23 : progress / 0.8
  const length = Math.max(5.8, 21 * u)
  c.save()
  c.translate(p.x, p.y)
  c.scale(length, length)
  c.rotate(magic ? 0 : -0.45)
  const core = Math.max(0, 1 - t * 1.9)
  if (core) {
    star(c, 0, 0, core * 1.29, paint.body, magic ? 4 : 6)
    star(c, 0, 0, core, paint.shine, magic ? 4 : 6)
  }
  if (!quiet) {
    const outer = 0.6 + 1.64 * t * (2 - t)
    c.beginPath()
    for (let i = 0; i < 4; i++) {
      c.rotate(TAU / 4)
      c.moveTo(outer - 0.2, 0)
      c.lineTo(outer + 0.23, -0.17 * (1 - t))
      c.lineTo(outer + (i % 2 ? 0.8 : 0.58) * (1 - t), 0)
      c.lineTo(outer + 0.23, 0.17 * (1 - t))
      c.closePath()
    }
    c.lineWidth = 0.14 * (1 - t)
    c.lineJoin = 'round'
    c.strokeStyle = paint.body
    c.stroke()
    c.fillStyle = paint.shine
    c.fill()
  }
  c.restore()
}
