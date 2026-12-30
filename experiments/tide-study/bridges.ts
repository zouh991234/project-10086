import { Path, within } from '../../src/core/path'
import type { Point } from '../../src/core/types'
import { oval, type Pen, star } from '../../src/rendering/paint'

type Cut = [Point, Point]

function between(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

// 用前后两块板的走向决定横切面。弯道内缘收窄、外缘张开，仍沿模拟折线行走。
function cut(path: Path, at: number, radius: number): Cut {
  const span = Math.min(49, at, path.length - at)
  const a = path.at(at - 49)
  const b = path.at(at + 49)
  const angle = Math.atan2(b.y - a.y, b.x - a.x)
  const center = path.at(at)
  for (const step of [-0.85, -0.43, 0.43, 0.85]) {
    const p = path.at(at + span * step)
    center.x += p.x
    center.y += p.y
  }
  const x = center.x / 5
  const y = center.y / 5
  const dx = radius * Math.sin(angle)
  const dy = radius * Math.cos(angle)
  return [
    { x: x + dx, y: y - dy },
    { x: x - dx, y: y + dy },
  ]
}

function line(c: Pen, color: string, width: number) {
  c.lineWidth = width
  c.strokeStyle = color
  c.stroke()
}

function bow(c: Pen, a: Point, b: Point, drop: number) {
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + drop, b.x, b.y)
}

// 竖屏旋转海图时，桩身、下垂的缆绳和塔脚仍与正立的塔身同向。
function upright(c: Pen) {
  const { a, b, c: cross, d, e, f } = c.getTransform()
  const size = Math.sqrt(a * d - b * cross)
  c.setTransform(size, 0, 0, size, e, f)
  return ({ x, y }: Point) => ({ x: (a * x + cross * y) / size, y: (b * x + d * y) / size })
}

function rope(c: Pen, start: Point, end: Point, closed = false) {
  c.save()
  const project = upright(c)
  const a = project(start)
  const b = project(end)
  c.translate(0, -13)
  bow(c, a, b, 25)
  line(c, '#663924', 8)
  line(c, '#d58a46', 5)
  c.translate(0, -1.4)
  bow(c, a, b, 25)
  line(c, '#ffe6a2', 2.3)
  if (closed) {
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + 13)
    c.rotate(Math.atan2(b.y - a.y, b.x - a.x) + Math.PI)
    c.beginPath()
    c.moveTo(-15, 0)
    c.lineTo(15, 0)
    c.lineTo(1, 23)
    c.closePath()
    line(c, '#7a3c24', 4)
    c.fillStyle = '#fa5845'
    c.fill()
    bow(c, { x: -8, y: 6 }, { x: 8, y: 6 }, 0)
    line(c, '#fff5cd', 5)
  }
  c.restore()
}

// 栈桥边的系缆桩。横在闸口的两根带珊瑚红漆，浮台下的桩只露出吃水线。
function post(c: Pen, p: Point, gate = false) {
  c.save()
  const q = upright(c)(p)
  c.translate(q.x, q.y)
  const r = gate ? 14 : 11
  const h = gate ? 25 : 18
  oval(c, 3, 10, r + 6, 7, '#053f4e57')
  const wood = c.createLinearGradient(-r, 0, r, 0)
  wood.addColorStop(0, '#b06437')
  wood.addColorStop(0.25, '#f19a4f')
  wood.addColorStop(0.65, '#9e482a')
  wood.addColorStop(1, '#6a3620')
  c.beginPath()
  c.moveTo(-r, -h)
  c.lineTo(-r, 5)
  c.bezierCurveTo(-r, 14, r, 14, r, 5)
  c.lineTo(r, -h)
  c.fillStyle = wood
  c.fill()
  line(c, '#562e20', 3)
  if (gate) {
    bow(c, { x: -r + 1, y: -18 }, { x: r - 1, y: -18 }, 9)
    line(c, '#ff6445', 9)
  }
  for (const y of [-8, -3]) {
    bow(c, { x: -r, y }, { x: r, y: y - 2 }, 8)
    line(c, '#8b492c', 7)
    line(c, '#ffdc91', 4.5)
  }
  oval(c, 0, -h, r + 1.6, r * 0.68, '#62341f')
  oval(c, 0, -h, r - 1.4, r * 0.51, '#ffde93')
  oval(c, 1, -h + 0.5, r * 0.56, r * 0.32, '#c16f34')
  oval(c, 0, -h, r * 0.38, r * 0.2, '#ffbd66')
  c.restore()
}

function plank(c: Pen, a: Cut, b: Cut, i: number, up: boolean) {
  // 局部坐标 u 沿行进方向，v 沿木纹。钉帽和结疤随扇形板一起转弯。
  const at = (u: number, v: number) => between(between(a[0], b[0], u), between(a[1], b[1], u), v)
  const corners = [at(0.035, 0), at(0.96, 0), at(0.96, 1), at(0.035, 1)]
  c.beginPath()
  const start = at(0.5, 0)
  c.moveTo(start.x, start.y)
  for (let j = 1; j <= 4; j++) {
    const p = corners[j % 4]
    const next = corners[(j + 1) % 4]
    c.arcTo(p.x, p.y, next.x, next.y, 4.5)
  }
  c.closePath()
  if (!up) {
    c.fillStyle = '#177e835b'
    c.fill()
    bow(c, at(0.16, 0.09), at(0.16, 0.91), 0)
    line(c, '#d9ffc935', 3)
    return
  }
  const end = at(0.5, 1)
  const face = c.createLinearGradient(start.x, start.y, end.x, end.y)
  face.addColorStop(0, '#ffe3a2')
  face.addColorStop(0.05, '#ecaa56')
  face.addColorStop(0.19, '#ffd98a')
  face.addColorStop(0.54, ['#f5b667', '#ffc678', '#ffcd84', '#f8be71', '#ffd78f'][i % 5])
  face.addColorStop(0.88, '#e7984a')
  face.addColorStop(1, '#c47638')
  c.fillStyle = face
  c.fill()
  bow(c, at(0.19, 0.022), at(0.79, 0.022), 0)
  line(c, '#fff6bfcc', 2.5)
  bow(c, at(0.12, 0.06), at(0.12, 0.88), 0)
  line(c, '#fff4baaa', 2.6)
  const drift = Math.sin(i * 13.4)
  for (const u of [0.3, 0.66, 0.83]) {
    const from = at(u, 0.19 + 0.18 * Math.cos(i + u * 7))
    const to = at(u + 0.04 * drift, 0.72 + 0.21 * Math.sin(i * 3 + u * 8))
    const k = at(u + drift * 0.16, 0.41)
    c.beginPath()
    c.moveTo(from.x, from.y)
    c.quadraticCurveTo(k.x, k.y, to.x, to.y)
    line(c, u === 0.66 ? '#ffefa06b' : '#b5512338', 1.8)
  }
  if (i % 4 === 1) {
    const knot = at(0.4, 0.5 + drift * 0.22)
    c.save()
    c.translate(knot.x, knot.y)
    c.rotate(Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x))
    oval(c, 0, 0, 9, 3.7, '#bd5b2b66')
    oval(c, 1, 0, 5, 1.8, '#ffd38b')
    c.restore()
  }
  if (i % 3 === 2) {
    const side = i % 2
    const reach = side ? -1 : 1
    const foot = at(0.73, side)
    const split = at(0.68, side + reach * 0.078)
    const tip = at(0.74, side + reach * (0.145 + drift * 0.04))
    c.beginPath()
    c.moveTo(foot.x, foot.y)
    c.lineTo(split.x, split.y)
    c.lineTo(tip.x, tip.y)
    line(c, '#983d2173', 1.7)
  }
  for (const v of [0.105, 0.895]) {
    const { x, y } = at(0.5 + drift * (v - 0.5) * 0.15, v)
    oval(c, x, y + 0.8, 2.9, 2.6, '#8a4326')
    oval(c, x - 0.5, y - 0.3, 1.8, 1.5, '#fce292')
  }
}

function deck(c: Pen, cuts: Cut[], up: boolean) {
  if (up) {
    c.save()
    const project = upright(c)
    const edge = [...cuts.map(([p]) => p), ...cuts.map(([, p]) => p).reverse()].map(project)
    for (const [x, y, color, rim] of [
      [7, 20, '#07526154', 11],
      [3, 11, '#60321f', 5],
      [2, 8, '#a5542b', 4],
      [0, 0, '#86421f', 3],
    ] as const) {
      c.beginPath()
      for (const p of edge) c.lineTo(p.x + x, p.y + y)
      c.closePath()
      c.fillStyle = color
      c.fill()
      line(c, color, rim)
    }
    c.restore()
  }
  for (let i = 1; i < cuts.length; i++) plank(c, cuts[i - 1], cuts[i], i, up)
}

function boardwalk(c: Pen, path: Path, up: boolean, sites: Point[]) {
  const trim = up ? 32 : 143
  const length = path.length - trim * 2
  const count = Math.round(length / 35)
  const cuts = Array.from({ length: count + 1 }, (_, i) =>
    cut(path, trim + (length * i) / count, 46 + 2.5 * Math.sin(i * 2.3)),
  )
  deck(c, cuts, up)
  if (!up) {
    for (const end of [false, true]) {
      const lip = [32, 66, 100, 128].map((s) => cut(path, end ? path.length - s : s, 46))
      deck(c, end ? lip.reverse() : lip, true)
    }
  }
  const bays = Math.round((path.length - 240) / 185)
  const pairs = Array.from({ length: bays + 1 }, (_, i) =>
    cut(path, 120 + ((path.length - 240) * i) / bays, 48),
  )
  const hidden = (p: Point) => sites.some((site) => within(p, site, 72))
  if (up) {
    for (let i = 1; i < bays; i++) {
      if (i % 3 === 0) continue
      const side = i % 2
      const from = pairs[i - 1][side]
      const to = pairs[i][side]
      if (!hidden(from) && !hidden(to)) rope(c, from, to)
    }
  } else {
    rope(c, pairs[0][0], pairs[0][1], true)
  }
  for (const [i, pair] of pairs.entries()) {
    if (up || !i || i === bays) {
      for (const p of pair) if (!hidden(p)) post(c, p, i === 0)
    } else {
      c.save()
      const p = upright(c)(pair[i % 2])
      oval(c, p.x, p.y, 16, 7, '#b9fff37f')
      oval(c, p.x, p.y - 3, 11, 8, '#286567b3')
      oval(c, p.x, p.y - 5, 9, 5, '#ffe29bbd')
      oval(c, p.x, p.y - 5, 5, 2.5, '#9e71377c')
      c.restore()
    }
  }
}

// 入口和汇口各一座扩宽的码头，遮住两道弯桥与滩路的接缝。
function landing(c: Pen, dock: Point, shore: Point) {
  const direction = Math.sign(shore.x - dock.x)
  const cuts: Cut[] = []
  const length = Math.abs(shore.x - dock.x)
  const n = Math.round((length + 90) / 35)
  for (let i = 0; i <= n; i++) {
    const s = -67 + (i / n) * (length + 90)
    const x = dock.x + s * direction
    const width = 48 + Math.max(0, 26 - 0.39 * Math.max(0, Math.abs(s) - 34))
    cuts.push([
      { x, y: dock.y - width },
      { x, y: dock.y + width },
    ])
  }
  deck(c, direction < 0 ? cuts.reverse() : cuts, true)
  for (const side of [-1, 1]) {
    const a = { x: dock.x + direction * 90, y: dock.y + side * 52 }
    const b = { x: shore.x, y: dock.y + side * 48 }
    rope(c, a, b)
    post(c, a)
    post(c, b)
  }
}

function sandbar(c: Pen, path: Path, dry: boolean) {
  // 涨潮时让几处沙脊隐约透过水面，落潮后才连成可以通行的滩路。
  if (!dry) {
    for (const [at, drift, width] of [
      [0.29, -8, 138],
      [0.51, 9, 164],
      [0.73, 1, 126],
    ]) {
      const p = path.at(path.length * at)
      c.save()
      c.translate(p.x, p.y + drift)
      c.scale(width, 58)
      const bank = c.createRadialGradient(0, 0, 0, 0, 0, 1)
      bank.addColorStop(0, '#fff8aa50')
      bank.addColorStop(0.66, '#e9ffbb31')
      bank.addColorStop(1, '#ddffd000')
      oval(c, 0, 0, 1, 1, bank)
      c.restore()
    }
    return
  }
  const margin = 30
  const shore: Point[] = []
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 54; i++) {
      const k = side === -1 ? i : 54 - i
      const p = path.at(margin + ((path.length - margin * 2) * k) / 54)
      const width = 43 + 5 * Math.cos(k * 0.45 + side) + 4 * Math.sin(k * 2.3 + side)
      shore.push({ x: p.x, y: p.y + side * width })
    }
  }
  const edge = (extra: number, depth: number, color: string) => {
    c.beginPath()
    for (const [i, p] of shore.entries()) {
      const next = shore[(i + 1) % shore.length]
      const offset = (i < shore.length / 2 ? -extra : extra) + depth
      c.quadraticCurveTo(p.x, p.y + offset, (p.x + next.x) / 2, (p.y + next.y) / 2 + offset)
    }
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  edge(15, 2, '#b5ffef42')
  edge(7, 1, '#e2fff3')
  edge(3, 2, '#df9b55')
  edge(1, 0, '#ffd586')
  edge(-5, -3, '#ffe6a0')
  for (let i = 0; i < 74; i++) {
    const p = path.at(86 + ((path.length - 172) * i) / 74)
    const y = p.y + 33 * Math.cos(i * 17.3)
    oval(c, p.x, y, 2 + (i % 4), 1.9, i % 3 ? '#cd764242' : '#fffbda')
  }
  for (const i of [0.22, 0.51, 0.8]) {
    const p = path.at(path.length * i)
    for (const j of [-1, 0, 1]) {
      const x = p.x + j * 24
      const y = p.y + (j ? -7 : 7)
      oval(c, x, y, 6.2, 5, '#bd6c3d85')
      for (const toe of [-1, 0, 1]) oval(c, x + 8 - Math.abs(toe), y + toe * 5, 2.6, 2.1, '#b8673685')
    }
  }
  for (const [at, side] of [
    [0.17, -1],
    [0.42, 1],
    [0.74, -1],
  ]) {
    const p = path.at(path.length * at)
    c.save()
    c.translate(p.x, p.y + side * 30)
    c.rotate(at * 8)
    oval(c, 0, -1, 11, 7, '#cd784b98')
    for (let n = -2; n <= 2; n++) {
      c.save()
      c.rotate(n * 0.48)
      oval(c, 0, -4, 3.7, 7.8, '#d77845')
      oval(c, 0, -4, 2.8, 6.8, n % 2 ? '#ffb393' : '#fff3d0')
      c.restore()
    }
    c.restore()
  }
}

function footing(c: Pen, { x, y }: Point) {
  oval(c, x + 4, y + 37, 69, 23, '#09607142')
  oval(c, x, y + 37, 58, 18, '#16566b6b')
  bow(c, { x: x - 51, y: y + 44 }, { x: x + 49, y: y + 46 }, 27)
  line(c, '#c8fff1b8', 4)
  for (const dx of [-37, 37, 0]) post(c, { x: x + dx, y: y + (dx ? 31 : 40) })
}

// 试航关的所有路线只在岔口和汇口之间分开。缓存路程，不把共享首尾重复算进每一座桥。
const branches = new WeakMap<Point[][], Path[]>()
function spans(paths: Point[][]) {
  let pathsAtSea = branches.get(paths)
  if (!pathsAtSea) {
    pathsAtSea = paths.map((points) => new Path(points.slice(1, -1)))
    branches.set(paths, pathsAtSea)
  }
  return pathsAtSea
}

export function drawBridges(
  c: CanvasRenderingContext2D,
  paths: Point[][],
  sites: Point[],
  active: number[],
): void {
  c.save()
  c.lineJoin = c.lineCap = 'round'
  const [short, long, shoal] = spans(paths)
  sandbar(c, shoal, active.includes(2))
  boardwalk(c, short, active.includes(0), sites)
  boardwalk(c, long, active.includes(1), sites)
  const trunk = paths[0]
  landing(c, trunk[1], trunk[0])
  landing(c, trunk[trunk.length - 2], trunk[trunk.length - 1])
  const project = upright(c)
  for (const site of sites) footing(c, project(site))
  c.restore()
}

// 折成信封尾翼的指向标。低动态和暂停时也能读出小兽往哪边走。
// 按每条支路的路程比例布置，避开岔口的缆绳和转屏后的塔冠。
const wingStops = [
  [0.115, 0.32, 0.5, 0.685, 0.87],
  [0.1, 0.284, 0.415, 0.598, 0.729, 0.838],
  [0.12, 0.37, 0.62, 0.87],
]

function wing(c: Pen, p: Point, next: Point) {
  c.save()
  c.translate(p.x, p.y)
  c.rotate(Math.atan2(next.y - p.y, next.x - p.x))
  c.beginPath()
  c.moveTo(-13, -15)
  c.lineTo(16, 0)
  c.lineTo(-13, 15)
  c.lineTo(-6, 0)
  c.closePath()
  line(c, '#9a5028c9', 6)
  c.fillStyle = '#fffde2'
  c.fill()
  c.beginPath()
  c.moveTo(-6, 0)
  c.lineTo(16, 0)
  c.lineTo(-13, 15)
  c.fillStyle = '#ffe383'
  c.fill()
  c.restore()
}

export function drawTide(
  c: CanvasRenderingContext2D,
  paths: Point[][],
  active: number[],
  time: number,
  reduced: boolean,
): void {
  c.save()
  c.lineJoin = c.lineCap = 'round'
  const t = reduced ? 0 : time / 1000
  const pathsAtSea = spans(paths)
  for (const index of active) {
    const path = pathsAtSea[index]
    for (const [i, stop] of wingStops[index].entries()) {
      const phase = reduced ? 0 : t * 2.6 - i * 0.85
      const s = path.length * stop + 4 * Math.sin(phase)
      c.globalAlpha = 0.89 + 0.11 * Math.cos(phase)
      wing(c, path.at(s - 4), path.at(s + 14))
    }
  }
  c.globalAlpha = 1
  const project = upright(c)
  for (const [index, path] of pathsAtSea.entries()) {
    const dry = active.includes(index)
    if (dry && index !== 2) continue
    const count = index === 2 ? 5 : 9
    for (let i = 0; i < count; i++) {
      const phase = t * 1.4 + i * 7.3 + index
      const s = 178 + ((path.length - 356) * i) / (count - 1) + 17 * Math.sin(i * 9.1)
      const source = path.at(s)
      if (dry) source.y += i % 2 ? 55 : -55
      const p = project(source)
      const x = p.x + 12 * Math.sin(phase)
      const y = p.y + (dry ? 0 : 19 * Math.cos(i * 7.9)) + 3 * Math.cos(phase)
      const r = 16 + 8 * Math.cos(phase)
      bow(c, { x: x - r, y }, { x: x + r, y: y - 2 }, 7)
      line(c, '#dcfff69c', 3.5)
      oval(c, x + r + 8, y - 3, 3, 2, '#dcfff6bc')
      if (i % 3 === 0) star(c, x - 9, y - 11, 5 + 3 * Math.sin(phase), '#fffde0cd')
    }
  }
  c.restore()
}
