import { CHASE_TICKS } from '../core/hero'
import type { Combat, Enemy } from '../core/types'

export { CHASE_TICKS }
export const SIGHT_TICKS = CHASE_TICKS + 15
export type AwmAim = { enemy: Enemy; follow: boolean }

/** 红弹比扣血晚几帧落地。保留原小兽的落点，越线后不补画，提前倒下时只画第一枪。 */
export function awmAim(game: Combat, previous?: Enemy): AwmAim | undefined {
  const last = game.hero?.last
  if (last?.skill !== 'awm') return
  const age = game.tick - last.tick
  if (age < 0 || age >= SIGHT_TICKS) return
  const id = last.targets[0].id
  const live = game.enemies.find((enemy) => enemy.id === id)
  const enemy = live ?? (previous?.id === id && previous.hp === 0 ? previous : undefined)
  if (!enemy) return
  const follow = enemy.hp > 0 || last.followed === true
  if (!follow && age >= CHASE_TICKS) return
  return { enemy, follow }
}
