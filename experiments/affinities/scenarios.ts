import type { TowerKind } from './rules'

/** 木台从 0 计。保持前两座不变，只换后弯的一座，玩家仍可自行改阵。 */
export const OPENINGS: {
  before: readonly [number, TowerKind][]
  after: readonly [number, TowerKind][]
} = {
  before: [
    [1, 'nut'],
    [2, 'volt'],
    [3, 'volt'],
  ],
  after: [
    [1, 'nut'],
    [2, 'volt'],
    [3, 'pod'],
  ],
}
