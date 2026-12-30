import meadow from '../../data/levels/01-meadow.json'
import { Path } from '../../src/core/path'
import type { Point } from '../../src/core/types'

export type { Point }
export type Mode = 'classic' | 'affinity'
export type TowerKind = 'pod' | 'nut' | 'volt' | 'quill'
export type EnemyKind = 'puff' | 'turtle' | 'medic' | 'moth'
export type Grade = 1 | 2
export type Layer = 'ground' | 'air'
export type DamageType = 'physical' | 'magic'

export interface Rank {
  cost: number
  damage: number
  range: number
  interval: number
}

export interface TowerSpec {
  name: string
  damageType: DamageType
  targets: 'ground' | 'both'
  ranks: [Rank, Rank]
}

export interface EnemySpec {
  name: string
  layer: Layer
  physical: number
  magic: number
  hp: number
  speed: number
  gold: number
  leak: number
}

export interface Tower {
  site: number
  kind: TowerKind
  grade: Grade
  cooldown: number
}

export interface Enemy extends Point {
  id: number
  kind: EnemyKind
  distance: number
  speed: number
  hp: number
}

export interface Effect {
  tick: number
  from: Point
  to: Point
  kind: TowerKind | 'hero' | 'leak'
  site: number
  id: number
  enemy: EnemyKind
  base: number
  damage: number
  resistance: number
  radius: number
  killed: boolean
}

export interface Battle {
  phase: 'ready' | 'running' | 'won' | 'lost'
  mode: Mode
  seed: number
  rng: number
  tick: number
  wave: number
  waveTick: number
  spawned: number
  nextId: number
  gold: number
  hearts: number
  hero: boolean
  heroCooldown: number
  focusId: number | null
  towers: Tower[]
  enemies: Enemy[]
  effects: Effect[]
  kills: number
  damage: number
  heroDamage: number
  leaks: EnemyKind[]
}

export interface Spawn {
  kind: EnemyKind
  at: number
}

export const PATH = new Path(meadow.paths[0])
export const SITES: Point[] = meadow.sites.slice(0, 6)
export const TICKS = 30
export const SEED = 10086
export const GOLD = 300
export const HEARTS = 5
export const HERO = { range: 235, damage: 18, interval: 30 }
export const SPLASH = [92, 108] as const
export const CHAIN_RANGE = 170
export const PIERCE_WIDTH = 28

export const TOWERS: Record<TowerKind, TowerSpec> = {
  pod: {
    name: '豆荚连射',
    damageType: 'physical',
    targets: 'both',
    ranks: [
      { cost: 100, damage: 16, range: 245, interval: 12 },
      { cost: 90, damage: 25, range: 260, interval: 11 },
    ],
  },
  nut: {
    name: '爆栗炮',
    damageType: 'physical',
    targets: 'ground',
    ranks: [
      { cost: 100, damage: 42, range: 250, interval: 36 },
      { cost: 90, damage: 68, range: 265, interval: 33 },
    ],
  },
  volt: {
    name: '电萤枝',
    damageType: 'magic',
    targets: 'both',
    ranks: [
      { cost: 100, damage: 32, range: 230, interval: 26 },
      { cost: 90, damage: 50, range: 245, interval: 24 },
    ],
  },
  quill: {
    name: '棘羽矢',
    damageType: 'physical',
    targets: 'ground',
    ranks: [
      { cost: 100, damage: 30, range: 280, interval: 29 },
      { cost: 90, damage: 47, range: 300, interval: 26 },
    ],
  },
}

export const ENEMIES: Record<EnemyKind, EnemySpec> = {
  puff: { name: '紫绒球', layer: 'ground', physical: 0, magic: 0, hp: 65, speed: 148, gold: 7, leak: 1 },
  turtle: {
    name: '岩甲龟',
    layer: 'ground',
    physical: 50,
    magic: 0,
    hp: 160,
    speed: 96,
    gold: 12,
    leak: 2,
  },
  medic: { name: '露珠医', layer: 'air', physical: 0, magic: 75, hp: 95, speed: 150, gold: 9, leak: 1 },
  moth: { name: '月纹蛾', layer: 'air', physical: 35, magic: 0, hp: 96, speed: 156, gold: 11, leak: 2 },
}

export const WAVES: Spawn[][] = [
  [
    { kind: 'puff', at: 0 },
    { kind: 'puff', at: 15 },
    { kind: 'puff', at: 30 },
    { kind: 'turtle', at: 60 },
    { kind: 'puff', at: 85 },
    { kind: 'puff', at: 100 },
  ],
  [
    { kind: 'turtle', at: 0 },
    { kind: 'medic', at: 22 },
    { kind: 'puff', at: 35 },
    { kind: 'medic', at: 50 },
    { kind: 'turtle', at: 88 },
    { kind: 'medic', at: 112 },
    { kind: 'puff', at: 125 },
    { kind: 'medic', at: 140 },
  ],
  [
    { kind: 'turtle', at: 0 },
    { kind: 'puff', at: 12 },
    { kind: 'medic', at: 34 },
    { kind: 'moth', at: 48 },
    { kind: 'turtle', at: 70 },
    { kind: 'puff', at: 82 },
    { kind: 'medic', at: 104 },
    { kind: 'moth', at: 118 },
    { kind: 'turtle', at: 140 },
    { kind: 'puff', at: 152 },
    { kind: 'medic', at: 174 },
    { kind: 'moth', at: 188 },
  ],
]
