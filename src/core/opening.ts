import { Battle } from './battle'
import type { HeroId } from './hero'
import { type Combat, HZ } from './types'

/** 只重做第一次开波前的购买，不继承局中收益、集火、灯火或已消耗的资源。 */
export function openingOf(previous: Combat, leader?: HeroId) {
  const layout = new Battle(previous.level, previous.seed, 'current', leader)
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

/** 从开局重做玩家自己的操作，停在指定波之前的休息首步。同一步的手动开波也不能带入。 */
export function beforeWave(previous: Combat, wave: number) {
  if (wave < 2 || wave > previous.wave) return
  const game = new Battle(previous.level, previous.seed, 'current', previous.hero?.guard?.leader)
  let cursor = 0
  for (let tick = 0; tick < previous.tick; tick++) {
    while (previous.record[cursor]?.tick === tick) {
      if (!game.command(previous.record[cursor++].command).ok) return
    }
    game.step()
    if (game.tick !== tick + 1) return
    if (game.phase === 'break' && game.wave === wave - 1) {
      game.drain()
      return game
    }
    if (game.tick % HZ === 0) game.drain()
  }
}
