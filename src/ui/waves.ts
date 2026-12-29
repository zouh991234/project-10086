import { ENEMIES } from '../core/content'
import { type Combat, type EnemyKind, isBoss, type Level, type Wave } from '../core/types'

// 区分有不同入口的道路和同一个入口的多条分支。竖屏顺时针旋转，上方入口移动到右侧。
export function gateNames(level: Level, vertical: boolean): string[] {
  const starts = level.paths.map((path) => path[0])
  const y = [...new Set(starts.map((p) => p.y))].sort((a, b) => a - b)
  const omit = starts.map(() => '')
  if (y.length < 2 || y.length > 3 || y.length !== starts.length) return omit
  const sides = vertical ? ['右路', '左路'] : ['上路', '下路']
  if (y.length === 3) sides.splice(1, 0, '中路')
  return starts.map((p) => sides[y.indexOf(p.y)])
}

export function waveCue(level: Level, wave: Wave, vertical: boolean) {
  const gates = gateNames(level, vertical)
  const boss = wave.groups.find((g) => isBoss(g.kind))
  if (boss && gates[boss.path]) return `${gates[boss.path]} · ${wave.title}`
  return wave.title
}

export function waveRoster(level: Level, wave: Wave, vertical: boolean) {
  const gates = gateNames(level, vertical)
  const rows = new Map<string, { kind: EnemyKind; gate: string; count: number }>()
  for (const g of wave.groups) {
    const gate = gates[g.path]
    const key = gate + g.kind
    const prev = rows.get(key)
    if (prev) prev.count += g.count
    else rows.set(key, { kind: g.kind, gate, count: g.count })
  }
  return [...rows.values()]
}

// 第八波就能看到下波威胁。混编总数和岩甲龟只数分别取自配置。
export function nextSwarm(game: Combat) {
  if (game.level.id !== 'meadow' || game.wave !== 8) return
  const next = game.level.waves[game.wave]
  if (!next) return
  const armor = next.groups.reduce((sum, g) => sum + (g.kind === 'turtle' ? g.count : 0), 0)
  if (armor) return `下波共 ${waveSummary(next).count} 只 · ${armor} 只${ENEMIES.turtle.name}`
}

export function waveSummary(wave: Wave) {
  const first = wave.groups.find((g) => isBoss(g.kind)) ?? wave.groups[0]
  const mixed = wave.groups.some((g) => g.kind !== first.kind)
  const count = wave.groups.reduce((sum, g) => sum + g.count, 0)
  return { kind: first.kind, mixed, count }
}
