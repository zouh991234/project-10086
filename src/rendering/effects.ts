import { lightTargets } from '../core/abilities'
import { towerProfile } from '../core/matchups'
import { within } from '../core/path'
import type { BattleEvent, Combat, Enemy, Point, Shot, Tower, TowerKind } from '../core/types'
import { enemyAnchor } from './actors'
import { flight, muzzle, towerPose } from './tower-pose'
import { drawSprite, type Pictures } from './atlas'
import { drawStrike } from './attack-art'
import { drawBoost, drawCrystalBreak, drawLightLinks } from './light-effects'
import { flag, halo, oval, type Pen, star, TAU } from './paint'
import type { Viewport } from './viewport'

const colors: Record<TowerKind, [string, string, string]> = {
  pod: ['#6bff4c', '#397124', '#eeff9e'],
  nut: ['#ff7623', '#752813', '#ffe95d'],
  bell: ['#4ce7ff', '#085088', '#e3ffff'],
  quill: ['#ff4e6c', '#452639', '#ffeddc'],
  volt: ['#ffe439', '#7227b4', '#fffad3'],
  wax: ['#ffaf17', '#912b01', '#fff486'],
  fan: ['#5dedcf', '#006864', '#ddfff6'],
  prism: ['#ff80d8', '#ab3974', '#fff4ae'],
}
const relevant = new Set([
  'build',
  'upgrade',
  'sell',
  'kill',
  'clear',
  'light',
  'impact',
  'leak',
  'rage',
  'arc',
  'heal',
  'split',
  'shield',
  'dash',
  'burn',
  'relay',
])

export function drawShots(
  c: Pen,
  game: Combat,
  v: Viewport,
  actors: readonly { enemy: Enemy; pos: Point }[],
  launches: WeakMap<Shot, Point>,
  fraction: number,
  quiet = false,
) {
  const u = v.scale
  const affinities = game.level.affinities === true
  for (const shot of game.shots) {
    const target = shot.target
    let end: Point
    let hit: Point
    if (target.type === 'enemy') {
      const actor = actors.find(({ enemy }) => enemy.id === target.id)
      if (!actor) continue
      end = actor.enemy
      hit = enemyAnchor(actor.enemy, game.tick, actor.pos, u)
    } else {
      const crystal = game.crystals.find((b) => b.site === target.site)
      if (!crystal) continue
      end = crystal
      hit = v.project(crystal)
      hit.y -= 24 * u
    }
    // 记下出膛时的朝向。转屏重新投影，售塔、换塔、瞄向下一只都不反向拖动在途弹丸。
    let aim = launches.get(shot)
    if (!aim) {
      const gun = game.towers.find((t) => t.site === shot.site && t.lastShot === shot.born)
      aim = gun?.aim ?? { x: end.x, y: end.y }
      launches.set(shot, aim)
    }
    const gun = towerPose(v, shot.from, shot.kind, shot.grade, aim, 0)
    const start = muzzle(gun, shot.kind, shot.grade, shot.born)
    const p = flight(shot, game.tick, fraction, end, start, hit, u)
    const large = shot.kind === 'nut'
    const r = Math.max(affinities ? 3 : 0, u * ((large ? 14 : 8) + shot.grade * 1.65))
    const [face, edge, shine] = colors[shot.kind]
    const magic = affinities && towerProfile(shot.kind).damage === 'magic'
    c.save()
    c.translate(p.x, p.y)
    c.rotate(p.angle)
    c.fillStyle = affinities ? (magic ? '#8965fd' : '#ffa939') : shine
    c.globalAlpha = affinities ? 0.82 : 0.56
    // 刚出膛的短尾迹从炮口开始，不能穿回塔身。
    const tail = Math.min(r * (affinities && quiet ? 2.25 : 4.5), Math.hypot(p.x - start.x, p.y - start.y))
    c.beginPath()
    c.moveTo(0, -r)
    c.quadraticCurveTo(-tail * 0.67, 0, -tail, 0)
    c.quadraticCurveTo(-tail * 0.67, 0, 0, r)
    c.fill()
    c.globalAlpha = 1
    if (affinities && tail > r) {
      c.beginPath()
      c.moveTo(0, -r * 0.5)
      c.quadraticCurveTo(-tail * 0.41, 0, -tail * 0.89, 0)
      c.quadraticCurveTo(-tail * 0.41, 0, 0, r * 0.5)
      c.fillStyle = magic ? '#b7ffff' : '#fff5a5'
      c.fill()
      if (magic && !quiet && tail > 3 * r) star(c, -tail * 0.7, -r * 0.6, r * 0.48, '#efdeff')
    }
    if (shot.kind === 'quill') {
      c.lineCap = 'round'
      c.strokeStyle = '#955332'
      c.lineWidth = u * 7
      c.beginPath()
      c.moveTo(-2.7 * r, 0)
      c.lineTo(0, 0)
      c.stroke()
      if (affinities) {
        c.beginPath()
        c.moveTo(-1.65 * r, 0)
        c.lineTo(-2.63 * r, -0.62 * r)
        c.moveTo(-1.65 * r, 0)
        c.lineTo(-2.63 * r, 0.62 * r)
        c.lineWidth = 4 * u
        c.strokeStyle = '#fff1a6'
        c.stroke()
      }
      c.beginPath()
      c.moveTo(1.6 * r, 0)
      c.lineTo(-0.6 * r, -0.88 * r)
      c.lineTo(-0.22 * r, 0)
      c.lineTo(-0.6 * r, 0.88 * r)
      c.closePath()
      c.lineWidth = 2 * u
      c.strokeStyle = edge
      c.fillStyle = face
      c.fill()
      c.stroke()
    } else if (shot.kind === 'bell' || shot.kind === 'prism' || shot.kind === 'volt') {
      star(c, 0, 0, r * 1.55, face)
      c.lineWidth = u * 2.5
      c.strokeStyle = edge
      c.stroke()
      star(c, 0, 0, r, shine)
    } else {
      oval(c, 0, 0, r, r, edge)
      oval(c, 0, -u, r * 0.8, r * 0.78, face)
      oval(c, -r * 0.25, -r * 0.41, r * 0.36, r * 0.24, shine)
      if (large) star(c, -r, r * 0.3, r * 0.65, '#fff39a')
    }
    c.restore()
  }
}

type RewardLayout = {
  sites: readonly Point[]
  bars: readonly (Point & { width: number; height: number })[]
  actors?: readonly { enemy: Enemy; pos: Point }[]
  previous?: readonly { enemy: Enemy; pos: Point }[]
}

type Burst = {
  e: BattleEvent
  start: number
  life: number
  lit?: Tower[]
  impact?: Point & { view: Viewport }
  source?: Point
  reward?: { view: Viewport; sites: readonly Point[]; x: number; y: number; side: number }
}

const killGroupMs = 320
const killLabelMs = 420
const killGroupRadius = 112

// 飞币在小屏幕上只有十几个像素。直接画一枚有压纹的星币，避免为它反复采样整张资源图。
function flyCoin(c: Pen, x: number, y: number, size: number) {
  const r = size / 2
  oval(c, x, y, r * 0.89, r * 0.89, '#f39316')
  c.strokeStyle = '#612d15'
  c.lineWidth = r * 0.22
  c.stroke()
  c.strokeStyle = '#ffda49'
  c.lineWidth = r * 0.19
  c.beginPath()
  c.arc(x, y - r * 0.04, r * 0.74, 0, TAU)
  c.stroke()
  star(c, x, y + r * 0.06, r * 0.59, '#b04c1c', 5)
  star(c, x, y - r * 0.04, r * 0.56, '#fff188', 5)
  c.beginPath()
  c.arc(x, y - r * 0.04, r * 0.75, -2.88, -1.87)
  c.strokeStyle = '#fffacb'
  c.stroke()
}

function rewardLabel(
  point: Point,
  v: Viewport,
  { sites, bars }: RewardLayout,
  size: number,
  cleared?: number,
) {
  const u = v.scale
  const offset = (v.vertical ? 88 : 56) * u
  const margin = offset + size * 4
  const preferred = (v.vertical ? point.x >= margin : point.x > v.width - margin) ? -1 : 1
  const top = Math.max(v.offsetY + size, 110 * u)
  const above = Math.max(top, point.y - (v.vertical ? 110 : 136) * u)
  // 预留三位奖励与完整上浮距离。合并数字变长时也不左右跳。
  const below = point.y + 58 * u
  // 清晶后新木台下方优先收币，给上方的碎瓣和通关加星提示留空。
  const rows = [above, below, above - size * 3.2, below + size * 3.2]
  if (cleared !== undefined) rows.unshift(below + size)
  const choices = cleared === undefined ? [preferred, -preferred] : [0, preferred, -preferred]
  for (const y of rows) {
    if (y < top || y + size > v.offsetY + v.mapHeight) continue
    for (const choice of choices) {
      const side = choice || 1
      const x = point.x + (choice ? choice * offset : -size)
      const cx = x + side * 1.48 * size
      if (cx - size * 2 < 0 || cx + size * 2 > v.width) continue
      const blocked = bars.some(
        (bar) =>
          Math.abs(bar.x - cx) < size * 2 + bar.width / 2 &&
          y + size * 1.4 > bar.y &&
          y - size * 3.5 < bar.y + bar.height,
      )
      if (
        !blocked &&
        !sites.some(
          (p, i) =>
            i !== cleared &&
            Math.abs(p.x - cx) < size * 2 + 47 * u &&
            y + size * 0.6 > p.y - 92 * u &&
            y - size * 2.2 < p.y + 41 * u,
        )
      )
        return { x, y, side }
    }
  }
  return { x: point.x + preferred * offset, y: above, side: preferred }
}

export class Effects {
  private bursts: Burst[] = []
  private hurtAt = -1000

  receive(e: BattleEvent, now: number, game?: Combat) {
    if (e.type === 'leak') this.hurtAt = now
    if (!relevant.has(e.type)) return
    if (e.type === 'kill' && e.amount) {
      // 始终按首只小兽的位置和时间判断，避免沿着队伍不断合并。原事件还要交给声音等模块。
      const group = this.bursts.find(
        ({ e: first, start }) =>
          first.type === 'kill' && now - start < killGroupMs && within(first, e, killGroupRadius),
      )
      if (group?.e.amount) {
        group.e = { ...group.e, amount: group.e.amount + e.amount }
        return
      }
    }
    if (this.bursts.length >= 52) this.bursts.shift()
    const life =
      e.type === 'arc'
        ? 170
        : e.type === 'impact' || e.type === 'burn'
          ? 290
          : e.type === 'kill'
            ? 680
            : 850
    const burst: Burst = { e, start: now, life }
    if (game && e.site !== undefined) {
      // 点灯结算后余光的候选塔已经变化。只复用直连名单，余光的起点和终点取实际事件。
      if (e.type === 'light') {
        burst.lit = lightTargets(game.towers, e.site, game.tick)
          .filter(({ from }) => !from)
          .map(({ tower }) => tower)
      } else if (e.type === 'relay') burst.lit = game.towers.filter((tower) => tower.site === e.site)
    }
    this.bursts.push(burst)
  }

  // draw 会在清空最后一帧时移除过期的建造、售卖等短效。
  get active() {
    return this.bursts.length > 0
  }

  hurt(now: number) {
    return Math.max(0, 1 - (now - this.hurtAt) / 550)
  }

  draw(
    c: Pen,
    v: Viewport,
    art: Pictures,
    now: number,
    reduce: boolean,
    cash: Point,
    layout: RewardLayout,
    game?: Combat,
  ) {
    const u = v.scale
    this.bursts = this.bursts.filter((burst) => now - burst.start < burst.life)
    if (game) {
      for (const tower of game.towers) {
        if (tower.litUntil > game.tick) drawBoost(c, layout.sites[tower.site], u, now, reduce)
      }
    }
    let lastArc: Burst | undefined
    for (const burst of this.bursts) {
      const { e, start, life } = burst
      if (game && burst.lit) {
        drawLightLinks(c, v, game, e, burst.lit, layout.sites, now - start, reduce)
        continue
      }
      const k = Math.max(0, (now - start) / life)
      const point = v.project(e)
      const hit = e.type === 'impact'
      // 火花只在接触的一帧取准星位置。被击倒时沿用上一帧的小兽，不追着后排错位移动。
      if (e.enemyId !== undefined && layout.actors && burst.impact?.view !== v) {
        const actor =
          layout.actors.find(({ enemy }) => enemy.id === e.enemyId) ??
          layout.previous?.find(({ enemy }) => enemy.id === e.enemyId)
        if (actor) {
          const at = enemyAnchor(actor.enemy, actor.enemy.hitAt, actor.pos, u)
          burst.impact = { x: at.x, y: at.y, view: v }
        } else burst.impact = { x: point.x, y: point.y - 24 * u, view: v }
        if (e.type === 'arc' && e.from && e.tower) {
          // 首跳沿用发射时的塔种与等级。后续每跳从上一只小兽的命中点接起。
          if (e.grade) {
            const tower = game?.towers.find((t) => t.site === e.site && t.kind === e.tower)
            const shot = tower?.lastShot ?? 0
            const age = game && tower ? game.tick - shot : 5
            const pose = towerPose(v, e.from, e.tower, e.grade, tower?.aim ?? e, age)
            burst.source = muzzle(pose, e.tower, e.grade, shot)
          } else {
            burst.source =
              lastArc && lastArc.e.x === e.from.x && lastArc.e.y === e.from.y ? lastArc.impact : undefined
          }
        }
      }
      const x = burst.impact?.x ?? point.x,
        y = burst.impact?.y ?? point.y - u * 24
      const coin = e.type === 'clear' || e.type === 'sell'
      const size = e.type === 'clear' || e.type === 'upgrade' ? 96 : 65
      const [face, , shine] = hit && e.tower ? colors[e.tower] : ['#ffd023', '#c85f19', '#fff5a4']
      c.save()
      c.globalAlpha = Math.min(1, 1.5 - 1.5 * k)
      if (game && e.type === 'clear') drawCrystalBreak(c, point, u, now - start, reduce)
      if ((e.type === 'kill' || (game && e.type === 'clear')) && e.amount) {
        // 横屏让出血条，竖屏让出来怪的纵列。命中已经有火花，收币不再叠一层散星。
        const size = Math.max(13, 24 * u)
        // 只在出现时选位置。合并收入和小兽移动时保持方向，转屏后按新布局重新定位。
        if (burst.reward?.view !== v || burst.reward.sites !== layout.sites) {
          const cleared = e.type === 'clear' ? e.site : undefined
          burst.reward = { view: v, sites: layout.sites, ...rewardLabel(point, v, layout, size, cleared) }
        }
        const { x: sx, y: startY, side } = burst.reward
        const age = now - start
        const show = age < (reduce ? killGroupMs : killLabelMs)
        const rise = reduce ? 0 : Math.min(1, age / killLabelMs) * (e.type === 'clear' ? 0.5 : 1.6) * size
        const sy = Math.max(v.offsetY + size, 110 * u, startY - rise)
        const t = Math.max(0, (age - killLabelMs) / (life - killLabelMs)) ** 2
        const cx = sx + (cash.x - sx) * t
        const cy = sy + (cash.y - sy) * t
        c.globalAlpha = 1
        if (!reduce || show) flyCoin(c, cx, cy, size * (1 - t * 0.4))
        if (show) {
          const text = `+${e.amount}`
          flag(c, text, { x: sx + side * size * (0.74 + 0.34 * text.length), y: sy }, size, '#fff590')
        }
        c.restore()
        continue
      }
      if ((e.type === 'arc' || e.type === 'relay') && e.from) {
        if (e.type === 'arc') lastArc = burst
        const startPoint = burst.source ?? v.project(e.from)
        const sx = startPoint.x
        const sy = startPoint.y - (burst.source ? 0 : 24 * u)
        const lightning = e.tower === 'volt'
        const color = colors[e.tower ?? 'prism']
        c.beginPath()
        c.lineJoin = 'round'
        c.moveTo(sx, sy)
        if (lightning && !reduce) {
          const dx = x - sx
          const dy = y - sy
          const bend = Math.min(0.12, (11 * u) / Math.max(1, Math.hypot(dx, dy)))
          for (let j = 1; j < 6; j++) {
            const side = j % 2 === 0 ? 1 : -1
            const ox = side * (burst.impact ? -dy * bend : 12 * u)
            const oy = side * (burst.impact ? dx * bend : -12 * u)
            c.lineTo(sx + (dx * j) / 6 + ox, sy + (dy * j) / 6 + oy)
          }
        }
        c.lineTo(x, y)
        c.lineWidth = burst.impact ? Math.max(2.8, (lightning ? 8 : 6) * u) : (lightning ? 11 : 6) * u
        c.strokeStyle = lightning ? color[1] : color[0]
        c.stroke()
        c.strokeStyle = lightning ? (burst.impact ? '#fff9a8' : color[0]) : color[2]
        c.lineWidth = burst.impact ? c.lineWidth * 0.49 : (lightning ? 5 : 2.5) * u
        c.stroke()
        star(c, x, y, (1 - k) * (burst.impact ? 13 : 21) * u, color[2])
        c.restore()
        continue
      }
      if (e.type === 'heal' || e.type === 'burn' || e.type === 'dash') {
        const effectY = y - (44 + 34 * k) * u
        if (e.type === 'heal') {
          c.fillStyle = '#84ffaf'
          c.fillRect(x - u * 16, effectY - 5 * u, u * 32, u * 10)
          c.fillRect(x - u * 5, effectY - 16 * u, u * 10, u * 32)
        } else if (e.type === 'burn') {
          star(c, x, effectY, 19 * u * (1 - k), '#ff9b28', 6)
        } else {
          oval(c, x, y + 16 * u, (23 + 58 * k) * u, 16 * u, '#ffd3a37a')
        }
        c.restore()
        continue
      }
      if (e.type === 'shield' && art.relays && !reduce) drawSprite(c, art, 'flash', x, y, (70 + 45 * k) * u)
      if (hit && e.tower && layout.actors && (!e.radius || reduce)) {
        drawStrike(c, burst.impact ?? { x, y }, e.tower, u, k, reduce)
        c.restore()
        continue
      }
      if (!reduce && hit && e.radius) {
        const radius = u * e.radius * Math.sqrt(k)
        c.strokeStyle = shine
        c.lineWidth = 6 * u * (1 - k)
        c.beginPath()
        c.arc(x, y, radius, 0, TAU)
        c.stroke()
        if (e.tower === 'nut') {
          // 先给炮弹一个短促的亮心，随后向实际爆炸边缘散开，让出中心小兽的轮廓。
          if (k < 0.29) star(c, x, y, u * (1 - k / 0.29) * 42, '#fff8b5', 7)
          c.lineCap = 'round'
          const reach = u * e.radius
          for (let i = 0; i < 7; i++) {
            const a = (i * TAU) / 7 + start * 0.007
            const dx = Math.cos(a)
            const dy = Math.sin(a)
            const tip = Math.min(reach, radius + (i % 2 ? 9 : 18) * u * (1 - k))
            c.beginPath()
            c.moveTo(x + dx * radius * 0.8, y + dy * radius * 0.8)
            c.lineTo(x + dx * tip, y + dy * tip)
            c.strokeStyle = '#e35e22'
            c.lineWidth = (burst.impact ? 10 : 15) * (1 - k) * u
            c.stroke()
            c.strokeStyle = '#ffe97c'
            c.lineWidth = (burst.impact ? 5 : 8) * (1 - k) * u
            c.stroke()
          }
        }
        c.restore()
        continue
      }
      if (!reduce && k < 0.66) {
        const n = hit && !e.radius ? 4 : 8
        for (let i = 0; i < n; i++) {
          const a = (TAU * i) / n + start * 0.085
          const radius = size * u * (0.07 + k * 1.55) * (i % 2 === 0 ? 1.4 : 1)
          const px = x + Math.cos(a) * radius
          const py = y + Math.sin(a) * radius + 40 * u * k * k
          star(c, px, py, (0.7 - k) * u * (n === 4 ? 14 : 23), i % 2 === 0 ? face : shine)
        }
      }
      if (coin && e.amount) {
        const t = reduce ? 0 : Math.max(0, (k - 0.23) / 0.77) ** 2
        const cx = x + (cash.x - x) * t
        const cy = y + (cash.y - y) * t - (reduce ? 0 : Math.sin(k * Math.PI) * 74 * u)
        c.globalAlpha = 1
        flyCoin(c, cx, cy, Math.max(15, 32 * u) * (1 - t * 0.4))
        if (k < 0.58) {
          flag(
            c,
            `+${e.amount}`,
            { x: x + u * 32, y: y - u * (26 + 45 * k) },
            Math.max(13, 25 * u),
            '#fff590',
          )
        }
      } else if (e.type === 'leak') {
        flag(
          c,
          `−${e.amount}`,
          { x: x - 42 * u, y: y - (68 + 60 * k) * u },
          Math.max(19, 48 * u),
          '#ff8b78',
          '#632316',
        )
      } else if (e.type === 'light' || e.type === 'upgrade' || e.type === 'build') {
        halo(c, x, y, 88 * u * (1 - k), '#fffc9988')
        if (e.type !== 'build')
          flag(
            c,
            e.type === 'light' ? '射速 ×2' : '升级！',
            { x, y: y - u * (95 + k * 44) },
            Math.max(13, u * 30),
            '#fff38e',
          )
      }
      c.restore()
    }
  }
}
