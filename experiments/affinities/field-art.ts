import { within } from '../../src/core/path'
import { WORLD } from '../../src/core/types'
import { drawSprite, frames, type Pictures, type SpriteId, towerArt } from '../../src/rendering/atlas'
import { flag, gauge, halo, oval, type Pen, reticle, shadow, star, TAU } from '../../src/rendering/paint'
import type { Viewport } from '../../src/rendering/viewport'
import { focusStatus } from './combat'
import { type Animation, type Area, drawImpacts, impactFrames, type Impact, reserve } from './field-effects'
import {
  type Battle,
  ENEMIES,
  type Effect,
  type Enemy,
  type EnemyKind,
  HEARTS,
  HERO,
  PATH,
  type Point,
  SITES,
  TOWERS,
  type Tower,
  type TowerKind,
} from './rules'

export type Spot = Point & { id: number; radius: number; front?: boolean } & (
    | { type: 'site' }
    | { type: 'enemy'; kind: EnemyKind }
  )
export interface Layout {
  view: Viewport
  top: number
  bottom: number
}

const goal = PATH.at(PATH.length)
const entrance = PATH.at(0)
const sizes = { puff: 87, turtle: 120, medic: 100, moth: 123 }

/** 只在尺寸改变时重铺地形。超宽屏与顶底操作栏后的树冠由原画边缘延伸，中心道路不裁切。 */
export function drawTerrain(c: Pen, v: Viewport, meadow: HTMLImageElement) {
  const { width, height } = WORLD
  const { offsetX: x, offsetY: y, mapWidth: w, mapHeight: h } = v
  c.save()
  v.place(c)
  for (let col = -1; col <= 1; col++) {
    for (let row = -1; row <= 1; row++) {
      if ((col && !(v.vertical ? y : x)) || (row && !(v.vertical ? x : y))) continue
      c.save()
      c.translate(col > 0 ? 2 * width : 0, row > 0 ? 2 * height : 0)
      c.scale(col ? -1 : 1, row ? -1 : 1)
      c.drawImage(meadow, 0, 0, width, height)
      c.restore()
    }
  }
  c.restore()
  for (const [left, top, right, bottom] of [
    [x + w * 0.087, 0, 0, 0],
    [x + w * 0.913, 0, v.width, 0],
    [0, y + h * 0.11, 0, 0],
    [0, y + h * 0.89, 0, v.height],
  ]) {
    const edge = c.createLinearGradient(left, top, right, bottom)
    edge.addColorStop(0, '#112c2200')
    edge.addColorStop(1, x > w * 0.08 || y > h * 0.08 ? '#0b2d22e6' : '#0b2d2270')
    c.fillStyle = edge
    c.fillRect(0, 0, v.width, v.height)
  }
}

function trail(c: Pen, art: Pictures, v: Viewport, time: number) {
  const u = v.scale
  const gate = v.project(entrance)
  drawSprite(
    c,
    art,
    'pennant',
    gate.x + (v.vertical ? 88 : 73) * u,
    gate.y - (v.vertical ? -35 : 45) * u,
    Math.max(26, 80 * u),
    0.92,
    false,
    Math.sin(time / 460) * 0.04,
  )
  for (let at = 54 + ((time * 0.055) % 159); at < PATH.length - 116; at += 159) {
    const p = v.project(PATH.at(at))
    const next = v.project(PATH.at(at + 18))
    c.save()
    c.translate(p.x, p.y)
    c.rotate(Math.atan2(next.y - p.y, next.x - p.x))
    c.scale(u, u)
    c.beginPath()
    c.moveTo(-10, -16)
    c.lineTo(8, 0)
    c.lineTo(-10, 16)
    c.lineCap = c.lineJoin = 'round'
    c.lineWidth = 13
    c.strokeStyle = '#a557206b'
    c.stroke()
    c.lineWidth = 7
    c.strokeStyle = '#fff6c1'
    c.stroke()
    c.restore()
  }
}

function reach(c: Pen, v: Viewport, origin: Point, radius: number, kind: 'tower' | 'upgrade' | 'hero') {
  c.save()
  v.place(c)
  c.beginPath()
  c.rect(0, 0, WORLD.width, WORLD.height)
  c.clip()
  c.beginPath()
  c.arc(origin.x, origin.y, radius, 0, TAU)
  if (kind !== 'upgrade') {
    c.fillStyle = kind === 'hero' ? '#ffdb492e' : '#04956532'
    c.fill()
  }
  if (kind !== 'tower') c.setLineDash([19, 14])
  c.lineWidth = Math.max(6, 3 / v.scale)
  c.strokeStyle = kind === 'hero' ? '#954019ac' : '#145432cd'
  c.stroke()
  c.lineWidth *= 0.46
  c.strokeStyle = kind === 'tower' ? '#85ff9b' : '#fffac5'
  c.stroke()
  c.restore()
}

function mark(c: Pen, p: Point, width: number, site: number, selected: boolean) {
  const x = p.x - width * 0.35
  const y = p.y + width * 0.19
  const r = Math.min(17, Math.max(8.5, width * 0.145))
  oval(c, x, y + 1, r + 1.5, r + 1.5, '#512819')
  oval(c, x, y, r + 0.5, r + 0.5, selected ? '#fff9ab' : '#ffd774')
  oval(c, x, y, r - 1.2, r - 1.2, selected ? '#16754e' : '#733918')
  flag(c, String(site + 1), { x, y: y + 0.3 }, Math.max(11, r * 1.28), '#fff5ce')
}

function stump(c: Pen, art: Pictures, p: Point, width: number, selected: boolean, hint: boolean) {
  const { x, y } = p
  shadow(c, x, y + width * 0.2, width)
  drawSprite(c, art, 'stump', x, y, width, 0.57)
  const r = Math.max(9, width * 0.193)
  oval(c, x, y + r * 0.1, r * 1.09, r * 1.09, '#592f1c')
  oval(c, x, y, r, r, '#fff4ae')
  oval(c, x, y, r * 0.86, r * 0.86, selected || hint ? '#247b58' : '#91471f')
  c.save()
  c.translate(x, y)
  if (selected) c.rotate(Math.PI * 0.25)
  c.beginPath()
  c.moveTo(-r * 0.47, 0)
  c.lineTo(r * 0.47, 0)
  c.moveTo(0, -r * 0.47)
  c.lineTo(0, r * 0.47)
  c.lineWidth = r * 0.33
  c.lineCap = 'round'
  c.strokeStyle = '#fff8d5'
  c.stroke()
  c.restore()
}

// 炮口在一级、二级裁片内的相对位置。底座保持在木台上，弹道与塔身共用翻转和后坐。
const ports = {
  pod: [
    [0.83, 0.4],
    [0.84, 0.53],
  ],
  nut: [
    [0.8, 0.42],
    [0.86, 0.41],
  ],
  volt: [
    [0.57, 0.36],
    [0.53, 0.33],
  ],
  quill: [
    [0.91, 0.24],
    [0.88, 0.21],
  ],
}

function turret(
  c: Pen,
  art: Pictures,
  p: Point,
  width: number,
  tower: Tower,
  reduced: boolean,
  aim?: Impact,
) {
  const { grade, kind } = tower
  const sprite = towerArt(kind, grade)
  const flip = !!aim && aim.x < p.x
  const recoil = aim && !reduced ? Math.max(0, 1 - aim.age / 0.15) : 0
  const x = p.x + (flip ? 1 : -1) * recoil * width * 0.05
  const y = p.y + (0.28 + recoil * 0.03) * width
  const w = width * (kind === 'volt' ? 0.8 : 1)
  const [, , , sw, sh] = frames[sprite]
  shadow(c, p.x, p.y + width * 0.19, width)
  drawSprite(c, art, sprite, x, y, w, 0.985, flip)
  for (let i = 0; i < grade; i++) {
    star(c, p.x + (i - (grade - 1) * 0.5) * width * 0.19, p.y + width * 0.17, width * 0.091, '#ffe765', 5)
    c.strokeStyle = '#63371f'
    c.lineWidth = Math.max(1, width * 0.018)
    c.stroke()
  }
  const [mx, my] = ports[kind][grade - 1]
  return { x: x + (flip ? -1 : 1) * (mx - 0.5) * w, y: y + ((my - 0.985) * w * sh) / sw }
}

function guard(
  c: Pen,
  v: Viewport,
  art: Pictures,
  state: Battle,
  hits: Impact[],
  alarm: boolean,
  time: number,
) {
  const u = v.scale
  const { x, y } = v.project(goal)
  const width = Math.max(48, 172 * u)
  const hurt = hits.some((hit) => hit.event.kind === 'leak' && hit.age < 0.45)
  const casting = hits.some((hit) => hit.event.kind === 'hero' && hit.age < 0.21)
  const frame = (Math.floor(time / (alarm ? 150 : 265)) % 4) as 0 | 1 | 2 | 3
  const pose =
    state.phase === 'lost' || hurt ? 'hurt' : state.phase === 'won' ? 'cheer' : alarm ? 'alert' : 'idle'
  const sprite: SpriteId = state.hero
    ? hurt
      ? 'guoAlarm'
      : casting
        ? 'guoSkill'
        : 'guo'
    : `${pose}${frame}`
  const bob = Math.sin(time / 370) * 3 * u
  shadow(c, x, y + 38 * u, width)
  halo(c, x, y - 30 * u, width * 0.85, alarm || hurt ? '#ff7136d7' : '#fff58cc2')
  drawSprite(c, art, sprite, x, y + 45 * u - bob, width, 0.96)
  if (state.hero) drawSprite(c, art, 'star', x + width * 0.32, y + width * 0.08, width * 0.31)
  if (alarm || hurt) {
    gauge(c, x, y + (v.vertical ? 50 : -150) * u, width * 0.69, state.hearts / HEARTS, '#ff8464')
  }
  return { x: x - width * 0.29, y: y - width * 0.24 }
}

function actor(v: Viewport, enemy: Enemy, focus: number | null, time: number) {
  const { distance, kind, id } = enemy
  const p = v.project(enemy)
  const a = v.project(PATH.at(distance - 28))
  const b = v.project(PATH.at(distance + 28))
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lane = (((id % 3) - 1) * 14 * v.scale) / Math.max(1, Math.hypot(dx, dy))
  const width = Math.max(0.285, v.scale) * sizes[kind]
  const air = ENEMIES[kind].layer === 'air'
  const stride = (distance / (air ? 79 : 68) + id * 0.29) % 1
  const frame = Math.floor(stride * 4) as 0 | 1 | 2 | 3
  const sprite = `${kind}${frame}` as const
  const lift = air
    ? 47 + (time ? 7 * Math.sin(time / 180 + id) : 0)
    : time
      ? Math.sin(stride * Math.PI) * (kind === 'puff' ? 12 : 3)
      : 0
  const x = p.x - dy * lane
  const ground = p.y + dx * lane + 13 * v.scale
  const feet = ground - lift * Math.max(0.3, v.scale)
  const [, , , w, h] = frames[sprite]
  const y = feet - ((width * h) / w) * 0.41
  return { enemy, x, y, feet, ground, width, air, sprite, flip: dx < -1, focused: focus === id }
}

function wings(c: Pen, x: number, y: number, width: number) {
  c.save()
  c.translate(x, y)
  c.scale(width, width)
  c.lineJoin = 'round'
  for (const side of [1, -1]) {
    c.save()
    c.scale(side, 1)
    c.beginPath()
    c.moveTo(0.04, 0)
    c.quadraticCurveTo(0.23, -0.18, 0.53, -0.19)
    c.quadraticCurveTo(0.46, -0.05, 0.33, -0.02)
    c.lineTo(0.4, -0.005)
    c.quadraticCurveTo(0.22, 0.17, 0.08, 0.13)
    c.closePath()
    c.strokeStyle = '#135477'
    c.lineWidth = 0.12
    c.stroke()
    c.fillStyle = '#d7ffff'
    c.fill()
    c.restore()
  }
  star(c, 0, 0.02, 0.125, '#22d3e9')
  c.restore()
}

function crest(c: Pen, x: number, y: number, r: number, physical: boolean) {
  c.beginPath()
  c.moveTo(x - r, y - 0.71 * r)
  c.lineTo(x, y - r)
  c.lineTo(x + r, y - 0.71 * r)
  c.quadraticCurveTo(x + 1.1 * r, y + 0.61 * r, x, y + 1.2 * r)
  c.quadraticCurveTo(x - 1.1 * r, y + 0.61 * r, x - r, y - 0.71 * r)
  c.lineWidth = Math.max(2.5, r * 0.25)
  c.strokeStyle = physical ? '#583018' : '#391653'
  c.stroke()
  c.fillStyle = physical ? '#ad4e19' : '#70349c'
  c.fill()
  c.lineWidth = 1.2
  c.strokeStyle = physical ? '#ffda6f' : '#f5c2ff'
  c.stroke()
  c.font = `900 ${r * 1.22}px "Microsoft YaHei", "PingFang SC", sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#fffbe5'
  c.fillText(physical ? '物' : '魔', x, y + 0.5)
}

function target(c: Pen, a: ReturnType<typeof actor>, status: ReturnType<typeof focusStatus>, time: number) {
  const { x, y, width } = a
  const r = width * 0.58
  if (status === 'active') {
    reticle(c, x, y, r, time)
    return
  }
  c.save()
  c.lineCap = 'round'
  c.beginPath()
  for (let i = 0; i < 4; i++) {
    const angle = ((i + 0.5) * TAU) / 4
    c.moveTo(x + r * Math.cos(angle - 0.4), y + r * Math.sin(angle - 0.4))
    c.arc(x, y, r, angle - 0.4, angle + 0.4)
  }
  c.strokeStyle = '#66371a'
  c.lineWidth = Math.max(4, r * 0.18)
  c.stroke()
  c.strokeStyle = status === 'blocked' ? '#fff4de' : '#ffdb42'
  c.lineWidth *= 0.57
  c.stroke()
  c.restore()
}

function badges(c: Pen, a: ReturnType<typeof actor>, state: Battle, reserved: Area[], layout: Layout) {
  const spec = ENEMIES[a.enemy.kind]
  const shield = state.mode === 'affinity' && (spec.physical || spec.magic)
  const health = a.focused || a.enemy.hp !== spec.hp
  if (!health && !shield) return
  const radius = Math.max(8.7, Math.min(14, a.width * 0.153))
  const bar = health ? Math.max(22, a.width * 0.67) : 0
  const width = bar + (shield ? 2.1 * radius : 0)
  const height = shield ? 2.3 * radius : Math.max(5, bar * 0.137)
  const center = reserve(
    reserved,
    layout,
    width,
    height,
    [
      { x: a.x, y: a.y - a.width * 0.54 - height / 2 - 2 },
      { x: a.x, y: a.ground + height / 2 + 6 },
    ],
    a.focused,
  )
  if (!center) return
  const left = center.x - width / 2
  if (health) {
    gauge(
      c,
      left + width - bar / 2,
      center.y - Math.max(2.25, bar * 0.0685),
      bar,
      a.enemy.hp / spec.hp,
      '#9bee56',
    )
  }
  if (shield) crest(c, left + radius, center.y, radius, spec.physical > 0)
}

export function drawScene(
  c: Pen,
  layout: Layout,
  art: Pictures,
  state: Battle,
  selected: number | null,
  preview: TowerKind | null,
  time: number,
  reduced: boolean,
  births: WeakMap<Effect, Animation>,
) {
  const { view: v } = layout
  const u = v.scale
  const clock = reduced ? 0 : time
  const spots: Spot[] = []
  const muzzle = new Map<number, Point>()
  const hits = impactFrames(state, v, births, time)
  const alarm = state.enemies.some((enemy) => PATH.length - enemy.distance < 350)
  if (state.phase === 'ready') trail(c, art, v, clock)
  if (
    state.hero &&
    (state.phase === 'ready' || state.enemies.some((enemy) => within(goal, enemy, HERO.range)))
  )
    reach(c, v, goal, HERO.range, 'hero')
  if (selected !== null) {
    const tower = state.towers.find((t) => t.site === selected)
    const kind = tower?.kind ?? preview
    if (kind) {
      const ranks = TOWERS[kind].ranks
      reach(c, v, SITES[selected], ranks[(tower?.grade ?? 1) - 1].range, 'tower')
      if (tower?.grade === 1) reach(c, v, SITES[selected], ranks[1].range, 'upgrade')
    }
  }
  for (const [site, point] of SITES.entries()) {
    const p = v.project(point)
    const tower = state.towers.find((t) => t.site === site)
    const chosen = site === selected
    const hint = !state.towers.length && selected === null && state.wave === 0 && site === 2
    const width = Math.max(40, u * (tower?.grade === 2 ? 148 : 136))
    if (chosen || hint) {
      halo(c, p.x, p.y, width * (0.84 + 0.065 * Math.sin(clock / 280)), '#fffba1')
      oval(c, p.x, p.y + width * 0.06, width * 0.585, width * 0.352, '#328b55ab')
      c.lineWidth = Math.max(2, width * 0.04)
      c.strokeStyle = '#fff58d'
      c.stroke()
    }
    if (tower) {
      let aim: Impact | undefined
      for (const hit of hits) {
        if (hit.primary && hit.event.site === site && hit.event.kind === tower.kind) aim = hit
      }
      muzzle.set(site, turret(c, art, p, width, tower, reduced, aim))
    } else {
      stump(c, art, p, width, chosen, hint)
      if (chosen && preview) {
        c.save()
        c.globalAlpha = state.gold >= TOWERS[preview].ranks[0].cost ? 0.84 : 0.51
        drawSprite(c, art, preview, p.x, p.y + width * 0.28, width * (preview === 'volt' ? 0.8 : 1), 0.985)
        c.restore()
      }
    }
    mark(c, p, width, site, chosen)
    spots.push({
      type: 'site',
      id: site,
      x: p.x,
      y: p.y - (tower ? width * 0.23 : 0),
      radius: Math.max(22, width * 0.55),
    })
  }
  muzzle.set(-1, guard(c, v, art, state, hits, alarm, clock))
  const actors = state.enemies.filter((e) => e.hp > 0).map((enemy) => actor(v, enemy, state.focusId, clock))
  actors.sort((a, b) => Number(a.focused) - Number(b.focused) || Number(a.air) - Number(b.air) || a.y - b.y)
  for (const a of actors) {
    shadow(c, a.x, a.ground, a.width * (a.air ? 0.72 : 0.9))
    if (a.air && state.mode === 'affinity')
      wings(c, a.x, a.ground - Math.max(7, 15 * u), Math.max(17, a.width * 0.55))
    drawSprite(c, art, a.sprite, a.x, a.feet, a.width, 0.91, a.flip)
    spots.push({
      type: 'enemy',
      kind: a.enemy.kind,
      id: a.enemy.id,
      x: a.x,
      y: a.y,
      radius: Math.max(22, a.width * 0.55),
      front: a.focused,
    })
  }
  const reserved = spots.map((s) => ({ x: s.x, y: s.y, w: s.radius * 1.39, h: s.radius * 1.19 }))
  actors.sort((a, b) => Number(b.focused) - Number(a.focused) || b.enemy.distance - a.enemy.distance)
  for (const a of actors) {
    if (a.focused) target(c, a, focusStatus(state), clock)
    badges(c, a, state, reserved, layout)
  }
  drawImpacts(c, layout, art, hits, muzzle, reserved, reduced, state.focusId)
  return spots
}
