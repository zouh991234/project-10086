import roster from '../../data/enemies.json'
import meadow from '../../data/levels/01-meadow.json'
import towers from '../../data/towers.json'
import type { EnemyKind, EnemySpec, Level, TowerKind, TowerSpec } from './types'

export const TOWERS: Record<TowerKind, TowerSpec> = towers
export const ENEMIES: Record<EnemyKind, EnemySpec> = roster
export const LEVELS: Level[] = [meadow as Level]
