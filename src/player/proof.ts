import { LEVELS } from '../core/content'
import type { Level, RecordEntry } from '../core/types'
import { isCommand } from '../storage/checkpoint'
import { object } from './schema'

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
