import { distance, within } from '../../src/core/path'
import {
  type Battle,
  CHAIN_RANGE,
  ENEMIES,
  type Enemy,
  type EnemyKind,
  GOLD,
  type Grade,
  HEARTS,
  HERO,
  type Mode,
  PATH,
  PIERCE_WIDTH,
  type Point,
  SEED,
  SITES,
  SPLASH,
  TICKS,
  TOWERS,
  type Tower,
  type TowerKind,
  WAVES,
} from './rules'

type Source = TowerKind | 'hero'
const lamp = PATH.at(PATH.length)

export function createBattle(mode: Mode, seed = SEED, hero = false): Battle {
  return {
    phase: 'ready',
    mode,
    seed,
    rng: seed >>> 0,
    tick: 0,
    wave: 0,
    waveTick: 0,
    spawned: 0,
    nextId: 1,
    gold: GOLD,
    hearts: HEARTS,
    hero,
    heroCooldown: 0,
    focusId: null,
    towers: [],
    enemies: [],
    effects: [],
    kills: 0,
    damage: 0,
    heroDamage: 0,
    leaks: [],
  }
}

export function startWave(game: Battle) {
  if (game.phase !== 'ready' || game.wave >= WAVES.length) return false
  game.phase = 'running'
  game.wave++
  game.waveTick = 0
  game.spawned = 0
  game.effects = []
  game.heroCooldown = 0
  for (const tower of game.towers) tower.cooldown = 0
  return true
}

function canEdit(game: Battle) {
  return game.phase === 'ready' || game.phase === 'running'
}

export function build(game: Battle, site: number, kind: TowerKind) {
  if (!canEdit(game) || !SITES[site] || game.towers.some((tower) => tower.site === site)) return false
  const { cost } = TOWERS[kind].ranks[0]
  if (game.gold < cost) return false
  game.gold -= cost
  game.towers.push({ site, kind, grade: 1, cooldown: 0 })
  game.towers.sort((a, b) => a.site - b.site)
  return true
}

export function upgrade(game: Battle, site: number) {
  const tower = game.towers.find((item) => item.site === site)
  if (!canEdit(game) || !tower || tower.grade === 2) return false
  const { cost } = TOWERS[tower.kind].ranks[1]
  if (game.gold < cost) return false
  game.gold -= cost
  tower.grade = 2
  return true
}

export function sellPrice(game: Battle, site: number) {
  const tower = game.towers.find((item) => item.site === site)
  if (!tower) return 0
  const ranks = TOWERS[tower.kind].ranks
  const invested = ranks[0].cost + (tower.grade === 2 ? ranks[1].cost : 0)
  return game.wave === 0 ? invested : Math.floor(invested * 0.75)
}

export function sell(game: Battle, site: number) {
  const price = sellPrice(game, site)
  if (!canEdit(game) || !price) return false
  game.gold += price
  game.towers = game.towers.filter((tower) => tower.site !== site)
  return true
}

function canHit(mode: Mode, source: Source, kind: EnemyKind) {
  return (
    mode === 'classic' ||
    ENEMIES[kind].layer === 'ground' ||
    (source !== 'hero' && TOWERS[source].targets === 'both')
  )
}

function hitProfile(mode: Mode, source: Source, kind: EnemyKind, base: number) {
  if (!canHit(mode, source, kind)) return { canHit: false, base, resistance: 0, damage: 0 }
  const type = source === 'hero' ? 'physical' : TOWERS[source].damageType
  const resistance = mode === 'classic' ? 0 : ENEMIES[kind][type]
  return { canHit: true, base, resistance, damage: Math.round((base * (100 - resistance)) / 100) }
}

/** 只回答目标层和单发伤害。站位是否够得着、剩余生命能扣多少由实战裁决。 */
export function preview(mode: Mode, source: Source, kind: EnemyKind, grade: Grade = 1) {
  const base = source === 'hero' ? HERO.damage : TOWERS[source].ranks[grade - 1].damage
  return hitProfile(mode, source, kind, base)
}

export function coverage(game: Battle, kind: EnemyKind) {
  return game.towers.filter((tower) => canHit(game.mode, tower.kind, kind)).map((tower) => tower.site)
}

export function focus(game: Battle, id: number | null) {
  if (game.phase !== 'running') return false
  if (id !== null && !game.enemies.some((enemy) => enemy.id === id && enemy.hp > 0)) return false
  game.focusId = id === game.focusId ? null : id
  return true
}

function rank(tower: Tower) {
  return TOWERS[tower.kind].ranks[tower.grade - 1]
}

export function focusStatus(game: Battle) {
  const enemy = game.enemies.find((item) => item.id === game.focusId)
  if (!enemy) return 'none'
  let waiting = false
  for (const tower of game.towers) {
    if (!canHit(game.mode, tower.kind, enemy.kind)) continue
    if (within(SITES[tower.site], enemy, rank(tower).range)) return 'active'
    waiting = true
  }
  return waiting ? 'waiting' : 'blocked'
}

/** 每只小兽进场时只取一次速度。两种规则即使击杀顺序不同，同编号仍走同一条路、用同一速度。 */
function spawn(game: Battle, kind: EnemyKind) {
  game.rng = (Math.imul(game.rng, 1664525) + 1013904223) >>> 0
  const variation = ((game.rng >>> 16) % 7) - 3
  const { speed, hp } = ENEMIES[kind]
  game.enemies.push({
    ...PATH.at(0),
    id: game.nextId++,
    kind,
    distance: 0,
    speed: Math.round((speed * (100 + variation)) / 100),
    hp,
  })
}

function chain(primary: Enemy, candidates: Enemy[], count: number) {
  const hits = [primary]
  while (hits.length < count) {
    const last = hits[hits.length - 1]
    let next: Enemy | undefined
    let best = Infinity
    for (const enemy of candidates) {
      if (hits.includes(enemy)) continue
      const gap = distance(last, enemy)
      if (gap <= CHAIN_RANGE && gap < best) {
        next = enemy
        best = gap
      }
    }
    if (!next) break
    hits.push(next)
  }
  return hits
}

function pierce(from: Point, primary: Enemy, candidates: Enemy[], count: number) {
  const length = distance(from, primary)
  if (length === 0) return [primary]
  const dx = (primary.x - from.x) / length
  const dy = (primary.y - from.y) / length
  const line = []
  for (const enemy of candidates) {
    if (enemy === primary) continue
    const x = enemy.x - from.x
    const y = enemy.y - from.y
    const along = x * dx + y * dy
    if (along >= 0 && Math.abs(x * dy - y * dx) <= PIERCE_WIDTH) line.push({ enemy, along })
  }
  line.sort((a, b) => a.along - b.along || a.enemy.id - b.enemy.id)
  return [primary, ...line.slice(0, count - 1).map(({ enemy }) => enemy)]
}

/** 先筛出整次攻击都能命中的小兽。跳电不能借别的目标越过射程，地面炮也不能溅到飞行者。 */
function fire(game: Battle, tower?: Tower) {
  const kind = tower?.kind ?? 'hero'
  const from = tower ? SITES[tower.site] : lamp
  const { range, damage, interval } = tower ? rank(tower) : HERO
  const candidates = game.enemies.filter(
    (enemy) => enemy.hp > 0 && canHit(game.mode, kind, enemy.kind) && within(from, enemy, range),
  )
  if (!candidates.length) return 0
  const primary =
    candidates.find((enemy) => enemy.id === game.focusId) ??
    candidates.reduce((first, next) => (next.distance > first.distance ? next : first))
  const grade = tower?.grade ?? 1
  const radius = kind === 'nut' ? SPLASH[grade - 1] : 0
  let hits = [primary]
  if (kind === 'nut') {
    hits.push(...candidates.filter((enemy) => enemy !== primary && within(primary, enemy, radius)))
  } else if (kind === 'volt') {
    hits = chain(primary, candidates, grade + 2)
  } else if (kind === 'quill') {
    hits = pierce(from, primary, candidates, grade + 2)
  }
  for (const [index, enemy] of hits.entries()) {
    const origin = kind === 'volt' && index > 0 ? hits[index - 1] : from
    const base = kind === 'volt' ? Math.round(damage * 0.75 ** index) : damage
    const profile = hitProfile(game.mode, kind, enemy.kind, base)
    const actual = Math.min(profile.damage, enemy.hp)
    enemy.hp -= actual
    game.damage += actual
    if (!tower) game.heroDamage += actual
    if (enemy.hp === 0) {
      game.kills++
      game.gold += ENEMIES[enemy.kind].gold
    }
    game.effects.push({
      tick: game.tick,
      from: { x: origin.x, y: origin.y },
      to: { x: enemy.x, y: enemy.y },
      kind,
      site: tower?.site ?? -1,
      id: enemy.id,
      enemy: enemy.kind,
      base,
      damage: actual,
      resistance: profile.resistance,
      radius,
      killed: enemy.hp === 0,
    })
  }
  return interval
}

function advance(game: Battle) {
  const alive = []
  for (const enemy of game.enemies) {
    if (enemy.hp === 0) continue
    if (game.hearts === 0) {
      alive.push(enemy)
      continue
    }
    enemy.distance += enemy.speed / TICKS
    PATH.place(enemy, enemy.distance)
    if (enemy.distance < PATH.length) {
      alive.push(enemy)
      continue
    }
    const base = ENEMIES[enemy.kind].leak
    const damage = Math.min(game.hearts, base)
    game.hearts -= damage
    game.leaks.push(enemy.kind)
    game.effects.push({
      tick: game.tick,
      from: lamp,
      to: lamp,
      kind: 'leak',
      site: -1,
      id: enemy.id,
      enemy: enemy.kind,
      base,
      damage,
      resistance: 0,
      radius: 0,
      killed: false,
    })
    if (game.hearts === 0) game.phase = 'lost'
  }
  game.enemies = alive
  if (!alive.some((enemy) => enemy.id === game.focusId)) game.focusId = null
}

/** 一步内先出怪，再按木台编号齐射、英雄补射，最后让活敌移动和越线。布阵、波间与结算不走时。 */
export function step(game: Battle) {
  if (game.phase !== 'running') return false
  game.tick++
  game.effects = game.effects.filter((effect) => game.tick - effect.tick < TICKS)
  const wave = WAVES[game.wave - 1]
  while (wave[game.spawned]?.at === game.waveTick) spawn(game, wave[game.spawned++].kind)
  game.waveTick++
  for (const tower of game.towers) {
    if (tower.cooldown > 0) tower.cooldown--
    if (tower.cooldown === 0) tower.cooldown = fire(game, tower)
  }
  if (game.hero) {
    if (game.heroCooldown > 0) game.heroCooldown--
    if (game.heroCooldown === 0) game.heroCooldown = fire(game)
  }
  advance(game)
  if (game.hearts > 0 && game.spawned === wave.length && !game.enemies.length) {
    game.phase = game.wave === WAVES.length ? 'won' : 'ready'
  }
  return true
}
