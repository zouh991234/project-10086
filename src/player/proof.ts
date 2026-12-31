import { Battle } from '../core/battle'
import { coveredByTower } from '../core/combat'
import { CLASSIC_LEVELS, LEVELS } from '../core/content'
import { type Combat, HZ, type Level, type RecordEntry } from '../core/types'
import { isCommand } from '../storage/checkpoint'
import { object, PROOF_VERSION } from './schema'

/** 炫彩只证明实际影响塔的指令。旧服务不认识休战切换，也不能在塔射程外点名。
 * 仅对曾预选的纯塔胜局复演一次，换目标时先解除原集火，第一步能打时才发出新集火。
 * 原局的断点仍按玩家实际点击保存。不得把英雄参与的胜局转换为纯塔凭证。 */
export function towerRecord(game: Combat) {
  if (game.hero?.casts || game.hero?.guard?.shots || game.lastRush) return
  const orders = game.record.filter(({ command }) => command.op !== 'guard')
  if (!game.preselected) return orders
  const replay = new Battle(game.level, game.seed, game.level.affinities ? 'current' : 'classic')
  let cursor = 0
  let pending: number | undefined
  for (let tick = 0; tick < game.tick; tick++) {
    while (orders[cursor]?.tick === tick) {
      const { command } = orders[cursor++]
      if (command.op === 'focus') {
        const id = command.target?.type === 'enemy' ? command.target.id : undefined
        const cancel = pending !== undefined && pending === id
        pending = undefined
        if (cancel) continue
        if (id !== undefined) {
          const enemy = replay.enemies.find((unit) => unit.id === id)
          if (!enemy) return
          if (!coveredByTower(replay, enemy)) {
            const same = replay.focus?.type === 'enemy' && replay.focus.id === id
            if (replay.focus && !replay.command({ op: 'focus', target: null }).ok) return
            if (!same) pending = id
            continue
          }
        }
      }
      if (!replay.command(command).ok) return
    }
    if (pending !== undefined) {
      const enemy = replay.enemies.find((unit) => unit.id === pending)
      if (!enemy) pending = undefined
      else if (coveredByTower(replay, enemy)) {
        if (!replay.command({ op: 'focus', target: { type: 'enemy', id: pending } }).ok) return
        pending = undefined
      }
    }
    replay.step()
    if (replay.tick !== tick + 1) return
    if (replay.tick % HZ === 0) replay.drain()
  }
  if (replay.phase !== 'won' || replay.preselected || replay.stars !== game.stars) return
  return replay.record
}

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
  if (!object(proof)) return
  // 只按原始格式选一次规则。未知版本和缺字段的新版证明都不能改按旧局试算。
  const current = Object.hasOwn(proof, 'version')
  if (current && proof.version !== PROOF_VERSION) return
  if (Object.keys(proof).length !== (current ? 6 : 5)) return
  const { id, levelId, seed, tick, record } = proof
  if (id !== item.id || levelId !== item.levelId || seed !== 10086) return
  if (typeof tick !== 'number' || !Number.isInteger(tick) || tick < 1 || tick > 27_000) return
  const levels = current ? LEVELS : CLASSIC_LEVELS
  const level = levels.find((entry) => entry.id === levelId)
  if (!level || !validRecord(record, level, tick)) return
  return { level, seed, tick, record, rules: current ? 'current' : 'classic' } as const
}

/** 两代证明争用同一奖章时客户端复核经典胜局。服务端始终用自己的目录与判定规则复算。 */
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
