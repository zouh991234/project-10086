import type { BattleEvent, Combat, Point, Tower } from '../core/types'
import { type Pen, star, TAU } from './paint'
import type { Viewport } from './viewport'

// Web 的地形单独绘制。把光效衬在角色层之后，长距离余光经过小兽和血条时自然被挡住。
function backlight(c: Pen) {
  c.save()
  c.globalCompositeOperation = 'destination-over'
  c.lineCap = 'round'
  c.lineJoin = 'round'
}

function glint(c: Pen, x: number, y: number, size: number) {
  star(c, x, y, size, '#ffffdf')
  c.lineWidth = size * 0.38
  c.strokeStyle = '#ffa928'
  c.stroke()
}

/** 蜜晶的碎瓣向外翻开，高光先亮，外缘随后落下。金币仍由收益动画绘制。 */
export function drawCrystalBreak(c: Pen, at: Point, u: number, age: number, reduced: boolean) {
  if (age >= 510) return
  backlight(c)
  c.translate(at.x, at.y - 36 * u)
  c.scale(u, u)
  if (reduced) {
    glint(c, -42, -23, 15)
    glint(c, 28, -38, 11)
  } else {
    const t = age / 510
    const spread = t * (2 - t)
    const fade = 1 - t * t
    c.globalAlpha *= fade
    glint(c, -16, -28, Math.max(0, 1 - t * 2.1) * 48)
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7 - 0.4
      const d = 36 + (i % 2 ? 58 : 88) * spread
      const x = Math.cos(a) * d
      const y = Math.sin(a) * d * 0.68 - 74 * t + 130 * t * t
      c.save()
      c.translate(x, y)
      c.rotate(a + (i % 2 ? -1 : 1) * t * 2.5)
      c.scale(fade, fade)
      c.beginPath()
      c.moveTo(-14, 0)
      c.lineTo(5, -10)
      c.lineTo(20, 0)
      c.lineTo(4, 10)
      c.closePath()
      c.strokeStyle = '#a54614'
      c.lineWidth = 4
      c.stroke()
      c.beginPath()
      c.moveTo(-14, 0)
      c.lineTo(5, -10)
      c.lineTo(20, 0)
      c.fillStyle = '#fff8a6'
      c.fill()
      c.lineTo(4, 10)
      c.fillStyle = i % 2 ? '#ff9b14' : '#ffca35'
      c.fill()
      c.restore()
      if (i % 2) glint(c, x * 0.72 - 21, y - 28, 14 * fade)
    }
  }
  c.restore()
}

function flare(c: Pen, p: Point, u: number, age: number, reduced: boolean) {
  if (age < 0 || age >= 330) return
  const t = reduced ? 0.5 : age / 330
  const r = (56 + 43 * t * (2 - t)) * u
  c.save()
  c.globalAlpha *= reduced ? 0.8 : 1 - t * t
  glint(c, p.x - r * 0.84, p.y - 24 * u - r * 0.54, 17 * u)
  glint(c, p.x + r * 0.96, p.y - 24 * u + r * 0.26, 12 * u)
  c.beginPath()
  c.arc(p.x, p.y - 24 * u, r, 0, TAU)
  c.strokeStyle = '#fff9ae'
  c.lineWidth = 5 * u
  c.stroke()
  c.strokeStyle = '#ffab32bc'
  c.lineWidth = 10 * u
  c.stroke()
  c.restore()
}

function speedLabel(c: Pen, p: Point, sites: readonly Point[], u: number, age: number, reduced: boolean) {
  const size = Math.max(13, u * 30)
  const below = sites.some(
    (site) => Math.abs(site.x - p.x) < 2 * size + 58 * u && site.y < p.y && site.y > p.y - 190 * u,
  )
  const rise = reduced ? 0 : (age / 850) * 18
  const y = p.y + u * (below ? 70 + rise : -124 - rise)
  c.save()
  c.globalAlpha *= Math.min(1, (850 - age) / 350)
  c.font = `900 ${size}px "Microsoft YaHei", system-ui, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  // 衬在小兽和血条后时先绘字面，再补描边。
  c.fillStyle = '#fff38e'
  c.fillText('射速 ×2', p.x, y)
  c.lineWidth = size * 0.22
  c.strokeStyle = '#572f1e'
  c.strokeText('射速 ×2', p.x, y)
  c.restore()
}

/** 近塔按点灯顺序先后收到金光。余光由对应的逐光盏发出，只走事件记录的这一段。 */
export function drawLightLinks(
  c: Pen,
  v: Viewport,
  game: Combat,
  event: BattleEvent,
  lit: Tower[],
  sites: readonly Point[],
  age: number,
  reduced: boolean,
) {
  const u = v.scale
  const relay = event.type === 'relay'
  const from = v.project(event.from ?? event)
  backlight(c)
  for (const [i, tower] of lit.entries()) {
    if (tower.litUntil <= game.tick || !game.towers.includes(tower)) continue
    const to = sites[tower.site]
    if (!relay && i === 0) {
      speedLabel(c, to, sites, u, age, reduced)
      flare(c, to, u, age, reduced)
      continue
    }
    const elapsed = age - (reduced ? 0 : relay ? 350 : 35 + (i - 1) * 85)
    const travel = relay ? 270 : 220
    if (elapsed < 0) continue
    flare(c, to, u, reduced ? age : elapsed - travel, reduced)
    const t = reduced ? 1 : Math.min(1, elapsed / travel)
    const fade = reduced ? 0.8 : Math.min(1, 1 - (elapsed - travel) / 240)
    if (fade <= 0) continue
    const dx = to.x - from.x
    const dy = to.y - from.y
    const y = from.y - 24 * u
    c.save()
    c.globalAlpha *= fade
    if (!reduced && t < 1) {
      glint(c, from.x + dx * t, y + dy * t, 22 * u)
      const trail = Math.max(0, t - 0.13)
      glint(c, from.x + dx * trail, y + dy * trail, 10 * u)
    }
    if (relay) c.setLineDash([14 * u, 11 * u])
    c.beginPath()
    c.moveTo(from.x, y)
    c.lineTo(from.x + dx * t, y + dy * t)
    c.lineWidth = 5 * u
    c.strokeStyle = relay ? '#ffe0f9' : '#fff7a2'
    c.stroke()
    c.lineWidth = 10 * u
    c.strokeStyle = relay ? '#e956aa' : '#ec8a23'
    c.stroke()
    c.restore()
  }
  c.restore()
}

/** 只跟随当前仍在加速的塔，余光按自己的结束步号熄灭。 */
export function drawBoost(c: Pen, p: Point, u: number, now: number, reduced: boolean) {
  const lift = reduced ? 0 : Math.sin(now / 125) * 6
  backlight(c)
  c.translate(p.x - 55 * u, p.y - (84 + lift) * u)
  c.scale(u, u)
  c.beginPath()
  for (const y of [0, 16]) {
    c.moveTo(-13, y)
    c.lineTo(0, y - 11)
    c.lineTo(13, y)
  }
  c.strokeStyle = '#fff9ae'
  c.lineWidth = 8
  c.stroke()
  c.strokeStyle = '#bb5b16'
  c.lineWidth = 14
  c.stroke()
  c.restore()
}
