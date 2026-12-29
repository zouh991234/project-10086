import { Battle } from './battle'
import type { Combat } from './types'

/** 只重做第一次开波前的购买，不继承局中收益、集火、灯火或已消耗的资源。 */
export function openingOf(previous: Combat) {
  const layout = new Battle(previous.level, previous.seed)
  for (const { command, tick } of previous.record) {
    if (command.op === 'launch' || tick > 0) break
    if (command.op !== 'build' && command.op !== 'upgrade' && command.op !== 'sell') continue
    const result = layout.command(command)
    if (!result.ok) return
  }
  if (!layout.towers.length) return
  layout.drain()
  return layout
}
