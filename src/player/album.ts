import { ACHIEVEMENTS, evaluateAchievements } from '../achievements'
import type { MedalView } from '../collection/gallery'
import { LEVELS } from '../core/content'
import type { Combat } from '../core/types'
import { readMedalProof, towerRecord, verifyMedal } from './proof'
import type { StoragePort } from '../storage/profile'
import { isPlayerSave, type MedalEntry, type PlayerSave, type Proof, object, PROOF_VERSION } from './schema'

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
  return item?.tier === 'prism' && !!readMedalProof(proof, item)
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

const earliestDate = Date.UTC(2000, 0, 1)

// 与成绩校验器采用同一时间范围。设备时钟归零或使用秒数时，不能挤掉正常的达成日期。
export function validEarnedAt(date: number | undefined, now = Date.now()) {
  return date !== undefined && date >= earliestDate && date <= now ? date : undefined
}

function add(entries: Cabinet['medals'], id: string, item: MedalEntry) {
  const old = entries[id] ?? { ...item }
  old.value = Math.max(old.value, item.value)
  const now = Date.now()
  const date = Math.min(
    validEarnedAt(old.earnedAt, now) ?? Infinity,
    validEarnedAt(item.earnedAt, now) ?? Infinity,
  )
  if (date === Infinity) delete old.earnedAt
  else old.earnedAt = date
  if (item.verified) old.verified = true
  entries[id] = old
}

// 同一枚炫彩只留一份原始证明。只有两代争用同一位置才复算经典记录，避免损坏的旧局挤掉新胜局。
function keepProof(proofs: Cabinet['proofs'], proof: Proof, replaceSameVersion = false) {
  const previous = proofs[proof.id]
  if (!previous || previous.version === proof.version) {
    if (!previous || replaceSameVersion) proofs[proof.id] = proof
    return
  }
  const classic = proof.version === undefined ? proof : previous
  const current = proof.version === undefined ? previous : proof
  const item = catalog.get(proof.id)
  proofs[proof.id] = item && verifyMedal(classic, item, evaluateAchievements) ? classic : current
}

// 另一页改佩戴也会重新解析奖章册。字段顺序不影响同一份证明，同一步的操作顺序必须保留。
function sameProof(previous: Proof | undefined, proof: Proof) {
  if (!previous || previous === proof) return previous === proof
  if (previous.version !== proof.version || previous.tick !== proof.tick) return false
  const ordered = (_key: string, value: unknown) =>
    object(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value
  return JSON.stringify(previous, ordered) === JSON.stringify(proof, ordered)
}

export class Album {
  private data = empty()
  private unsavedWin = false
  private last: string | null = null
  warning = ''

  constructor(
    private readonly store: StoragePort,
    stars: PlayerSave['stars'],
  ) {
    this.refresh(stars)
  }

  get pendingWin() {
    return this.unsavedWin
  }

  retryWin() {
    if (this.unsavedWin) this.persist()
  }

  get equipped() {
    return this.data.equipped
  }
  get pinChanged() {
    return this.data.pinChanged
  }
  get proof() {
    return this.proofFor(PROOF_VERSION)
  }

  // 旧服务仍可验证后面的旧局，跳过的新版证明留在奖章册等下次同步。
  proofFor(version?: typeof PROOF_VERSION, deferred?: ReadonlyMap<string, Proof | null>) {
    return Object.values(this.data.proofs).find((proof) => {
      if (proof.version !== undefined && proof.version !== version) return false
      const previous = deferred?.get(proof.id)
      return previous !== null && !sameProof(previous, proof)
    })
  }

  get size() {
    return this.items().filter((item) => item.value >= item.target).length
  }

  items(): MedalView[] {
    return ACHIEVEMENTS.map((a) => ({ ...a, ...(this.data.medals[a.id] ?? { value: 0 }) }))
  }

  private combine(source: Cabinet, fromStore = false) {
    for (const [id, v] of Object.entries(source.medals)) add(this.data.medals, id, v)
    // 同档另一页可能已替换或撤下未通过的证明。写入失败时仍要保留本页尚未落盘的新局。
    if (fromStore && !this.warning) {
      this.data.proofs = source.proofs
    } else {
      for (const proof of Object.values(source.proofs))
        if (!this.data.medals[proof.id]?.verified) keepProof(this.data.proofs, proof)
    }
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
    this.combine(other, true)
    if (!preservePin) {
      this.data.equipped = other.equipped
      this.data.pinChanged = other.pinChanged
    }
    this.last = raw
    return true
  }

  private persist(preservePin = false) {
    if (this.reread(preservePin)) this.write()
  }

  private write() {
    const raw = JSON.stringify(this.data)
    try {
      if (raw !== this.last) this.store.setItem(key, raw)
      this.last = raw
      this.unsavedWin = false
      this.warning = ''
    } catch {
      this.warning = '奖章未保存，请检查本机空间'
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
    let earnedProof: Proof | undefined
    for (const item of ACHIEVEMENTS) {
      const value = result[item.id]
      if (!value) continue
      const prev = this.data.medals[item.id]
      const isNew = value >= item.target && (!prev || prev.value < item.target)
      if (isNew) gained.add(item.id)
      add(this.data.medals, item.id, isNew ? { value, earnedAt: now } : { value })
      if (item.tier === 'prism' && value === item.target && !prev?.verified) {
        const proof = {
          ...(game.level.affinities ? { version: PROOF_VERSION } : {}),
          id: item.id,
          levelId: game.level.id,
          seed: game.seed,
          tick: game.tick,
          record: towerRecord(game),
        }
        if (isProof(item.id, proof)) earnedProof = proof
      }
    }
    // 生成证明期间另一页可能换了佩戴或通过验证。先复读其结果，再合入本局的证明。
    this.unsavedWin = true
    const ready = this.reread()
    if (earnedProof && !this.data.medals[earnedProof.id]?.verified)
      keepProof(this.data.proofs, earnedProof, true)
    // 读取或写入失败时，保留本局断点和内存中的原证明供补存。
    if (ready) this.write()
    return this.items()
      .filter((m) => gained.has(m.id))
      .sort((a, b) => rank[b.tier] - rank[a.tier])
  }

  // 以玩家看到的按钮为准。另一页可能已完成同一操作，或在旧详情页打开时换了一枚。
  wear(id: string, equip = true) {
    this.reread()
    const item = catalog.get(id)
    if (!item || this.data.medals[id]?.value !== item.target) return false
    if (equip === (this.equipped === id)) return true
    this.data.equipped = equip ? id : null
    this.data.pinChanged = true
    this.persist(true)
    return true
  }

  importGuest(guest: Album) {
    if (guest.warning) throw new Error('游客奖章未能完整载入，未执行合并')
    // 先接收同账号另一页已经保存的佩戴和证明，合入游客记录后直接写回这份结果。
    if (!this.reread()) throw new Error('账号奖章未能完整载入，未执行合并')
    this.combine(guest.data)
    if (!this.equipped && guest.equipped) {
      this.data.equipped = guest.equipped
      this.data.pinChanged = true
    }
    this.write()
  }

  snapshot(stars: PlayerSave['stars']): PlayerSave {
    const known: Record<string, number> = {}
    for (const { id } of LEVELS) if (stars[id]) known[id] = stars[id]
    return { version: 1, stars: known, medals: structuredClone(this.data.medals), equipped: this.equipped }
  }

  // 每次只提交一枚待复算的炫彩。其余本机奖章不能覆盖云端名片，包括尚在排队的下一枚。
  upload(stars: PlayerSave['stars'], remote: PlayerSave | null, proof?: Proof) {
    const save = this.snapshot(stars)
    for (const id of Object.keys(save.medals)) {
      if (catalog.get(id)?.tier !== 'prism' || remote?.medals[id]?.verified || id === proof?.id) continue
      delete save.medals[id]
      if (save.equipped === id) save.equipped = remote?.equipped ?? null
    }
    return save
  }

  reject(proof: Proof, version?: typeof PROOF_VERSION) {
    // 读写之间可能已经回退到旧服务，无法判定新局的回包不能撤下证明。
    if (proof.version !== undefined && proof.version !== version) return
    // 只撤下被拒的同一份内容，保留等待期间重新达成的不同胜局。
    if (!this.reread() || !sameProof(this.data.proofs[proof.id], proof)) return
    delete this.data.proofs[proof.id]
    this.write()
  }

  localOnly(remote: PlayerSave | null, version?: typeof PROOF_VERSION) {
    const medals = ACHIEVEMENTS.filter(
      (item) =>
        item.tier === 'prism' &&
        this.data.medals[item.id]?.value === item.target &&
        !remote?.medals[item.id]?.verified,
    )
    if (!medals.length) return ''
    const pending = medals.filter((item) => this.data.proofs[item.id])
    const name = medals.length === 1 ? `「${medals[0].name}」` : `${medals.length} 枚炫彩`
    const retry = version === PROOF_VERSION || pending.some(({ id }) => this.data.proofs[id].version === undefined)
    const next = retry ? '验证未完成，请稍后重试' : '待服务更新后同步'
    if (pending.length === medals.length) return `${name}已保存在本机，${next}`
    if (pending.length) return `${name}仅在本机，${pending.length} 枚${next}，其余需重新达成`
    return `${name}仅在本机获得，请重新达成后同步`
  }

  // 服务器回包才能标记复算通过。合并时保留请求飞行期间取得的新奖章、刚修改的佩戴项。
  receive(save: PlayerSave, sentPin?: string | null) {
    this.reread()
    for (const [id, item] of Object.entries(save.medals)) {
      add(this.data.medals, id, item)
      if (item.verified) delete this.data.proofs[id]
    }
    // 另一页可能已经把新选择写到下一版云档，此时 pinChanged 同样为 false。
    if (sentPin === undefined || this.equipped === sentPin) {
      if (this.equipped === save.equipped) this.data.pinChanged = false
      if (!this.pinChanged) this.data.equipped = save.equipped
    }
    this.persist(true)
  }
}
