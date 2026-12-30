import type { Guard, HeroId } from '../core/hero'
import { within } from '../core/path'
import type { Combat, Point } from '../core/types'
import { drawSprite, frames, type Pictures, type SpriteId } from './atlas'
import type { Pen } from './paint'
import type { Viewport } from './viewport'

// 出手位置按各自图块的宽高取比例。步枪平射，蛋壳和咸鱼走短弧线。
const moves = {
  guo: { x: 0.15, y: 0.47, lift: 9, lean: -0.075, travel: 3.6, arc: 23, color: '#ffb91d' },
  xu: { x: 0.07, y: 0.44, lift: 2, lean: -0.12, travel: 2.9, arc: 5, color: '#ff98bf' },
  wei: { x: 0.16, y: 0.45, lift: 13, lean: -0.14, travel: 4, arc: 32, color: '#53eeff' },
  king: { x: 0.08, y: 0.49, lift: 0, lean: 0.075, travel: 2, arc: 0, color: '#ff932e' },
}

export type GuardMotion = {
  leader: HeroId
  target: NonNullable<Guard['last']>
  age: number
  close: boolean
  move: (typeof moves)[HeroId]
}

export function guardMotion(game: Combat, fraction: number): GuardMotion | undefined {
  const guard = game.hero?.guard
  if (!guard?.last || guard.resting) return
  const move = moves[guard.leader]
  const age = game.tick - guard.last.tick + fraction
  if (age < 0 || age >= move.travel + 4) return
  const path = game.level.paths[0]
  const close = within(path[path.length - 1], guard.last, 85)
  return { leader: guard.leader, target: guard.last, age, move, close }
}

/** 以脚下为支点。枪口、粉笔和抛出的道具与人物使用相同的镜像、倾角和位移。 */
export function drawGuardPose(
  c: Pen,
  art: Pictures,
  v: Viewport,
  feet: Point,
  width: number,
  motion: GuardMotion,
  facing: number,
  reduced: boolean,
) {
  const { leader, move, age, target } = motion
  const firing = !!art['guardians-cast']
  const sprite: SpriteId = firing ? `${leader}Skill` : leader
  const [, , , sw, sh] = frames[sprite]
  const h = (width * sh) / sw
  const u = v.scale
  const rifle = leader === 'king'
  const kick = reduced ? 0 : Math.max(0, 1 - age / (move.travel + 2))
  const pitch = (feet.y - h * 0.5 - v.project(target).y) / (740 * u)
  const angle = facing * (move.lean * kick + Math.min(0.17, Math.max(-0.17, pitch)))
  const x = feet.x + facing * (rifle ? 8 : -5) * kick * u
  const y = feet.y - move.lift * Math.sin(kick * Math.PI) * u
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(facing, 1)
  if (firing && !reduced && (leader === 'guo' || leader === 'wei')) {
    // 图集中金蛋和鱼已经离手。只留人物、伸出的手指与靴子，道具改由弹道绘制一次。
    const hand = leader === 'guo' ? -0.255 : -0.22
    c.beginPath()
    c.rect(-0.19 * width, -0.98 * h, 0.69 * width, h)
    c.rect(-0.5 * width, -0.35 * h, 0.5 * width, 0.38 * h)
    c.rect(hand * width, -0.55 * h, 0.12 * width, 0.13 * h)
    c.clip()
  }
  drawSprite(c, art, sprite, 0, 0, width, 0.98)
  c.restore()
  const dx = ((firing ? move.x : rifle ? 0.08 : 0.28) - 0.5) * width * facing
  const dy = ((firing ? move.y : 0.6) - 0.98) * h
  return {
    x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: y + dx * Math.sin(angle) + dy * Math.cos(angle),
  }
}
