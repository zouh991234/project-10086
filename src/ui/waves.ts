import { medalStatus } from '../achievements'
import { ENEMIES, TOWERS } from '../core/content'
import { type Combat, type EnemyKind, isBoss, type Level, type Wave } from '../core/types'
import { canClear } from './lesson'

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

/** 第八波就给玩家留出攒钱的时间。追踪已失效时只提示如何守住本局。 */
export function meadowAdvice(game: Combat, tracking?: string): string {
  const { towers, gold, sparks } = game
  const goal = tracking && medalStatus(game, tracking)?.state === 'tracking' ? tracking : undefined
  if (goal === 'prism-meadow') {
    if (!game.stats.lights && sparks) return '把唯一一次点灯留给暮冠兽'
    if (!game.stats.lights && canClear(game)) return '波间打碎蜜晶，末波再点灯'
    return '下波龟群进弯时，手动集火'
  }

  const [build, upgrade] = TOWERS.nut.ranks
  const hasCannon = towers.some((t) => t.kind === 'nut')
  if (hasCannon && !towers.some((t) => t.kind === 'nut' && t.grade >= 2)) {
    return gold < upgrade.cost ? `攒够 ${upgrade.cost} 金，爆栗炮升二级` : '先把爆栗炮升到二级，拦住龟群'
  }
  const vacant = towers.length + game.crystals.length < game.level.sites.length
  if (!hasCannon && vacant && goal !== 'one-variety') {
    if (gold >= build.cost) return '下波龟群扎堆，在弯道补爆栗炮'
    if (game.phase === 'active' || !sparks || !towers.length) return `攒够 ${build.cost} 金，在弯道补爆栗炮`
  }

  if (sparks) {
    if (hasCannon) return '下波龟群进弯时，点亮爆栗炮'
    return sparks > 1 ? '龟群过前后两道弯，分两次点灯' : '等龟群到后弯再点灯'
  }
  if (canClear(game)) return '波间打碎蜜晶，攒萤火拦龟群'
  return hasCannon ? '下波集火龟群中间那只' : '下波优先集火快到终点的岩甲龟'
}

export function waveSummary(wave: Wave) {
  const first = wave.groups.find((g) => isBoss(g.kind)) ?? wave.groups[0]
  const mixed = wave.groups.some((g) => g.kind !== first.kind)
  const count = wave.groups.reduce((sum, g) => sum + g.count, 0)
  return { kind: first.kind, mixed, count }
}
