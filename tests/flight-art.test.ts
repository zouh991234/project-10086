import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import type { Enemy, EnemyKind, Point, TowerKind } from '../src/core/types'
import { enemyAnchor } from '../src/rendering/actors'
import { frames, type Pictures } from '../src/rendering/atlas'
import { drawResistance } from '../src/rendering/attack-art'
import { Board } from '../src/rendering/board'
import { Effects } from '../src/rendering/effects'
import { pickTarget } from '../src/rendering/hit'
import type { Pen } from '../src/rendering/paint'
import { muzzle, towerPose } from '../src/rendering/tower-pose'
import { Viewport } from '../src/rendering/viewport'

const idle = { site: null, kind: null, lighting: false }
const image = { width: 1254 } as HTMLImageElement
const art: Pictures = { actors: image, branches: image, relays: image, visitors: image, wings: image }
const wide = new Viewport(1366, 768)
const tall = new Viewport(320, 568)

function wave(kind: EnemyKind, tower: TowerKind, count = 1, affinities = true) {
  const game = new Battle({
    ...LEVELS[5],
    affinities,
    paths: [
      [
        { x: 554, y: 413 },
        { x: 1222, y: 413 },
      ],
    ],
    sites: [{ x: 612, y: 568 }],
    waves: [{ title: '飞行姿态', groups: [{ kind, count, at: 0, gap: 2, path: 0 }] }],
  })
  expect(game.command({ op: 'build', kind: tower, site: 0 }).ok).toBe(true)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  game.step()
  const enemy = game.enemies[0]
  expect(game.command({ op: 'focus', target: { type: 'enemy', id: enemy.id } }).ok).toBe(true)
  return { game, enemy }
}

// 从画布指令读取裁片、支点和电弧，避免只比较渲染器内部的坐标计算。
function capture() {
  const sprites: (Point & { sx: number; sy: number })[] = []
  const lines: Point[][] = []
  const strokes: string[] = []
  const stack: Point[] = []
  let path: Point[] = []
  let pivot = { x: 0, y: 0 }
  const pen = {
    strokeStyle: '',
    save() {
      stack.push(pivot)
    },
    restore() {
      const restored = stack.pop()
      if (!restored) throw new Error('画布重复恢复坐标')
      pivot = restored
    },
    scale() {},
    rotate() {},
    translate(x: number, y: number) {
      pivot = { x, y }
    },
    drawImage(_source: unknown, sx: number, sy: number) {
      sprites.push({ ...pivot, sx, sy })
    },
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      path.push({ x, y })
    },
    lineTo(x: number, y: number) {
      path.push({ x, y })
    },
    closePath() {},
    arc() {},
    ellipse() {},
    quadraticCurveTo() {},
    roundRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    fill() {},
    stroke() {
      strokes.push(this.strokeStyle)
      lines.push(path)
    },
  }
  return { c: pen as unknown as Pen, sprites, strokes, lines }
}

test.each(['medic', 'moth'] as const)('%s 横竖屏内插时，飞行支点、点名与点击命中使用同一重心', (kind) => {
  const { game, enemy } = wave(kind, 'pod')
  const original = structuredClone(enemy)
  const board = new Board(game.level, art)
  for (const v of [wide, tall, new Viewport(844, 390)]) {
    for (const fraction of [0, 0.35, 1]) {
      const point = board.position(v, enemy, fraction)
      const { x, y } = enemyAnchor(enemy, game.tick, point, v.scale)
      const { c, sprites } = capture()
      const layout = board.draw(c, v, game, idle, 870, 0, fraction)
      expect(sprites.at(-1)).toMatchObject({ x, y })
      expect(pickTarget(game, board, v, { x, y }, idle, fraction).enemy).toBe(enemy.id)
      const bar = layout.bars[0]
      expect(bar.enemy).toBe(enemy)
      expect(bar.y + bar.height < y - 11 || bar.y > y + 11).toBe(true)
    }
  }
  expect(enemy).toEqual(original)
})

test('古树末波露珠医与玻璃螯重叠时，能从蛾王切到侧脸，再从外露的螯和薄翼来回切换', () => {
  const level = LEVELS[9]
  // 只取第十波，保留三条路线的原始编队。第 199 步，横屏露珠医的右眼比身体重心更靠近玻璃螯。
  const game = new Battle({ ...level, waves: [level.waves[9]] })
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  for (let i = 0; i < 199; i++) game.step()
  const medic = game.enemies.find((e) => e.kind === 'medic')
  const boss = game.enemies.find((e) => e.kind === 'moth')
  const crab = game.enemies.find((e) => e.kind === 'crab' && e.id === (medic?.id ?? 0) + 1)
  if (!medic || !crab || !boss) throw new Error('末波缺少重叠的露珠医、玻璃螯或蛾王')
  const board = new Board(game.level, art)
  for (const v of [wide, tall, new Viewport(844, 390)]) {
    const center = (e: Enemy) => enemyAnchor(e, game.tick, board.position(v, e), v.scale)
    const side = center(crab).x > center(medic).x ? 1 : -1
    const aim = (enemy: Enemy, dx = 0, dy = 0) => {
      const p = center(enemy)
      const hit = pickTarget(game, board, v, { x: p.x + dx * v.scale, y: p.y + dy * v.scale }, idle, 1)
      expect(hit.enemy).toBe(enemy.id)
      expect(game.command({ op: 'focus', target: { type: 'enemy', id: hit.enemy } }).ok).toBe(true)
    }
    aim(boss)
    aim(medic, board.position(v, medic).direction < 0 ? -14 : 14, -4)
    aim(crab, 25 * side, 7)
    aim(medic, -26 * side, -18)
    aim(boss)
    aim(crab)
    expect(game.command({ op: 'focus', target: null }).ok).toBe(true)
  }
})

test('缺动作图仍展翅，低动态定格，旧局不出现飞行、物抗或魔抗提示', () => {
  const { game } = wave('medic', 'quill')
  const frame = (time: number, pictures: Pictures, battle = game) => {
    const { c, strokes, sprites } = capture()
    new Board(battle.level, pictures).draw(c, tall, battle, idle, time)
    return { strokes, sx: sprites.at(-1)?.sx }
  }
  expect(frame(0, art).sx).toBe(frames.medic2[1])
  expect(frame(135, art).sx).not.toBe(frame(340, art).sx)
  const fallback = frame(0, { actors: image, branches: image, visitors: image })
  expect(fallback.sx).toBe(frames.medic[1])
  expect(fallback.strokes).toContain('#164758')
  expect(fallback.strokes).toContain('#ffdc51')
  const old = wave('medic', 'quill', 1, false)
  old.enemy.resistedAt = old.enemy.hitAt = old.game.tick
  old.enemy.resistedType = 'magic'
  const classic = frame(0, art, old.game)
  expect(classic.strokes).not.toContain('#164758')
  expect(classic.strokes).not.toContain('#402158')
  expect(classic.strokes).toContain('#c2381c')
})

test.each([
  ['medic', 'volt', 'magic', '#402158'],
  ['moth', 'pod', 'physical', '#662e18'],
] as const)('%s 仅在实际减伤后短暂显示对应盾形', (kind, tower, type, edge) => {
  const { game, enemy } = wave(kind, tower)
  const shield = (tick: number, quiet: boolean) => {
    const { c, strokes } = capture()
    drawResistance(c, enemy, { x: 75, y: 125 }, 39, tick, quiet)
    return strokes
  }
  expect(shield(game.tick, false)).toEqual([])
  while (game.tick < 30 && enemy.resistedAt === undefined) game.step()
  expect(enemy.resistedType).toBe(type)
  expect(shield(game.tick, true)).toContain(edge)
  expect(shield(game.tick, false)).toContain(edge)
  expect(shield(game.tick + 9, false)).toEqual([])
  enemy.hitAt = game.tick + 1
  expect(shield(enemy.hitAt, false)).toEqual([])
})

test('电弧从塔尖出发，逐跳经过原来的空中目标，低动态保留命中但不绕折', () => {
  const { game } = wave('medic', 'volt', 2)
  while (game.tick < 25 && !game.stats.hits) game.step()
  const arcs = game.drain().filter((e) => e.type === 'arc')
  expect(arcs).toHaveLength(2)
  const board = new Board(game.level, art)
  const effects = new Effects()
  for (const arc of arcs) effects.receive(arc, 0, game)
  for (const v of [wide, tall]) {
    const layout = board.draw(capture().c, v, game, idle, 0)
    const { c, lines } = capture()
    effects.draw(c, v, {}, 0, true, { x: 0, y: 0 }, layout, game)
    const t = game.towers[0]
    const pose = towerPose(v, t, t.kind, t.grade, t.aim, game.tick - t.lastShot)
    let start = muzzle(pose, t.kind, t.grade, t.lastShot)
    for (const [i, arc] of arcs.entries()) {
      const target = game.enemies.find((e) => e.id === arc.enemyId)
      if (!target) throw new Error('缺少电弧击中的露珠医')
      const { x, y } = enemyAnchor(target, game.tick, board.position(v, target), v.scale)
      expect(lines[i * 2]).toEqual([start, { x, y }])
      start = { x, y }
    }
  }
})
