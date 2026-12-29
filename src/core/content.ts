import roster from '../../data/enemies.json'
import meadow from '../../data/levels/01-meadow.json'
import mill from '../../data/levels/02-mill.json'
import brook from '../../data/levels/03-brook.json'
import hive from '../../data/levels/04-hive.json'
import falls from '../../data/levels/05-falls.json'
import nocturne from '../../data/levels/06-nocturne.json'
import grotto from '../../data/levels/07-grotto.json'
import marsh from '../../data/levels/08-marsh.json'
import ruins from '../../data/levels/09-ruins.json'
import sanctum from '../../data/levels/10-sanctum.json'
import towers from '../../data/towers.json'
import type { EnemyKind, EnemySpec, Level, TowerKind, TowerSpec } from './types'

export const TOWERS: Record<TowerKind, TowerSpec> = towers
export const ENEMIES: Record<EnemyKind, EnemySpec> = roster
export const LEVELS = [meadow, mill, brook, hive, falls, nocturne, grotto, marsh, ruins, sanctum] as Level[]
