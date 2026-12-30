import { ENEMIES } from '../core/content'
import type { HeroSkill } from '../core/hero'
import { type Combat, type Enemy, HZ, type Point } from '../core/types'
import { enemyAnchor } from './actors'
import type { GuardMotion } from './guard'
import { type AwmAim, awmAim, CHASE_TICKS, SIGHT_TICKS, SNIPE_TICKS } from './hero-aim'
import { oval, type Pen, star, TAU } from './paint'
import type { Viewport } from './viewport'

type Actor = { enemy: Enemy; pos: Point }
type Shot = Exclude<HeroSkill, 'fish'>
const redTravel = 4.5
const fan = [-0.58, 0.58, -0.2, 0.2]

function ink(c: Pen, edge: string, width: number, color: string) {
  c.strokeStyle = edge
  c.lineWidth = width
  c.stroke()
  c.fillStyle = color
  c.fill()
}

// 在弹道切向绘制。金蛋有圆腹和收尖的壳，红弹为带尾箍的长弹头。
function token(c: Pen, shot: Shot) {
  if (shot === 'chalk') {
    c.beginPath()
    c.roundRect(-17, -6, 34, 12, 4)
    ink(c, '#474579', 6, '#ffc4cb')
    c.fillStyle = '#fffcf3'
    c.fillRect(-13, -5, 25, 5)
    oval(c, 13, 0, 4, 6, '#fff7e8')
  } else if (shot === 'awm') {
    c.beginPath()
    c.moveTo(-13, -9)
    c.bezierCurveTo(4, -10, 13, -9, 23, 0)
    c.bezierCurveTo(13, 9, 4, 10, -13, 9)
    c.closePath()
    ink(c, '#78143d', 6, '#fa2543')
    c.fillStyle = '#ac1036'
    c.fillRect(-12, -9, 5, 18)
    c.fillStyle = '#ff8d99'
    c.fillRect(-6, -9, 3, 18)
    oval(c, 5, -4, 7, 2.6, '#fff4ed')
  } else {
    c.beginPath()
    c.moveTo(19, 0)
    c.bezierCurveTo(19, -11, -14, -24, -17, -3)
    c.bezierCurveTo(-21, 19, 15, 17, 19, 0)
    c.closePath()
    ink(c, '#874115', 6, '#ef8c12')
    oval(c, -1, -2, 15, 10.5, '#ffcf29')
    oval(c, -5, -7, 7, 3.5, '#fff8ae')
    star(c, 10, -5, 6, '#fffee1')
  }
}

function flight(c: Pen, from: Point, x: number, y: number, u: number, age: number, shot: Shot, i: number) {
  const red = shot === 'awm'
  const chalk = shot === 'chalk'
  const group = shot === 'm14'
  const travel = red ? redTravel : group ? 5 : 6
  const elapsed = age - (group ? i * 0.45 : 0)
  const impact = elapsed - travel
  if (elapsed < 0 || impact >= 0) return impact
  const t = elapsed / travel
  const dx = x - from.x
  const dy = y - from.y
  const length = Math.hypot(dx, dy)
  const bend = group ? fan[i] * Math.min(0.5, (180 * u) / Math.max(1, length)) : 0
  const ax = -dy * bend
  const ay = dx * bend - (red ? 0 : Math.min(105 * u, length * 0.19))
  const p = 4 * t * (1 - t)
  c.save()
  c.translate(from.x + dx * t + ax * p, from.y + dy * t + ay * p)
  c.rotate(Math.atan2(dy + 4 * ay * (1 - 2 * t), dx + 4 * ax * (1 - 2 * t)))
  const size = u * (group ? 0.86 : 1.12)
  c.scale(size, size)
  const tail = Math.min(red ? 172 : 107, (length * t) / size)
  c.beginPath()
  c.moveTo(0, -11)
  c.quadraticCurveTo(-tail * 0.48, -5, -tail, 0)
  c.quadraticCurveTo(-tail * 0.48, 5, 0, 11)
  c.fillStyle = red ? '#ff164da8' : chalk ? '#ffcfdac9' : '#ffb514bc'
  c.fill()
  c.beginPath()
  c.moveTo(-tail * 0.84, 0)
  c.lineTo(0, 0)
  c.lineWidth = 5
  c.strokeStyle = red ? '#ffd5db' : '#fffad7'
  c.stroke()
  token(c, shot)
  c.restore()
  return impact
}

function burst(c: Pen, x: number, y: number, u: number, age: number, red: boolean) {
  const t = age / 10
  if (t < 0 || t >= 1) return
  c.save()
  c.translate(x, y)
  c.scale(u, u)
  c.globalAlpha *= 1 - t * t
  const r = 31 + 31 * t * (2 - t)
  c.beginPath()
  c.arc(0, 0, r * 0.8, 0, TAU)
  c.strokeStyle = red ? '#ff9ab5' : '#fff791'
  c.lineWidth = 5 * (1 - t)
  c.stroke()
  for (let n = 0; n < 7; n++) {
    c.rotate(TAU / 7)
    const at = r + (n % 2) * 12
    c.beginPath()
    c.moveTo(at - 7, 0)
    c.lineTo(at, -3.7)
    c.lineTo(at + 18 * (1 - t), 0)
    c.lineTo(at, 3.7)
    c.closePath()
    ink(c, red ? '#d91f48' : '#e88813', 4, red ? '#ffecf3' : '#fff8ad')
  }
  star(c, -r * 0.7, -r * 0.57, 13 * (1 - t), '#ffffee')
  c.restore()
}

// 单发狙击同时点亮两侧宝石，旧局才按两次落点依次点亮。
function rubySight(
  c: Pen,
  x: number,
  y: number,
  aim: AwmAim,
  u: number,
  age: number,
  reduced: boolean,
  single: boolean,
) {
  const end = aim.enemy.hp ? (single ? SNIPE_TICKS : SIGHT_TICKS) : (aim.follow ? CHASE_TICKS : 0) + 10
  if (age >= end) return
  const first = age - (reduced ? 1 : redTravel)
  const second = single ? first : first - CHASE_TICKS
  const tighten = reduced ? 0 : Math.max(0, -first / redTravel) * 15
  const r = Math.max(45, ENEMIES[aim.enemy.kind].size * 0.54) + tighten
  c.save()
  c.translate(x, y)
  c.scale(u, u)
  if (!reduced) c.globalAlpha *= Math.min(1, (end - age) / 6)
  for (const hit of [first, second]) {
    // 单发狙击在红弹到达前收紧准星，落点没有活敌时随即撤掉锁定弧。
    if (aim.enemy.hp || (single && first < 0)) {
      c.beginPath()
      c.arc(0, 0, r, -0.83, 0.83)
      c.strokeStyle = '#751538'
      c.lineWidth = 11
      c.stroke()
      c.strokeStyle = '#ff3556'
      c.lineWidth = 7
      c.stroke()
      c.strokeStyle = '#ffe5c5'
      c.lineWidth = 2.5
      c.stroke()
    }
    c.beginPath()
    c.moveTo(r - 12, 0)
    c.lineTo(r + 3, -14)
    c.lineTo(r + 15, 0)
    c.lineTo(r + 3, 14)
    c.closePath()
    ink(c, '#751538', 6, hit >= 0 ? '#ff3150' : '#9a2547')
    if (hit >= 0) {
      const flash = reduced ? 0 : Math.max(0, 1 - hit / 6)
      star(c, r + 2, 0, 11 + flash * 14, '#fff6c8')
    }
    c.scale(-1, 1)
  }
  c.restore()
}

function knockback(c: Pen, x: number, y: number, pos: Point, u: number, age: number) {
  const dx = pos.x - x
  const dy = pos.y - 24 * u - y
  const distance = Math.hypot(dx, dy)
  if (distance < 68 * u || age > 7) return
  c.save()
  c.translate(x, y)
  c.rotate(Math.atan2(dy, dx))
  c.globalAlpha *= 1 - age / 7
  c.beginPath()
  for (let i = 0; i < 2; i++) {
    const at = (distance - 58 * u) * (0.3 + age / 10) + i * 17 * u
    c.moveTo(at, -12 * u)
    c.lineTo(at + 10 * u, 0)
    c.lineTo(at, 12 * u)
  }
  c.strokeStyle = '#b45f19'
  c.lineWidth = 10 * u
  c.stroke()
  c.strokeStyle = '#fff7a1'
  c.lineWidth = 5 * u
  c.stroke()
  c.restore()
}

// 粉笔在小兽脚下画双线，记号靠侧边，给头顶血条和点名准星留出位置。
function chalkMark(c: Pen, r: number, age: number, reduced: boolean) {
  const progress = reduced ? 1 : Math.min(1, age / 6)
  c.beginPath()
  c.ellipse(0, -3, r, r * 0.27, -0.08, -0.2, progress * TAU - 0.2)
  c.moveTo(-r * 0.7, 13)
  c.quadraticCurveTo(-r * 0.2, 9, r * 0.65, 9)
  c.moveTo(r * 0.71, -r * 0.64)
  c.lineTo(r * 0.87, -r * 0.45)
  c.lineTo(r * 1.24, -r * 0.92)
  c.strokeStyle = '#47437e'
  c.lineWidth = 8
  c.stroke()
  c.strokeStyle = '#fffbe5'
  c.lineWidth = 4
  c.stroke()
  star(c, -r, -r * 0.42, 9, '#ffbad4')
  if (!reduced && age < 13) {
    c.globalAlpha *= 1 - age / 13
    for (let j = 0; j < 5; j++) {
      const a = j * 1.5 + 0.3
      oval(c, (r + age * 2) * Math.cos(a), Math.sin(a) * 14 - age, 3, 3, '#fffcf2')
    }
  }
}

function fish(c: Pen, r: number, age: number, i: number, reduced: boolean) {
  for (let k = 0; k < 2; k++) {
    const phase = reduced ? k * 0.5 : (age / 23 + k * 0.5 + i * 0.13) % 1
    const radius = r * (0.62 + 0.64 * phase)
    c.save()
    c.globalAlpha *= (1 - phase) * (i ? 0.6 : 0.9)
    c.beginPath()
    c.ellipse(0, -1, radius, radius * 0.26, 0, 0, TAU)
    c.strokeStyle = '#0966a5'
    c.lineWidth = 8
    c.stroke()
    c.strokeStyle = '#72fbff'
    c.lineWidth = 4.5
    c.stroke()
    c.restore()
  }
  // 只让主目标旁的小鱼跃起，密集处仍能数清减速的小兽。
  if (i) return
  const t = reduced ? 1 : Math.min(1, age / 19)
  const height = 4 * t * (1 - t)
  const x = (0.85 + height * 0.53) * r
  if (t < 1) {
    oval(c, x - 19, -6 - height * 39, 4, 5, '#95faff')
    oval(c, x - 25, -9 - height * 20, 3, 3, '#efffff')
  }
  c.translate(x, -10 - height * 46)
  c.rotate((2 * t - 1) * height * 2.1)
  const size = 0.91 + height * 0.34
  c.scale(size, size)
  fishToken(c)
}

function fishToken(c: Pen) {
  c.beginPath()
  c.moveTo(-7, 0)
  c.lineTo(-24, -10)
  c.lineTo(-21, 0)
  c.lineTo(-24, 10)
  c.closePath()
  ink(c, '#075484', 5, '#ff9850')
  c.beginPath()
  c.ellipse(2, 0, 15, 10.5, 0, 0, TAU)
  ink(c, '#075484', 5, '#ffbd42')
  oval(c, 3, 5, 10, 4, '#fff5bf')
  oval(c, -3, -3, 3, 6, '#ff7043')
  oval(c, 9, -2, 3, 3.8, '#173754')
  oval(c, 10, -3, 1.2, 1.2, '#ffffff')
}

/** 普攻已经在发射步扣血，短尾迹最多四步。贴身和低动态直接显示命中光。 */
export function drawGuardEffects(
  c: Pen,
  motion: GuardMotion,
  from: Point,
  hit: Point,
  scale: number,
  reduced: boolean,
) {
  const { leader, move, age } = motion
  const u = Math.max(0.32, scale)
  const dx = hit.x - from.x
  const dy = hit.y - from.y
  const length = Math.hypot(dx, dy)
  const rifle = leader === 'king'
  c.save()
  if (reduced || motion.close || age >= move.travel || length < 32 * u) {
    const fade = reduced ? 1 : Math.min(1, (move.travel + 4 - age) / 4)
    const r = (reduced ? 15 : 13 + 11 * fade) * u
    c.globalAlpha *= fade
    star(c, hit.x, hit.y, r, move.color)
    star(c, hit.x, hit.y, r * 0.65, '#fffbe0')
  } else {
    const t = age / move.travel
    const bend = Math.min(move.arc * u, length * 0.27)
    const x = from.x + dx * t
    const y = from.y + dy * t - 4 * bend * t * (1 - t)
    const angle = Math.atan2(dy - 4 * bend * (1 - 2 * t), dx)
    if (rifle && age < 1.4) {
      const r = (1 - age / 1.4) * 25 * u
      star(c, from.x, from.y, r, move.color)
      star(c, from.x, from.y, r * 0.58, '#fff699')
    }
    c.translate(x, y)
    c.rotate(angle)
    c.scale(u, u)
    const tail = Math.min(rifle ? 62 : 39, (length * t) / u)
    c.beginPath()
    c.moveTo(-tail, 0)
    c.lineTo(0, 0)
    c.lineCap = 'round'
    c.lineWidth = rifle ? 11 : 8
    c.strokeStyle = move.color
    c.stroke()
    c.lineWidth = 4
    c.strokeStyle = '#fffce5'
    c.stroke()
    if (rifle) oval(c, 0, 0, 10, 4.5, '#fff69f')
    else {
      c.scale(0.65, 0.65)
      if (leader === 'wei') fishToken(c)
      else token(c, leader === 'guo' ? 'egg' : 'chalk')
    }
  }
  c.restore()
}

/** 使用本局步号和目标编号。from 和演员位置已经投影，只有施放快照需要重新投影。 */
export function drawHeroEffects(
  ctx: CanvasRenderingContext2D,
  game: Combat,
  v: Viewport,
  from: Point,
  fraction: number,
  reduced: boolean,
  actors?: readonly Actor[],
  aim: (AwmAim & { impact?: Point }) | undefined = awmAim(game),
): void {
  const last = game.hero?.last
  if (!last) return
  const { skill, targets } = last
  const ticks = game.tick - last.tick
  const lifetime =
    skill === 'chalk' ? 4 * HZ : skill === 'fish' ? 2 * HZ : skill === 'awm' ? SIGHT_TICKS : 16
  if (ticks < 0 || ticks > lifetime) return
  const age = ticks + (reduced ? 0 : fraction)
  const u = Math.max(0.34, v.scale)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]
    const actor = actors?.find((a) => a.enemy.id === target.id)
    const enemy = aim?.enemy ?? (actors ? actor?.enemy : game.enemies.find((e) => e.id === target.id))
    const pos = actor?.pos ?? aim?.impact ?? v.project(enemy ?? target)
    const size = enemy ? ENEMIES[enemy.kind].size : 82
    const r = Math.min(72, size * 0.54)
    if (skill === 'fish' || skill === 'chalk') {
      if (skill === 'chalk' && !reduced) flight(ctx, from, pos.x, pos.y, u, age, skill, i)
      if (!enemy || enemy.hp <= 0 || ticks < 1) continue
      ctx.save()
      ctx.translate(pos.x, pos.y + 6 * v.scale)
      ctx.scale(u, u)
      if (skill === 'fish' && enemy.slowUntil > game.tick) {
        if (pos.x + (1.4 * r + 25) * u > v.width) ctx.scale(-1, 1)
        fish(ctx, r, age - 1, i, reduced)
      }
      if (skill === 'chalk' && game.hero?.bonusLeft) chalkMark(ctx, r, age, reduced)
      ctx.restore()
      continue
    }

    // 弹退后原地保留金蛋落点。追击只认原来的小兽，消失后不改射别的目标。
    const red = skill === 'awm'
    if (red && !aim) continue
    if (reduced && !red) {
      if (ticks > 12) continue
      ctx.save()
      const scale = skill === 'm14' ? 0.7 * u : u
      const side = pos.x + (r + 20) * u > v.width ? -1 : 1
      ctx.translate(pos.x + side * r * 0.8 * u, pos.y - 3 * u)
      ctx.scale(scale, scale)
      token(ctx, skill)
      ctx.restore()
      continue
    }
    const hit = skill === 'egg' && enemy ? v.project(target) : pos
    const x = hit.x
    const y =
      skill === 'egg' || !enemy
        ? hit.y - 24 * v.scale
        : enemyAnchor(enemy, enemy.hp ? game.tick : enemy.hitAt, pos, v.scale).y
    const scale = skill === 'm14' ? u * 0.75 : u
    if (!reduced) {
      const impact = flight(ctx, from, x, y, u, age, skill, i)
      burst(ctx, x, y, scale, impact, red)
      if (skill === 'egg' && enemy && ticks > 0) knockback(ctx, x, y, pos, u, age)
      if (red && aim?.follow) {
        const follow = flight(ctx, from, x, y, u, age - CHASE_TICKS, skill, i)
        burst(ctx, x, y, u * 1.15, follow, true)
      }
    }
    if (red && aim) rubySight(ctx, x, y, aim, u, age, reduced, !!game.hero?.guard)
  }
  ctx.restore()
}
