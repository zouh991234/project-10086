import { ACHIEVEMENTS, evaluateAchievements } from '../achievements'
import type { MedalView } from '../collection/gallery'
import { LEVELS } from '../core/content'
import type { Combat } from '../core/types'
import { isCommand } from '../storage/checkpoint'
import type { StoragePort } from '../storage/profile'
import { isPlayerSave, type MedalEntry, type PlayerSave, type Proof, object } from './schema'

const key = 'project10086.medals'
const catalog = new Map(ACHIEVEMENTS.map((a) => [a.id, a]))
const rank = { leaf: 1, amber: 2, moon: 3, prism: 4 }

type Cabinet = {
  version: 1
  medals: Record<string, MedalEntry>
  equipped: string | null
  proofs: Record<string, Proof>
  pinChanged: boolean
}

function empty(): Cabinet {
  return { version: 1, medals: {}, equipped: null, proofs: {}, pinChanged: false }
}

function isProof(id: string, proof: unknown): proof is Proof {
  const item = catalog.get(id)
  if (
    item?.tier !== 'prism' ||
    !object(proof) ||
    Object.keys(proof).length !== 5 ||
    proof.id !== id ||
    proof.levelId !== item.levelId ||
    proof.seed !== 10086
  )
    return false
  const level = LEVELS.find((l) => l.id === item.levelId)
  const { tick, record } = proof
  if (
    !level ||
    typeof tick !== 'number' ||
    !Number.isInteger(tick) ||
    tick < 1 ||
    tick > 27000 ||
    !Array.isArray(record) ||
    record.length === 0 ||
    record.length > 1024
  )
    return false
  let last = 0
  for (const e of record) {
    if (
      !object(e) ||
      Object.keys(e).length !== 2 ||
      typeof e.tick !== 'number' ||
      !Number.isInteger(e.tick) ||
      e.tick < last ||
      e.tick >= tick ||
      !isCommand(e.command, level)
    )
      return false
    last = e.tick
  }
  return true
}

function decode(raw: string | null): Cabinet {
  if (raw === null) return empty()
  if (raw.length > 1024 * 1024) throw new Error('奖章记录过长')
  const d: unknown = JSON.parse(raw)
  if (
    !object(d) ||
    Object.keys(d).length !== 5 ||
    d.version !== 1 ||
    typeof d.pinChanged !== 'boolean' ||
    !object(d.proofs) ||
    !Object.entries(d.proofs).every(([id, p]) => isProof(id, p)) ||
    !isPlayerSave({ version: d.version, stars: {}, medals: d.medals, equipped: d.equipped })
  )
    throw new Error('奖章记录格式无效')
  return d as Cabinet
}

function add(entries: Cabinet['medals'], id: string, item: MedalEntry) {
  const old = entries[id]
  if (!old) {
    entries[id] = { ...item }
    return
  }
  old.value = Math.max(old.value, item.value)
  if (item.earnedAt !== undefined) old.earnedAt = Math.min(item.earnedAt, old.earnedAt ?? Infinity)
  if (item.verified) old.verified = true
}

export class Album {
  private data = empty()
  private last: string | null = null
  warning = ''

  constructor(
    private readonly store: StoragePort,
    stars: PlayerSave['stars'],
  ) {
    this.refresh(stars)
  }

  get equipped() {
    return this.data.equipped
  }
  get pinChanged() {
    return this.data.pinChanged
  }
  get proof() {
    return Object.values(this.data.proofs)[0]
  }
  get size() {
    return this.items().filter((item) => item.value >= item.target).length
  }

  items(): MedalView[] {
    return ACHIEVEMENTS.map((a) => ({ ...a, ...(this.data.medals[a.id] ?? { value: 0 }) }))
  }

  private combine(source: Cabinet) {
    for (const [id, v] of Object.entries(source.medals)) add(this.data.medals, id, v)
    for (const [id, p] of Object.entries(source.proofs))
      if (!this.data.medals[id]?.verified) this.data.proofs[id] ??= p
    for (const id of Object.keys(this.data.proofs))
      if (this.data.medals[id]?.verified) delete this.data.proofs[id]
  }

  private reread(preservePin = false) {
    let raw: string | null
    try {
      raw = this.store.getItem(key)
    } catch {
      this.warning = '无法读取奖章，当前仅在本页保留'
      return false
    }
    if (this.last === raw) return true
    let other: Cabinet
    try {
      other = decode(raw)
    } catch {
      this.warning = '奖章记录损坏或版本不兼容，原档已保留'
      return false
    }
    this.combine(other)
    if (!preservePin) {
      this.data.equipped = other.equipped
      this.data.pinChanged = other.pinChanged
    }
    this.last = raw
    return true
  }

  private persist(preservePin = false) {
    if (!this.reread(preservePin)) return
    const raw = JSON.stringify(this.data)
    try {
      if (raw !== this.last) this.store.setItem(key, raw)
      this.last = raw
      this.warning = ''
    } catch {
      this.warning = '奖章未能保存在本机，请检查存储空间'
    }
  }

  // 旧版只有星数。可以补发旅程成就，但不能推断当时的操作和日期。
  refresh(stars: PlayerSave['stars']) {
    this.reread()
    const result = evaluateAchievements(stars)
    for (const [id, value] of Object.entries(result)) if (value > 0) add(this.data.medals, id, { value })
  }

  award(stars: PlayerSave['stars'], game: Combat, now = Date.now()): MedalView[] {
    if (game.phase !== 'won') return []
    this.reread()
    const result = evaluateAchievements(stars, game)
    const gained = new Set<string>()
    for (const item of ACHIEVEMENTS) {
      const value = result[item.id]
      if (!value) continue
      const prev = this.data.medals[item.id]
      const isNew = value >= item.target && (!prev || prev.value < item.target)
      if (isNew) gained.add(item.id)
      add(this.data.medals, item.id, isNew ? { value, earnedAt: now } : { value })
      if (item.tier === 'prism' && value === item.target && !prev?.verified && !this.data.proofs[item.id]) {
        const proof = {
          id: item.id,
          levelId: game.level.id,
          seed: game.seed,
          tick: game.tick,
          record: game.record,
        }
        if (isProof(item.id, proof)) this.data.proofs[item.id] = proof
      }
    }
    this.persist()
    return this.items()
      .filter((m) => gained.has(m.id))
      .sort((a, b) => rank[b.tier] - rank[a.tier])
  }

  wear(id: string) {
    this.reread()
    const item = catalog.get(id)
    if (!item || this.data.medals[id]?.value !== item.target) return false
    this.data.equipped = this.equipped === id ? null : id
    this.data.pinChanged = true
    this.persist(true)
    return true
  }

  importGuest(guest: Album) {
    if (guest.warning) throw new Error('游客奖章未能完整载入，未执行合并')
    this.combine(guest.data)
    if (!this.equipped && guest.equipped) {
      this.data.equipped = guest.equipped
      this.data.pinChanged = true
    }
    this.persist(true)
  }

  snapshot(stars: PlayerSave['stars']): PlayerSave {
    const known: Record<string, number> = {}
    for (const { id } of LEVELS) if (stars[id]) known[id] = stars[id]
    return { version: 1, stars: known, medals: structuredClone(this.data.medals), equipped: this.equipped }
  }

  // 服务器回包才能标记复算通过。合并时保留请求飞行期间取得的新奖章、刚修改的佩戴项。
  receive(save: PlayerSave, sentPin?: string | null) {
    this.reread()
    for (const [id, item] of Object.entries(save.medals)) {
      add(this.data.medals, id, item)
      if (item.verified) delete this.data.proofs[id]
    }
    if (this.equipped === save.equipped && (sentPin === undefined || this.equipped === sentPin))
      this.data.pinChanged = false
    if (!this.pinChanged) this.data.equipped = save.equipped
    this.persist(true)
  }
}
