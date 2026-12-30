import { Battle } from '../src/core/battle'
import { type Combat, HZ } from '../src/core/types'
import { readMedalProof } from '../src/player/proof'

export { readMedalProof }
export type { Proof as MedalProof } from '../src/player/schema'

/** 一次只验一枚关卡勋章。目录和判定器来自服务端，客户端只能提交成功指令序列。 */
export function verifyMedal(
  proof: unknown,
  item: { id: string; levelId?: string; target: number },
  evaluate: (stars: Readonly<Record<string, number>>, game?: Combat) => Record<string, number>,
): boolean {
  const checked = readMedalProof(proof, item)
  if (!checked) return false
  const { level, seed, tick, record, rules } = checked
  const game = new Battle(level, seed, rules)
  let cursor = 0
  for (let frame = 0; frame < tick; frame++) {
    while (record[cursor]?.tick === frame) {
      if (!game.command(record[cursor++].command).ok || game.preselected) return false
    }
    game.step()
    // 布阵、暂停或提前结算时步号不会前进。不能以这些状态补足声明的时长。
    if (game.tick !== frame + 1) return false
    if (game.tick % HZ === 0) game.drain()
  }
  if (game.phase !== 'won') return false
  game.drain()
  const progress = evaluate({ [level.id]: game.stars }, game)[item.id]
  return Number.isFinite(progress) && progress >= item.target
}
