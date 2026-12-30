import type { HeroCommand, HeroState } from './hero'

export const HZ = 30
export const WORLD = { width: 1672, height: 941 } as const
export const LIGHT = { reach: 410, ticks: 6 * HZ, limit: 3 } as const

export type Point = { x: number; y: number }
export const TOWER_IDS = ['pod', 'nut', 'bell', 'quill', 'volt', 'wax', 'fan', 'prism'] as const
export const ENEMY_IDS = [
  'puff',
  'fox',
  'turtle',
  'crown',
  'snail',
  'seed',
  'spore',
  'bud',
  'medic',
  'crab',
  'mole',
  'moth',
] as const
export type TowerKind = (typeof TOWER_IDS)[number]
export type EnemyKind = (typeof ENEMY_IDS)[number]
export type BattleRules = 'current' | 'classic' | '0.4.0'
export type DamageType = 'physical' | 'magic'

export function isBoss(kind: EnemyKind) {
  return kind === 'crown' || kind === 'moth'
}
export type Grade = 1 | 2 | 3
export type Phase = 'ready' | 'active' | 'break' | 'won' | 'lost'
export interface Rank {
  cost: number
  damage: number
  range: number
  interval: number
  radius: number
  slow: number
  pierce?: number
  chain?: number
  burn?: number
  boost?: number
  relay?: number
}
export interface TowerSpec {
  name: string
  role: string
  speed: number
  ranks: Rank[]
}
export interface EnemySpec {
  name: string
  trait: string
  hp: number
  speed: number
  gold: number
  leak: number
  size: number
  armor?: number
  shield?: number
  heal?: number
}
export interface Group {
  kind: EnemyKind
  count: number
  at: number
  gap: number
  path: number
}
export interface Wave {
  title: string
  groups: Group[]
}
export interface Site extends Point {
  crystal?: { hp: number; gold: number }
}
export interface Level {
  id: string
  /** 正式第一章新局启用。旧关和独立试验保留当时的命中规则。 */
  affinities?: boolean
  name: string
  theme: string
  map: string
  objective: string
  difficulty: number
  gold: number
  hearts: number
  hpScale: number
  breakTicks: number
  paths: Point[][]
  sites: Site[]
  available: TowerKind[]
  waves: Wave[]
}
export interface Tower extends Point {
  site: number
  kind: TowerKind
  grade: Grade
  spent: number
  cooldown: number
  litUntil: number
  lastShot: number
  aim: Point | null
  born: number
}
export interface Enemy extends Point {
  id: number
  kind: EnemyKind
  path: number
  distance: number
  remaining: number
  hp: number
  maxHp: number
  slow: number
  slowUntil: number
  enraged: boolean
  shield?: number
  burn?: number
  burnNext?: number
  burnUntil?: number
  dashUntil?: number
  resistedAt?: number
  resistedType?: DamageType
  hitAt: number
  born: number
}
export interface Crystal extends Point {
  site: number
  hp: number
  maxHp: number
  gold: number
  hitAt: number
}
export type Target = { type: 'enemy'; id: number } | { type: 'crystal'; site: number }
export interface Shot extends Point {
  from: Point
  target: Target
  kind: TowerKind
  grade: Grade
  born: number
  site: number
}
export type Command =
  | HeroCommand
  | { op: 'build'; site: number; kind: TowerKind }
  | { op: 'upgrade' | 'sell' | 'light'; site: number }
  | { op: 'focus'; target: Target | null }
  | { op: 'launch' | 'rush' | 'pause' | 'resume' }

export type EffectKind =
  | 'build'
  | 'upgrade'
  | 'sell'
  | 'fire'
  | 'impact'
  | 'kill'
  | 'clear'
  | 'leak'
  | 'wave'
  | 'light'
  | 'rage'
  | 'won'
  | 'lost'
  | 'boss'
  | 'arc'
  | 'heal'
  | 'split'
  | 'shield'
  | 'dash'
  | 'burn'
  | 'relay'
export interface BattleEvent extends Point {
  type: EffectKind
  from?: Point
  tower?: TowerKind
  enemy?: EnemyKind
  enemyId?: number
  grade?: Grade
  amount?: number
  radius?: number
  site?: number
}
export interface RecordEntry {
  tick: number
  command: Command
}
export interface BattleStats {
  kills: number
  leaks: number
  cleared: number
  earned: number
  lights: number
  shots: number
  damage: number
  hits: number
  firstLeakWave: number
  firstClearWave: number
  clearWave: number
  lastLeak: EnemyKind | null
}
export type ActionResult = { ok: true } | { ok: false; reason: string }

/** 画面、输入和无窗口策略用例共用的战斗边界。除 command / step 外不直接改局面。 */
export interface Combat {
  readonly rules?: BattleRules
  readonly hero?: HeroState
  level: Level
  seed: number
  tick: number
  phase: Phase
  paused: boolean
  wave: number
  readonly launchedAt: number
  /** 已清晶且本波出齐一秒后可请求提前迎战。暂停只允许查看，不能提交指令。 */
  readonly canRush: boolean
  /** 最近一次被提前唤来的波次，0 表示全程按普通节奏开波。 */
  readonly lastRush: number
  /** 新规则失守的那一只。用于复盘，绝不把提示写入操作记录。 */
  readonly breach?: { path: number; hp: number; focused: boolean }
  readonly preselected?: boolean
  breakLeft: number
  gold: number
  hearts: number
  sparks: number
  stars: number
  focus: Target | null
  towers: Tower[]
  enemies: Enemy[]
  crystals: Crystal[]
  shots: Shot[]
  stats: BattleStats
  record: RecordEntry[]
  step(): void
  command(input: Command): ActionResult
  drain(): BattleEvent[]
  links(site: number): number[]
  refund(site: number): number
}
