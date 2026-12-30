import { ACHIEVEMENTS } from '../achievements'
import { LEVELS } from '../core/content'
import type { RecordEntry } from '../core/types'

export type MedalEntry = { value: number; earnedAt?: number; verified?: boolean }
export type PlayerSave = {
  version: 1
  stars: Record<string, number>
  medals: Record<string, MedalEntry>
  equipped: string | null
}

// 旧服务和旧奖章册里的五字段证明只复演原关卡，不为已有证明补写版本。
export const PROOF_VERSION = 5
export type Proof = {
  version?: typeof PROOF_VERSION
  id: string
  levelId: string
  seed: number
  tick: number
  record: RecordEntry[]
}

export type PlayerId = { id: string; name: string }
export type CloudVersion = {
  revision: number
  save: PlayerSave | null
  proofVersion?: typeof PROOF_VERSION
}

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isPlayer(value: unknown): value is PlayerId {
  return (
    object(value) &&
    typeof value.id === 'string' &&
    /^[A-Za-z0-9_-]{1,80}$/.test(value.id) &&
    typeof value.name === 'string' &&
    /^[A-Za-z0-9_]{4,20}$/.test(value.name)
  )
}

const levels = new Set(LEVELS.map((l) => l.id))
const catalog = new Map(ACHIEVEMENTS.map((a) => [a.id, a]))

// 云端、离线缓存和同步回包共用这一层形状校验。授予炫彩的权限只在服务端。
export function isPlayerSave(value: unknown): value is PlayerSave {
  if (!object(value) || value.version !== 1 || Object.keys(value).length !== 4) return false
  const { stars, medals, equipped } = value
  if (!object(stars) || !object(medals)) return false
  for (const [id, n] of Object.entries(stars)) {
    if (!levels.has(id) || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 3) return false
  }
  for (const [id, entry] of Object.entries(medals)) {
    const item = catalog.get(id)
    if (
      !item ||
      !object(entry) ||
      Object.keys(entry).some((k) => !['value', 'earnedAt', 'verified'].includes(k))
    )
      return false
    const { value: n, earnedAt, verified } = entry
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > item.target) return false
    if (
      earnedAt !== undefined &&
      (n !== item.target ||
        typeof earnedAt !== 'number' ||
        !Number.isSafeInteger(earnedAt) ||
        earnedAt <= 0 ||
        earnedAt > 8640000000000000)
    )
      return false
    if (
      verified !== undefined &&
      (typeof verified !== 'boolean' || (verified && (item.tier !== 'prism' || n !== item.target)))
    )
      return false
  }
  if (equipped === null) return true
  if (typeof equipped !== 'string' || !catalog.has(equipped)) return false
  const entry = medals[equipped]
  return object(entry) && entry.value === catalog.get(equipped)?.target
}

export function newSave(): PlayerSave {
  return { version: 1, stars: {}, medals: {}, equipped: null }
}
