import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { type Combat, HZ, type Level, type RecordEntry } from '../src/core/types'
import { object } from '../src/player/schema'
import { isCommand } from '../src/storage/checkpoint'

export type { Proof as MedalProof } from '../src/player/schema'

// 先完整检查输入，末尾一条无效指令也不应触发整局复算。
function validRecord(record: unknown, level: Level, end: number): record is RecordEntry[] {
  if (!Array.isArray(record) || !record.length || record.length > 1024) return false
  let previous = 0
  for (const entry of record) {
    if (!object(entry) || Object.keys(entry).length !== 2) return false
    const { tick, command } = entry
    if (typeof tick !== 'number' || !Number.isInteger(tick) || tick < previous || tick >= end) return false
    if (!isCommand(command, level)) return false
    previous = tick
  }
  return true
}

/** 已验证成就的重复同步也要检查输入边界，但无需再模拟。 */
export function readMedalProof(proof: unknown, item: { id: string; levelId?: string }) {
  if (!object(proof) || Object.keys(proof).length !== 5) return
  const { id, levelId, seed, tick, record } = proof
  if (id !== item.id || levelId !== item.levelId || seed !== 10086) return
  if (typeof tick !== 'number' || !Number.isInteger(tick) || tick < 1 || tick > 27_000) return
  const level = LEVELS.find((entry) => entry.id === levelId)
  if (level && validRecord(record, level, tick)) return { level, seed, tick, record }
}

/** 一次只验一枚关卡勋章。目录和判定器来自服务端，客户端只能提交成功指令序列。 */
export function verifyMedal(
  proof: unknown,
  item: { id: string; levelId?: string; target: number },
  evaluate: (stars: Readonly<Record<string, number>>, game?: Combat) => Record<string, number>,
): boolean {
  const checked = readMedalProof(proof, item)
  if (!checked) return false
  const { level, seed, tick, record } = checked
  const game = new Battle(level, seed)
  let cursor = 0
  for (let frame = 0; frame < tick; frame++) {
    while (record[cursor]?.tick === frame) {
      if (!game.command(record[cursor++].command).ok) return false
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
