import { drawSprite, type Pictures } from '../../src/rendering/atlas'
import { flag, oval, type Pen, star, TAU } from '../../src/rendering/paint'
import type { Viewport } from '../../src/rendering/viewport'
import type { Layout } from './field-art'
import { type Battle, ENEMIES, type Effect, type Point, TICKS } from './rules'

export interface Area extends Point {
  w: number
  h: number
}

/** 在同一张占位表中给血条、抗性、实伤、收益依次找空位。 */
export function reserve(
  taken: Area[],
  layout: Layout,
  w: number,
  h: number,
  options: Point[],
  force = false,
) {
  const last = layout.view.height - layout.bottom - h / 2
  const first = layout.top + h / 2
  for (let i = 0; i < options.length + Number(force); i++) {
    const p = options[i] ?? options[0]
    const x = Math.max(w / 2 + 3, Math.min(layout.view.width - w / 2 - 3, p.x))
    const y = Math.max(first, Math.min(last, p.y))
    if (
      i < options.length &&
      taken.some((a) => Math.abs(x - a.x) < (a.w + w) / 2 + 1 && Math.abs(y - a.y) < (a.h + h) / 2 + 1)
    )
      continue
    taken.push({ x, y, w, h })
    return { x, y }
  }
}

export interface Animation {
  start: number
  view?: Viewport
  label?: Point
  coin?: Point
}

export interface Impact extends Point {
  event: Effect
  age: number
  primary: boolean
  animation: Animation
}

/** 进攻时跟随战斗步，最后一击进入波间后仍能自然收尾。暂停时两种时间都由宿主冻结。 */
export function impactFrames(state: Battle, v: Viewport, births: WeakMap<Effect, Animation>, time: number) {
  const frames: Impact[] = []
  let previous: Effect | undefined
  for (const event of state.effects) {
    const elapsed = (state.tick - event.tick) / TICKS
    let animation = births.get(event)
    if (!animation) {
      animation = { start: time - elapsed * 1000 }
      births.set(event, animation)
    }
    const age = Math.max(elapsed, (time - animation.start) / 1000)
    if (age >= 0.83) continue
    const primary =
      previous?.site !== event.site || previous.tick !== event.tick || previous.kind !== event.kind
    const p = v.project(event.to)
    const lift = ENEMIES[event.enemy].layer === 'air' ? 74 : 24
    frames.push({ ...p, y: p.y - Math.max(0.3, v.scale) * lift, event, primary, age, animation })
    previous = event
  }
  return frames
}

const paints = {
  pod: ['#357226', '#a7fa4e'],
  nut: ['#a93d1f', '#ff9638'],
  quill: ['#982f51', '#ff9c82'],
  volt: ['#7739af', '#fff388'],
  hero: ['#a15411', '#ffce3a'],
}

function trace(c: Pen, from: Point, to: Point, kind: 'volt' | 'quill', u: number, reduced: boolean) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.max(1, Math.hypot(dx, dy))
  c.beginPath()
  c.moveTo(from.x, from.y)
  if (kind === 'volt' && !reduced) {
    const offset = Math.min(15 * u, length * 0.12) / length
    for (let i = 1; i < 6; i++) {
      const delta = offset * (i % 2 ? 1 : -1)
      c.lineTo(from.x + (dx * i) / 6 - dy * delta, from.y + (dy * i) / 6 + dx * delta)
    }
  }
  c.lineTo(to.x, to.y)
  c.lineCap = c.lineJoin = 'round'
  c.strokeStyle = paints[kind][0]
  c.lineWidth = Math.max(3, 10 * u)
  c.stroke()
  c.strokeStyle = paints[kind][1]
  c.lineWidth *= 0.52
  c.stroke()
  c.strokeStyle = '#fff'
  c.lineWidth *= 0.5
  c.stroke()
}

function volley(c: Pen, from: Point, to: Impact, u: number, reduced: boolean) {
  const { kind } = to.event
  if (kind === 'leak' || kind === 'volt' || kind === 'quill') return
  const [edge, face] = paints[kind]
  const step = Math.min(1, to.age / (kind === 'nut' ? 0.16 : 0.1))
  const dx = to.x - from.x
  const dy = to.y - from.y
  const height = kind === 'nut' ? 72 * u : kind === 'hero' ? 25 * u : 0
  const arc = (t: number) => -4 * height * t * (1 - t)
  if (reduced) {
    c.beginPath()
    c.moveTo(from.x, from.y)
    c.lineTo(to.x, to.y)
    c.strokeStyle = edge
    c.lineWidth = Math.max(2, u * 6)
    c.stroke()
    c.strokeStyle = face
    c.lineWidth *= 0.48
    c.stroke()
    return
  }
  const x = from.x + dx * step
  const y = from.y + dy * step + arc(step)
  const r = Math.max(3.2, (kind === 'pod' ? 10 : 15) * u)
  const tail = Math.max(0, step - 0.32)
  c.beginPath()
  c.moveTo(from.x + dx * tail, from.y + dy * tail + arc(tail))
  c.lineTo(x, y)
  c.lineCap = 'round'
  c.lineWidth = 1.4 * r
  c.strokeStyle = `${face}ba`
  c.stroke()
  oval(c, x, y, r, r, edge)
  oval(c, x - 0.02 * r, y - 0.07 * r, r * 0.77, r * 0.77, face)
  oval(c, x - 0.24 * r, y - 0.37 * r, r * 0.28, r * 0.22, '#fffacc')
}

function strike(
  c: Pen,
  v: Viewport,
  hits: Impact[],
  index: number,
  origins: Map<number, Point>,
  reduced: boolean,
) {
  const hit = hits[index]
  const { event, age, primary } = hit
  if (event.kind === 'leak' || age > 0.44) return
  const u = v.scale
  const from = origins.get(event.site) ?? v.project(event.from)
  c.save()
  if (age < 0.2) {
    c.globalAlpha = Math.min(1, (0.2 - age) * 12)
    if (event.kind === 'volt') {
      trace(c, primary ? from : hits[index - 1], hit, 'volt', u, reduced)
    } else if (event.kind === 'quill' && primary) {
      // 同一发箭只画一条线，穿到最远的实中目标为止。
      let far = hit
      for (let i = index + 1; i < hits.length && !hits[i].primary; i++) {
        const next = hits[i]
        if (Math.hypot(next.x - from.x, next.y - from.y) > Math.hypot(far.x - from.x, far.y - from.y))
          far = next
      }
      trace(c, from, far, 'quill', u, reduced)
    } else if (primary) {
      volley(c, from, hit, u, reduced)
    }
    if (primary && !reduced) star(c, from.x, from.y, 19 * u * (1 - age * 5), '#fff6b0')
  }
  const t = Math.min(1, Math.max(0, (age - (event.radius ? 0.14 : 0.05)) / 0.26))
  if (event.radius && primary && t > 0 && t < 1) {
    const center = v.project(event.to)
    const scale = event.radius * (reduced ? 1 : Math.sqrt(t))
    c.globalAlpha = 1 - t
    oval(
      c,
      center.x,
      center.y,
      scale * (v.vertical ? v.sy : v.sx),
      scale * (v.vertical ? v.sx : v.sy),
      '#ffb22c4a',
    )
    c.lineWidth = Math.max(2, u * 7)
    c.strokeStyle = '#da5521'
    c.stroke()
    c.lineWidth *= 0.52
    c.strokeStyle = '#fff1aa'
    c.stroke()
  }
  c.globalAlpha = 1 - t
  star(c, hit.x, hit.y, Math.max(5, u * 21) * (1 - t * 0.65), '#fffbc1', 5)
  if (!reduced && event.killed) {
    for (let i = 0; i < 6; i++) {
      const a = (TAU * i) / 6 + event.id
      const z = (14 + t * 55) * u
      star(c, hit.x + Math.cos(a) * z, hit.y + Math.sin(a) * z, 9 * u, i % 2 ? '#fff' : '#ffdf55')
    }
  }
  c.restore()
}

function numbers(
  c: Pen,
  layout: Layout,
  art: Pictures,
  hit: Impact,
  taken: Area[],
  reduced: boolean,
  focus: number | null,
) {
  const { event, age, animation } = hit
  const { view: v } = layout
  const leak = event.kind === 'leak'
  const emphatic = leak || focus === event.id
  const size = Math.max(emphatic ? 16 : 13, Math.min(30, (emphatic ? 35 : 26) * v.scale))
  const amount = `−${event.damage}${event.resistance ? '抗' : ''}`
  const width = (amount.length * 0.67 + (leak ? 1.45 : 0.42)) * size
  const gold = `+${ENEMIES[event.enemy].gold}`
  const prizeWidth = size * (gold.length * 0.7 + 1.1)
  const rise = reduced ? 0 : Math.min(1, age * 1.7) * size
  if (animation.view !== v) {
    // 数字升起后只沿原方向移动，转屏才重算，避免随相邻敌人来回跳位。
    const above = hit.y - Math.max(29, v.scale * 78)
    const side = (hit.x > v.width / 2 ? -1 : 1) * Math.max(35, v.scale * 89)
    animation.view = v
    animation.label = reserve(
      taken,
      layout,
      width,
      size * 1.2,
      [
        { x: hit.x, y: above - size },
        { x: hit.x + side, y: above + size },
        { x: hit.x - side, y: above + size },
        { x: hit.x, y: above - size * 2.35 },
      ],
      emphatic,
    )
    animation.coin = event.killed
      ? reserve(taken, layout, prizeWidth, size * 1.2, [
          { x: hit.x, y: hit.y + Math.max(30, v.scale * 60) },
          { x: hit.x + side, y: hit.y },
          { x: hit.x - side, y: hit.y },
        ])
      : undefined
  } else {
    if (animation.label) taken.push({ ...animation.label, w: width, h: size * 1.2 })
    if (animation.coin) taken.push({ ...animation.coin, w: prizeWidth, h: size * 1.2 })
  }
  c.save()
  c.globalAlpha = Math.min(1, (0.83 - age) * 5.5)
  if (animation.label) {
    const { x, y } = animation.label
    const row = Math.max(layout.top + size * 0.6, y - rise)
    const color = leak
      ? '#ff7468'
      : event.resistance
        ? '#ffcb6a'
        : event.kind === 'volt'
          ? '#b4feff'
          : '#fffad7'
    if (leak) drawSprite(c, art, 'heart', x - width * 0.29, row, size * 1.04)
    flag(c, amount, { x: x + (leak ? 0.54 * size : 0), y: row }, size, color, leak ? '#641f1d' : '#432028')
  }
  if (animation.coin) {
    const { x, y } = animation.coin
    drawSprite(c, art, 'coin', x - prizeWidth * 0.28, y - rise * 0.6, size * 1.06)
    flag(c, gold, { x: x + size * 0.51, y: y - rise * 0.6 }, size, '#ffed72')
  }
  c.restore()
}

export function drawImpacts(
  c: Pen,
  layout: Layout,
  art: Pictures,
  hits: Impact[],
  muzzle: Map<number, Point>,
  taken: Area[],
  reduced: boolean,
  focus: number | null,
) {
  for (let i = 0; i < hits.length; i++) strike(c, layout.view, hits, i, muzzle, reduced)
  for (const hit of hits) numbers(c, layout, art, hit, taken, reduced, focus)
}
