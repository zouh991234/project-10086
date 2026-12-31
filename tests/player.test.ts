import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { AccountError, Accounts, type CloudPort, type Transport } from '../src/player/client'
import { lastPlayer, PlayerHub } from '../src/player/hub'
import type { CloudVersion, PlayerSave, Proof } from '../src/player/schema'
import { type LocalPort, PlayerSlot } from '../src/player/slot'
import { Victory } from '../src/player/victory'
import { prismTrials } from '../tools/achievement-trials'
import { validateSave } from '../tools/validate-save'
import { classicPrisms } from './classic-records'

const first = { id: 'slot-a', name: 'player_one' }
const second = { id: 'slot-b', name: 'player_two' }
const firstWin = Date.UTC(2025, 0, 15)
const juneFirst = Date.UTC(2025, 5, 1)
let trials: ReturnType<typeof prismTrials>
let classicGrotto: Battle

beforeAll(() => {
  trials = prismTrials(10086)
  const proof = classicPrisms[2]
  classicGrotto = new Battle(LEVELS[6], proof.seed, 'classic')
  let cursor = 0
  for (let tick = 0; tick < proof.tick; tick++) {
    while (proof.record[cursor]?.tick === tick) {
      expect(classicGrotto.command(proof.record[cursor++].command).ok).toBe(true)
    }
    classicGrotto.step()
    classicGrotto.drain()
  }
  expect(classicGrotto).toMatchObject({ phase: 'won', stars: 3, tick: 5312 })
})

class Device extends Map<string, string> implements LocalPort {
  getItem(key: string) {
    return this.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.set(key, value)
  }
  removeItem(key: string) {
    this.delete(key)
  }
}

// 隔离网络与数据库。保留实际存档合并和炫彩复算，传输两端不共用对象。
class Cloud implements CloudPort {
  proofVersion: CloudVersion['proofVersion'] = 5
  readonly accounts = new Map<string, CloudVersion>()
  readonly transfers: Array<{ revision: number; proof?: string; fields: string[] }> = []

  async read(id: string) {
    const current = this.accounts.get(id) ?? { revision: 0, save: null }
    return structuredClone({ ...current, proofVersion: this.proofVersion })
  }

  async write(id: string, revision: number, save: PlayerSave, proof?: Proof) {
    const current = this.accounts.get(id) ?? { revision: 0, save: null }
    this.transfers.push({ revision, proof: proof?.id, fields: Object.keys(save).sort() })
    if (revision !== current.revision) throw new AccountError('revision_conflict', '版本冲突')
    if (proof?.version && !this.proofVersion) throw new AccountError('invalid_save', '旧服务不支持新版证明')
    const next: CloudVersion = {
      revision: revision + 1,
      proofVersion: this.proofVersion,
      save: validateSave(proof ? { ...save, proof } : save, current.save),
    }
    this.accounts.set(id, next)
    return structuredClone(next)
  }
}

function win(slot: PlayerSlot, game: Battle, when = firstWin) {
  slot.progress.award(game.level.id, game.stars)
  return slot.album.award(slot.progress.profile.stars, game, when)
}

function leaveCheckpoint(slot: PlayerSlot) {
  const game = new Battle(LEVELS[0])
  expect(game.command({ op: 'build', kind: 'pod', site: 2 }).ok).toBe(true)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  game.step()
  slot.checkpoints.save(game, 2)
  expect(slot.checkpoints.load()?.game.tick).toBe(1)
}

// 确认网络请求已到达指定阶段后，再让另一台设备或玩家操作，最后放行回包。
function gate() {
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => {
    resume = resolve
  })
  return { waiting, resume }
}

describe('奖章、游客与账号的存档边界', () => {
  it('旧档按最高星补发旅程，既不猜获得日期，也不推断玩家用过哪些战术', () => {
    const local = new Device()
    const raw = JSON.stringify({ version: 1, music: false, sfx: true, stars: { meadow: 3, mill: 2 } })
    local.set('project10086.profile', raw)
    const slot = new PlayerSlot(local)
    const { medals } = slot.album.snapshot(slot.progress.profile.stars)
    expect(medals['first-light']).toEqual({ value: 1 })
    expect(medals['first-trio']).toEqual({ value: 3 })
    expect(medals['forest-sky']).toEqual({ value: 5 })
    expect(slot.album.items().filter((m) => m.category !== 'journey' && m.value > 0)).toEqual([])
    expect(slot.album.wear('prism-meadow')).toBe(false)
    expect(local.get('project10086.profile')).toBe(raw)
    expect(local.size).toBe(1)
  })

  it('读信留在当前设备和身份内，采用游客星级或云端同步时不夹带已读记录', async () => {
    const device = new Device()
    const cloud = new Cloud()
    const guest = new PlayerSlot(device)
    guest.progress.award('meadow', 2)
    expect(guest.readLetter('trial-note')).toBe(true)
    const player = new PlayerSlot(device, first, cloud)
    player.adopt(guest)
    expect(player.hasRead('trial-note')).toBe(false)
    expect(player.readLetter('chapter-note')).toBe(true)
    expect(player.readLetter('star-crown')).toBe(true)
    await player.sync()
    expect(cloud.transfers).toHaveLength(1)
    expect(cloud.transfers[0].fields).toEqual(['equipped', 'medals', 'stars', 'version'])
    const other = new PlayerSlot(new Device(), first, cloud)
    await other.sync()
    expect(other.progress.profile.stars.meadow).toBe(2)
    expect(other.hasRead('chapter-note')).toBe(false)
    expect(other.hasRead('star-crown')).toBe(false)
    expect(guest.hasRead('chapter-note')).toBe(false)
    expect(guest.hasRead('star-crown')).toBe(false)
  })

  it('同账号刷新逐信已读，注销只清自己的活动与来信，迟到的回调不能复写', () => {
    const device = new Device()
    const guest = new PlayerSlot(device)
    const a = new PlayerSlot(device, first)
    const b = new PlayerSlot(device, second)
    const otherTab = new PlayerSlot(device, first)
    expect(new Set([guest.noticesKey, a.noticesKey, b.noticesKey]).size).toBe(3)
    expect(guest.readLetter('welcome')).toBe(true)
    expect(b.readLetter('welcome')).toBe(true)
    expect(a.readLetter('version-1')).toBe(true)
    expect(a.readLetter('star-crown')).toBe(true)
    otherTab.refresh()
    expect(otherTab.hasRead('version-1')).toBe(true)
    expect(otherTab.hasRead('star-crown')).toBe(true)
    otherTab.close()
    a.close(true)
    expect(a.readLetter('star-crown')).toBe(false)
    expect(otherTab.readLetter('version-2')).toBe(false)
    expect(device.has(a.campKey)).toBe(false)
    expect(device.has(a.noticesKey)).toBe(false)
    expect(new PlayerSlot(device, first).hasRead('version-1')).toBe(false)
    expect(new PlayerSlot(device, second).hasRead('welcome')).toBe(true)
    expect(new PlayerSlot(device).hasRead('welcome')).toBe(true)
  })

  it('续局目标由每个本机档各自保留，注销只清理本人的追踪键', () => {
    const device = new Device()
    const guest = new PlayerSlot(device)
    const a = new PlayerSlot(device, first)
    const b = new PlayerSlot(device, second)
    const game = new Battle(LEVELS[0])
    game.command({ op: 'launch' })
    guest.checkpoints.save(game, 1, 'one-variety')
    a.checkpoints.save(game, 2, 'pod-pair')
    b.checkpoints.save(game, 1, 'prism-meadow')
    expect(a.checkpoints.load()?.tracking).toBe('pod-pair')
    a.close(true)
    expect([...device.keys()].some((k) => k.includes(first.id))).toBe(false)
    expect(new PlayerSlot(device, first).checkpoints.load()).toBeUndefined()
    expect(guest.checkpoints.load()?.tracking).toBe('one-variety')
    expect(b.checkpoints.load()?.tracking).toBe('prism-meadow')
  })

  it('首次达成优先展示炫彩，低分重打不重复授予或改写日期，重载后可佩戴', () => {
    const local = new Device()
    const slot = new PlayerSlot(local)
    const { pass, miss } = trials[0]
    const awarded = win(slot, pass)
    expect(awarded[0].id).toBe('prism-meadow')
    expect(awarded.every((m) => m.earnedAt === firstWin)).toBe(true)
    expect(win(slot, pass, firstWin + 1)).toEqual([])
    expect(win(slot, miss, firstWin + 2).some((m) => m.id === 'prism-meadow')).toBe(false)
    const reopened = new PlayerSlot(local)
    expect(reopened.progress.profile.stars.meadow).toBe(3)
    expect(reopened.album.wear('prism-meadow')).toBe(true)
    expect(reopened.album.items().find((m) => m.id === 'prism-meadow')).toMatchObject({
      earnedAt: firstWin,
      value: 1,
    })
    expect(new PlayerSlot(local).album.equipped).toBe('prism-meadow')
  })

  it('发奖两次读取之间另一页换佩戴，重载同时保留新名片和石窟胜局证明', async () => {
    const device = new Device()
    const cloud = new Cloud()
    const a = new PlayerSlot(device, first, cloud)
    const b = new PlayerSlot(device, first, cloud)
    b.progress.award('meadow', 3)
    b.refresh()
    b.album.wear('first-light')
    const cabinet = `project10086.player.${first.id}.medals`
    const read = device.getItem.bind(device)
    let reads = 0
    let changed = false
    const alternate = vi.spyOn(device, 'getItem').mockImplementation((key) => {
      if (key === cabinet && ++reads === 2) changed = b.album.wear('first-trio')
      return read(key)
    })
    win(a, trials[2].pass)
    alternate.mockRestore()
    expect(changed).toBe(true)
    const reopened = new PlayerSlot(device, first, cloud)
    expect(reopened.album.equipped).toBe('first-trio')
    expect(reopened.album.proof).toMatchObject({ version: 5, tick: 4540, id: 'prism-grotto' })
    await reopened.sync()
    const saved = (await cloud.read(first.id)).save
    expect(saved?.equipped).toBe('first-trio')
    expect(saved?.medals['prism-grotto'].verified).toBe(true)
    expect(cloud.transfers).toHaveLength(1)
  })

  it('游客炫彩补存保留原局证明、获得日期和另一页刚佩戴的奖章', () => {
    const local = new Device()
    const firstPage = new PlayerSlot(local)
    const write = local.setItem.bind(local)
    const blocked = vi.spyOn(local, 'setItem').mockImplementation((key, value) => {
      if (key === 'project10086.medals') throw new Error('已满')
      write(key, value)
    })
    const { pass } = trials[0]
    expect(win(firstPage, pass)[0].id).toBe('prism-meadow')
    expect(firstPage.canRetryWin).toBe(true)
    firstPage.retryWin()
    expect(firstPage.pendingWin).toBe(true)
    expect(local.has('project10086.medals')).toBe(false)
    blocked.mockRestore()
    const other = new PlayerSlot(local)
    expect(other.album.wear('first-light')).toBe(true)
    firstPage.retryWin()
    expect(firstPage.pendingWin).toBe(false)
    const loaded = new PlayerSlot(local)
    expect(loaded.album.equipped).toBe('first-light')
    expect(loaded.album.proof).toEqual({
      version: 5,
      id: 'prism-meadow',
      levelId: pass.level.id,
      tick: pass.tick,
      seed: pass.seed,
      record: pass.record,
    })
    expect(loaded.album.snapshot({}).medals['prism-meadow'].earnedAt).toBe(firstWin)
  })

  it('旧页撤下已被换掉的名片时保留新奖章，同向重复佩戴也不翻转', () => {
    const local = new Device()
    const a = new PlayerSlot(local)
    win(a, trials[0].pass)
    const b = new PlayerSlot(local)
    expect(a.album.wear('first-light')).toBe(true)
    expect(b.album.wear('first-light')).toBe(true)
    expect(b.album.equipped).toBe('first-light')
    a.album.wear('first-trio')
    const write = vi.spyOn(local, 'setItem')
    b.album.wear('first-light', false)
    expect(b.album.equipped).toBe('first-trio')
    expect(write).not.toHaveBeenCalled()
    write.mockRestore()
    expect(new PlayerSlot(local).album.equipped).toBe('first-trio')
  })

  it('只有显式合并才带走游客的最好成绩与佩戴，声音、教学和续玩仍归原设备', async () => {
    const local = new Device()
    const cloud = new Cloud()
    const guest = new PlayerSlot(local)
    guest.progress.profile.settings.sfx = false
    guest.progress.profile.taught = true
    win(guest, trials[0].pass)
    guest.album.wear('prism-meadow')
    leaveCheckpoint(guest)
    const guestData = new Map(local)
    const a = new PlayerSlot(local, first, cloud)
    const b = new PlayerSlot(local, second, cloud)
    await a.sync()
    await b.sync()
    expect(cloud.transfers).toEqual([])
    a.progress.award('mill', 2)
    a.adopt(guest)
    await a.sync()
    a.adopt(guest)
    await a.sync()
    expect(cloud.transfers).toEqual([
      { revision: 0, proof: 'prism-meadow', fields: ['equipped', 'medals', 'stars', 'version'] },
    ])
    const other = new PlayerSlot(new Device(), first, cloud)
    await other.sync()
    expect(other.progress.profile).toMatchObject({
      stars: { meadow: 3, mill: 2 },
      taught: false,
      settings: { sfx: true },
    })
    expect(other.album.equipped).toBe('prism-meadow')
    expect(other.album.proof).toBeUndefined()
    expect(other.checkpoints.load()).toBeUndefined()
    for (const [key, value] of guestData) expect(local.get(key)).toBe(value)
    expect(guest.checkpoints.load()?.speed).toBe(2)
    expect(b.progress.profile.stars).toEqual({})
    expect(b.album.size).toBe(0)
    expect(b.checkpoints.load()).toBeUndefined()
    expect(() => b.adopt(a)).toThrow()
    expect(cloud.accounts.has(second.id)).toBe(false)
  })

  it('坏奖章记录不被新进度覆盖，也不会先合并游客星级再报错', () => {
    const local = new Device()
    const guest = new PlayerSlot(local)
    guest.progress.award('meadow', 3)
    const raw = JSON.stringify({ version: 99, medals: {} })
    local.set('project10086.medals', raw)
    const player = new PlayerSlot(local, first)
    expect(() => player.adopt(guest)).toThrow()
    expect(player.progress.profile.stars).toEqual({})
    win(guest, trials[0].pass)
    expect(guest.album.warning).toContain('保留')
    expect(local.get('project10086.medals')).toBe(raw)
  })
})

describe('云端同步时机与并发', () => {
  it('旧服务先同步星级、普通奖章和后面的旧炫彩，服务升级后续传保留的新版证明', async () => {
    const local = new Device()
    const cloud = new Cloud()
    const old = classicPrisms[1]
    const original = JSON.stringify({
      version: 1,
      medals: { [old.id]: { value: 1, earnedAt: firstWin } },
      proofs: { [old.id]: old },
      equipped: old.id,
      pinChanged: true,
    })
    local.set('project10086.medals', original)
    const guest = new PlayerSlot(local)
    expect(guest.album.proof).toEqual(old)
    expect(guest.album.warning).toBe('')
    let updated = false
    const sent: (Proof | undefined)[] = []
    const api = new Accounts(async (action, body) => {
      let reply: CloudVersion
      if (action === 'readSave') reply = await cloud.read(first.id)
      else if (action === 'writeSave') {
        const { revision, save } = body as { revision: number; save: PlayerSave & { proof?: Proof } }
        const { proof, ...ordinary } = save
        sent.push(proof)
        reply = await cloud.write(first.id, revision, ordinary, proof)
      } else throw new Error('仅验证成绩同步')
      return { status: 200, data: updated ? reply : { revision: reply.revision, save: reply.save } }
    })
    const player = new PlayerSlot(local, first, api)
    const { pass } = trials[0]
    const id = 'prism-meadow'
    win(player, pass)
    player.album.wear(id)
    player.adopt(guest)
    const pending = player.album.proof
    expect(pending).toMatchObject({ version: 5, id, tick: pass.tick })
    await player.sync()
    expect(sent).toEqual([old])
    expect(player.syncWarning).toContain('服务更新')
    const remote = await cloud.read(first.id)
    expect(remote.save?.stars.meadow).toBe(3)
    expect(remote.save?.medals['honey-harvest'].value).toBe(4)
    expect(remote.save?.medals[old.id]).toEqual({ value: 1, earnedAt: firstWin, verified: true })
    expect(remote.save?.medals[id]).toBeUndefined()
    expect(remote.save?.equipped).toBeNull()
    const another = new PlayerSlot(local, first, api)
    await another.sync()
    expect(sent).toEqual([old])
    expect(another.album.proof).toEqual(pending)
    expect(another.album.equipped).toBe(id)
    updated = true
    await another.sync()
    expect(sent).toEqual([old, pending])
    expect(another.album.proof).toBeUndefined()
    expect(another.syncWarning).toBe('')
    const merged = (await cloud.read(first.id)).save
    expect(merged?.medals[id]).toEqual({ value: 1, earnedAt: firstWin, verified: true })
    expect(merged?.medals[old.id]).toEqual(remote.save?.medals[old.id])
    expect(merged?.equipped).toBe(id)
    expect(local.get('project10086.medals')).toBe(original)
    another.close(true)
    expect([...local.keys()]).toEqual(['project10086.medals'])
  })

  it.each(['游客先打经典', '游客后打经典', '账号已有新版', '账号已有经典'])(
    '同一枚石窟炫彩只保留可跨版验证的原始经典证明，%s',
    async (order) => {
      const device = new Device()
      const guest = new PlayerSlot(device)
      const cloud = new Cloud()
      cloud.proofVersion = undefined
      const account = new PlayerSlot(device, first, cloud)
      const current = trials[2].pass
      expect(current.tick).toBe(4540)
      const id = 'prism-grotto'
      const classicFirst = order === '游客先打经典' || order === '账号已有经典'
      const initial = order.startsWith('账号') ? account : guest
      win(initial, classicFirst ? classicGrotto : current)
      win(guest, classicFirst ? current : classicGrotto, firstWin + 1)
      guest.album.wear(id)
      const originalGuest = device.get('project10086.medals')
      account.adopt(guest)
      const saved = new PlayerSlot(device, first, cloud)
      expect(saved.album.proof).toEqual(classicPrisms[2])
      expect(saved.album.snapshot({}).medals[id].earnedAt).toBe(firstWin)
      await saved.sync()
      const remote = await cloud.read(first.id)
      expect(remote.save?.medals[id]).toEqual({ value: 1, verified: true, earnedAt: firstWin })
      expect(remote.save?.equipped).toBe(id)
      expect(saved.album.proof).toBeUndefined()
      expect(device.get('project10086.medals')).toBe(originalGuest)
      expect(cloud.transfers).toHaveLength(1)
    },
  )

  it('账号已有新版胜局时合入无效经典证明，仅在两代相遇时复算一次，刷新和换佩戴不重算', async () => {
    const device = new Device()
    const cloud = new Cloud()
    const account = new PlayerSlot(device, first, cloud)
    const guest = new PlayerSlot(device)
    const id = 'prism-grotto'
    win(guest, classicGrotto)
    const cabinet = JSON.parse(device.get('project10086.medals') ?? '{}')
    cabinet.proofs[id].tick = 5313
    device.set('project10086.medals', JSON.stringify(cabinet))
    const step = vi.spyOn(Battle.prototype, 'step')
    try {
      win(account, trials[2].pass)
      expect(step).not.toHaveBeenCalled()
      account.adopt(guest)
      account.refresh()
      account.album.wear(id)
      expect(new PlayerSlot(device, first).album.proof).toMatchObject({ version: 5, tick: 4540 })
      expect(step).toHaveBeenCalledTimes(5313)
    } finally {
      step.mockRestore()
    }
    await account.sync()
    expect((await cloud.read(first.id)).save?.medals[id].verified).toBe(true)
    expect(device.get('project10086.medals')).toBe(JSON.stringify(cabinet))
  })

  it('另一页刚同步名片后合并游客档，保留账号佩戴和新合入的炫彩证明', async () => {
    const device = new Device()
    const cloud = new Cloud()
    const firstPage = new PlayerSlot(device, first, cloud)
    const other = new PlayerSlot(device, first, cloud)
    const guest = new PlayerSlot(device)
    win(guest, trials[0].pass)
    guest.album.wear('prism-meadow')
    const raw = device.get('project10086.medals')
    other.progress.award('meadow', 1)
    other.refresh()
    other.album.wear('first-light')
    await other.sync()
    firstPage.adopt(guest)
    const reopened = new PlayerSlot(device, first, cloud)
    expect(reopened.album.proof).toEqual(guest.album.proof)
    expect(reopened.album.equipped).toBe('first-light')
    await reopened.sync()
    await other.sync()
    expect(other.album.proof).toBeUndefined()
    expect(other.album.equipped).toBe('first-light')
    expect((await cloud.read(first.id)).save?.medals['prism-meadow'].verified).toBe(true)
    expect(cloud.transfers.map((entry) => entry.proof)).toEqual([undefined, 'prism-meadow'])
    expect(device.get('project10086.medals')).toBe(raw)
  })

  it.each([5, undefined] as const)('合并时只提前普通奖章日期也要同步一次，证明版本 %s', async (version) => {
    const cloud = new Cloud()
    cloud.proofVersion = version
    const device = new Device()
    const account = new PlayerSlot(device, first, cloud)
    const guest = new PlayerSlot(device)
    const early = Date.UTC(2025, 5, 1)
    const late = Date.UTC(2025, 5, 15)
    win(account, trials[0].miss, late)
    win(guest, trials[0].miss, early)
    await account.sync()
    const id = 'honey-harvest'
    expect((await cloud.read(first.id)).save?.medals[id].earnedAt).toBe(late)
    account.adopt(guest)
    expect(account.album.snapshot({}).medals[id].earnedAt).toBe(early)
    await account.sync()
    await account.sync()
    const nextDevice = new PlayerSlot(new Device(), first, cloud)
    await nextDevice.sync()
    expect(nextDevice.album.snapshot({}).medals[id].earnedAt).toBe(early)
    expect(cloud.transfers).toHaveLength(2)
  })

  it.each([
    { name: '普通奖章补日期', id: 'honey-harvest', value: 4, incoming: firstWin, writes: 1 },
    { name: '设备时钟归零', id: 'honey-harvest', value: 4, incoming: 1, writes: 0 },
    { name: '未来日期', id: 'honey-harvest', value: 4, incoming: Date.UTC(2999, 0, 1), writes: 0 },
    { name: '已验证炫彩的日期不改', id: 'prism-meadow', value: 1, incoming: firstWin, writes: 0 },
  ])('$name，合并后反复同步仅写入服务能采纳的日期', async ({ id, value, incoming, writes }) => {
    const cloud = new Cloud()
    const device = new Device()
    const verified = id === 'prism-meadow'
    const entry = verified ? { value, verified: true, earnedAt: firstWin + 1 } : { value }
    cloud.accounts.set(first.id, {
      revision: 1,
      save: { version: 1, stars: {}, medals: { [id]: entry }, equipped: null },
    })
    const account = new PlayerSlot(device, first, cloud)
    await account.sync()
    device.set(
      'project10086.medals',
      JSON.stringify({
        version: 1,
        medals: { [id]: { value, earnedAt: incoming } },
        proofs: {},
        equipped: null,
        pinChanged: false,
      }),
    )
    account.adopt(new PlayerSlot(device))
    await account.sync()
    await account.sync()
    expect(cloud.transfers).toHaveLength(writes)
    expect((await cloud.read(first.id)).save?.medals[id]).toEqual(
      writes ? { value, earnedAt: incoming } : entry,
    )
  })

  it.each([
    { accountDate: 1, guestDate: juneFirst },
    { accountDate: juneFirst, guestDate: 1 },
    { accountDate: Date.UTC(2999, 0, 1), guestDate: juneFirst },
    { accountDate: juneFirst, guestDate: Date.UTC(2999, 0, 1) },
  ])('异常日期不能盖过有效日期，账号 $accountDate、游客 $guestDate', async ({ accountDate, guestDate }) => {
    const device = new Device()
    const cloud = new Cloud()
    const id = 'honey-harvest'
    const cabinet = (date: number) =>
      JSON.stringify({
        version: 1,
        medals: { [id]: { value: 4, earnedAt: date } },
        proofs: {},
        equipped: null,
        pinChanged: false,
      })
    device.set(`project10086.player.${first.id}.medals`, cabinet(accountDate))
    device.set('project10086.medals', cabinet(guestDate))
    const account = new PlayerSlot(device, first, cloud)
    await account.sync()
    account.adopt(new PlayerSlot(device))
    expect(account.album.snapshot({}).medals[id].earnedAt).toBe(juneFirst)
    const reloaded = new PlayerSlot(device, first, cloud)
    await reloaded.sync()
    await reloaded.sync()
    expect((await cloud.read(first.id)).save?.medals[id].earnedAt).toBe(juneFirst)
    expect(cloud.transfers).toHaveLength(accountDate === juneFirst ? 1 : 2)
    expect(device.get('project10086.medals')).toBe(cabinet(guestDate))
  })

  it('云端异常日期不能覆盖设备上的有效日期，新设备只读回补正后的值', async () => {
    const device = new Device()
    const cloud = new Cloud()
    const account = new PlayerSlot(device, first, cloud)
    win(account, trials[0].miss, juneFirst)
    const save = account.album.snapshot(account.progress.profile.stars)
    save.medals['honey-harvest'].earnedAt = 1
    cloud.accounts.set(first.id, { revision: 1, save })
    await account.sync()
    await account.sync()
    const other = new PlayerSlot(new Device(), first, cloud)
    await other.sync()
    expect(other.album.snapshot({}).medals['honey-harvest'].earnedAt).toBe(juneFirst)
    expect(cloud.transfers).toHaveLength(1)
  })

  it('账号奖章册在另一页损坏后停止合并，游客档和账号星数均不改写', () => {
    const device = new Device()
    const guest = new PlayerSlot(device)
    const account = new PlayerSlot(device, first)
    win(guest, trials[0].pass)
    device.set(`project10086.player.${first.id}.medals`, '{"version":99}')
    const previous = new Map(device)
    expect(() => account.adopt(guest)).toThrow('账号奖章')
    expect(account.progress.profile.stars).toEqual({})
    expect(new Map(device)).toEqual(previous)
  })

  it('两台设备同时写入，409 后重读并合并各关最高星，保留本机新佩戴', async () => {
    const cloud = new Cloud()
    const a = new PlayerSlot(new Device(), first, cloud)
    const b = new PlayerSlot(new Device(), first, cloud)
    a.progress.award('meadow', 3)
    a.refresh()
    expect(a.album.wear('first-trio')).toBe(true)
    b.progress.award('meadow', 1)
    b.progress.award('mill', 2)
    b.refresh()
    expect(b.album.wear('first-light')).toBe(true)
    await Promise.all([a.sync(), b.sync()])
    expect(cloud.transfers.map((r) => r.revision)).toEqual([0, 0, 1])
    expect((await cloud.read(first.id)).save).toMatchObject({
      stars: { meadow: 3, mill: 2 },
      equipped: 'first-light',
      medals: { 'forest-sky': { value: 5 } },
    })
    await a.sync()
    expect(a.album.equipped).toBe('first-light')
    expect(a.progress.profile.stars.mill).toBe(2)
    expect(cloud.transfers).toHaveLength(3)
  })

  it('两台设备先佩戴同一奖章，另一台随后换章，未再操作的旧设备不会把它换回来', async () => {
    const cloud = new Cloud()
    const a = new PlayerSlot(new Device(), first, cloud)
    const b = new PlayerSlot(new Device(), first, cloud)
    for (const slot of [a, b]) {
      slot.progress.award('meadow', 3)
      slot.refresh()
      expect(slot.album.wear('first-light')).toBe(true)
      await slot.sync()
    }
    expect(a.album.wear('first-trio')).toBe(true)
    await a.sync()
    await b.sync()
    expect(b.album.equipped).toBe('first-trio')
    expect((await cloud.read(first.id)).save?.equipped).toBe('first-trio')
    expect(cloud.transfers).toHaveLength(2)
  })

  it.each([
    { request: 'read', equip: true },
    { request: 'read', equip: false },
    { request: 'write', equip: true },
    { request: 'write', equip: false },
  ])(
    '同一浏览器另一页已确认换章或卸下，旧 $request 回包不反转选择，换章=$equip',
    async ({ request, equip }) => {
      const cloud = new Cloud()
      const local = new Device()
      const a = new PlayerSlot(local, first, cloud)
      a.progress.award('meadow', 3)
      a.refresh()
      expect(a.album.wear('first-light')).toBe(true)
      const sent = gate()
      const delay = gate()
      const hold = async <T extends CloudVersion>(reply: T) => {
        sent.resume()
        await delay.waiting
        return reply
      }
      if (request === 'read') {
        await a.sync()
        const read = cloud.read.bind(cloud)
        vi.spyOn(cloud, 'read').mockImplementationOnce(async (id) => hold(await read(id)))
      } else {
        const write = cloud.write.bind(cloud)
        vi.spyOn(cloud, 'write').mockImplementationOnce(async (...args) => hold(await write(...args)))
      }
      const old = a.sync()
      await sent.waiting
      const b = new PlayerSlot(local, first, cloud)
      expect(b.album.wear(equip ? 'first-trio' : 'first-light', equip)).toBe(true)
      await b.sync()
      const wanted = equip ? 'first-trio' : null
      const stored = () => new PlayerSlot(local, first).album.equipped
      expect(stored()).toBe(wanted)
      delay.resume()
      await old
      expect(stored()).toBe(wanted)
      expect(a.album.equipped).toBe(wanted)
      expect((await cloud.read(first.id)).save?.equipped).toBe(wanted)
      expect(cloud.transfers).toHaveLength(2)
    },
  )

  it('首份验证回包延迟时赢得另一枚炫彩并换章，两份操作只各传一次', async () => {
    const cloud = new Cloud()
    const local = new Device()
    const player = new PlayerSlot(local, first, cloud)
    const written = gate()
    const deliver = gate()
    const write = cloud.write.bind(cloud)
    vi.spyOn(cloud, 'write').mockImplementationOnce(async (...args) => {
      const reply = await write(...args)
      written.resume()
      await deliver.waiting
      return reply
    })
    win(player, trials[0].pass)
    player.album.wear('prism-meadow')
    const pending = player.sync()
    await written.waiting
    win(player, trials[1].pass)
    expect(player.album.wear('prism-falls')).toBe(true)
    const update = player.sync()
    deliver.resume()
    await Promise.all([pending, update])
    const reopened = new PlayerSlot(local, first, cloud)
    await reopened.sync()
    expect(reopened.album.proof).toBeUndefined()
    expect(reopened.album.equipped).toBe('prism-falls')
    expect(cloud.transfers.map((t) => t.proof)).toEqual(['prism-meadow', 'prism-falls'])
    const saved = (await cloud.read(first.id)).save
    expect(saved?.equipped).toBe('prism-falls')
    expect(saved?.medals['prism-meadow'].verified).toBe(true)
    expect(saved?.medals['prism-falls'].verified).toBe(true)
    expect(saved).not.toHaveProperty('proof')
  })

  it.each([false, true])('断线重试先读版本，断线前已提交=%s', async (committed) => {
    const cloud = new Cloud()
    const local = new Device()
    const player = new PlayerSlot(local, first, cloud)
    const write = cloud.write.bind(cloud)
    vi.spyOn(cloud, 'write').mockImplementationOnce(async (...args) => {
      if (committed) await write(...args)
      throw new AccountError('offline', '连接中断')
    })
    win(player, trials[0].pass)
    await expect(player.sync()).rejects.toMatchObject({ code: 'offline' })
    expect(player.state).toContain('中断')
    const reopened = new PlayerSlot(local, first, cloud)
    expect(reopened.album.proof?.id).toBe('prism-meadow')
    await reopened.sync()
    expect(reopened.album.proof).toBeUndefined()
    expect(reopened.album.items().find((item) => item.id === 'prism-meadow')?.verified).toBe(true)
    expect(cloud.transfers.map((r) => r.proof)).toEqual(['prism-meadow'])
    expect((await cloud.read(first.id)).revision).toBe(1)
  })

  it('云端拒绝旧版本两次就停止，保留本地操作证据等待重试', async () => {
    const cloud = new Cloud()
    const write = vi.spyOn(cloud, 'write').mockRejectedValue(new AccountError('revision_conflict', '冲突'))
    const player = new PlayerSlot(new Device(), first, cloud)
    win(player, trials[0].pass)
    await expect(player.sync()).rejects.toMatchObject({ code: 'revision_conflict' })
    expect(write).toHaveBeenCalledTimes(2)
    expect(player.album.proof?.id).toBe('prism-meadow')
  })

  it('不兼容的云端记录不能触发自动覆盖', async () => {
    const calls: string[] = []
    const api = new Accounts(async (action) => {
      calls.push(action)
      return { status: 200, data: { revision: 3, save: { version: 99 } } }
    })
    const player = new PlayerSlot(new Device(), first, api)
    player.progress.award('meadow', 3)
    await expect(player.sync()).rejects.toMatchObject({ code: 'incompatible' })
    expect(calls).toEqual(['readSave'])
    expect(player.progress.profile.stars.meadow).toBe(3)
  })

  it('清除旧账号后送达的写入回包不能重新落盘或改动新账号的续玩', async () => {
    const local = new Device()
    const cloud = new Cloud()
    const written = gate()
    const deliver = gate()
    const write = cloud.write.bind(cloud)
    vi.spyOn(cloud, 'write').mockImplementationOnce(async (...args) => {
      const reply = await write(...args)
      written.resume()
      await deliver.waiting
      return reply
    })
    const a = new PlayerSlot(local, first, cloud)
    win(a, trials[0].pass)
    const pending = a.sync()
    await written.waiting
    a.close(true)
    const b = new PlayerSlot(local, second, cloud)
    leaveCheckpoint(b)
    const before = new Map(local)
    deliver.resume()
    await pending
    expect(new Map(local)).toEqual(before)
    expect(new PlayerSlot(local, first).album.size).toBe(0)
    expect(new PlayerSlot(local, second).checkpoints.load()?.speed).toBe(2)
  })
})

describe('跨页换号和本机身份', () => {
  const accountTransport: Transport = async (action) => {
    if (action === 'login') return { status: 200, data: { user: first } }
    if (action === 'session') return { status: 200, data: { user: null } }
    if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
    if (action === 'logout' || action === 'delete') return { status: 200, data: { ok: true } }
    throw new Error('意外的账号操作')
  }

  it.each(['delete', 'logout'] as const)('另一页 %s 时仅登录标记拒删，排队的胜局不能写回', async (mode) => {
    const local = new Device()
    const a = new PlayerHub(local, accountTransport)
    const b = new PlayerHub(local, accountTransport)
    await a.signIn('login', first.name, '')
    await b.signIn('login', first.name, '')
    const old = a.slot
    const result = new Victory(old, trials[0].pass, 'guo')
    let markerAtCleanup: string | null = null
    local.removeItem = (key) => {
      if (key === lastPlayer) throw new Error('登录标记拒删')
      if (key === old.campKey) markerAtCleanup = local.getItem(lastPlayer)
      local.delete(key)
    }
    const lock = gate()
    const request = vi.fn((_key: string, write: () => void) => lock.waiting.then(write))
    vi.stubGlobal('navigator', { locks: { request } })
    try {
      const saving = result.save()
      expect(request).toHaveBeenCalledOnce()
      await b.change(mode)
      lock.resume()
      await saving
    } finally {
      vi.unstubAllGlobals()
    }
    expect(local.has(old.campKey)).toBe(false)
    expect(local.get(lastPlayer)).toBe('')
    if (mode === 'delete') expect(markerAtCleanup).toBe('')
    expect(a.detachIfChanged()).toBe(true)
    expect(b.slot.user).toBeUndefined()
    expect(b.message).toBe('')
    const stars = new PlayerSlot(local, first).progress.profile.stars
    expect(stars.meadow).toBe(mode === 'logout' ? 3 : undefined)
  })

  it('登录标记拒删后复核时另一页已经换号，保留新账号和游客档案', async () => {
    const local = new Device()
    const hub = new PlayerHub(local, accountTransport)
    hub.slot.progress.award('meadow', 1)
    new PlayerSlot(local, second).progress.award('mill', 2)
    const before = new Map(local)
    await hub.signIn('login', first.name, '')
    hub.slot.progress.award('meadow', 3)
    local.removeItem = (key) => {
      if (key === lastPlayer) {
        local.set(key, second.id)
        throw new Error('登录标记拒删')
      }
      local.delete(key)
    }
    await hub.change('delete')
    expect(new Map(local)).toEqual(before.set(lastPlayer, second.id))
    expect(hub.message).toBe('')
  })

  it('过期会话标记拒删时清空，重载不再尝试恢复该账号', async () => {
    const local = new Device()
    local.set(lastPlayer, first.id)
    local.removeItem = () => {
      throw new Error('登录标记拒删')
    }
    const session = vi.fn(accountTransport)
    const hub = new PlayerHub(local, session)
    await hub.restore()
    expect(hub.message).toContain('登录已过期')
    expect(local.get(lastPlayer)).toBe('')
    await new PlayerHub(local, session).restore()
    expect(session).toHaveBeenCalledOnce()
  })

  it('注销时登录标记既不能删也不能写，仍继续清理并分别提示未清除的内容', async () => {
    const local = new Device()
    const hub = new PlayerHub(local, accountTransport)
    await hub.signIn('login', first.name, '')
    const { campKey } = hub.slot
    hub.slot.readLetter('star-crown')
    hub.slot.progress.award('meadow', 2)
    local.removeItem = (key) => {
      if (key === lastPlayer || key === campKey) throw new Error('拒绝删除')
      local.delete(key)
    }
    local.setItem = (key, value) => {
      if (key === lastPlayer) throw new Error('拒绝写入')
      local.set(key, value)
    }
    await hub.change('delete')
    expect(hub.slot.user).toBeUndefined()
    expect(local.get(lastPlayer)).toBe(first.id)
    expect([...local.keys()]).toEqual([lastPlayer, campKey])
    expect(hub.message).toContain('登录状态')
    expect(hub.message).toContain('离线记录')
  })

  it('恢复账号时另一页已换号，过时的会话回包不能覆盖新的登录标记', async () => {
    const local = new Device()
    let current = first
    const read = gate()
    const deliver = gate()
    const transport: Transport = async (action, _, id) => {
      if (action === 'session') {
        const user = current
        read.resume()
        await deliver.waiting
        return { status: 200, data: { user } }
      }
      if (action === 'login') return { status: 200, data: { user: current } }
      if (action === 'readSave' && id === current.id)
        return { status: 200, data: { revision: 0, save: null } }
      return { status: 403, data: { error: 'player_mismatch', message: '账号发生变化' } }
    }
    await new PlayerHub(local, transport).signIn('login', first.name, '')
    const restored = new PlayerHub(local, transport).restore()
    await read.waiting
    current = second
    await new PlayerHub(local, transport).signIn('login', second.name, '')
    deliver.resume()
    await restored
    const reopened = new PlayerHub(local, transport)
    await reopened.restore()
    expect(reopened.slot.user).toEqual(second)
  })

  it('旧页收到账号变更提示后，不移除另一页刚写入的登录标记', async () => {
    const local = new Device()
    let current = first
    const transport: Transport = async (action, _, id) => {
      if (action === 'session' || action === 'login') return { status: 200, data: { user: current } }
      if (current.id !== id)
        return { status: 403, data: { error: 'player_mismatch', message: '账号发生变化' } }
      if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
      throw new Error('不应写入另一名玩家的进度')
    }
    // 身份由内存端口直接返回，空字符串不对应任何口令。
    const stale = new PlayerHub(local, transport)
    await stale.signIn('login', first.name, '')
    stale.slot.progress.award('meadow', 2)
    current = second
    const owner = new PlayerHub(local, transport)
    await owner.signIn('login', second.name, '')
    expect(await stale.refresh()).toContain('重新登录')
    expect(stale.slot.user).toBeUndefined()
    const reopened = new PlayerHub(local, transport)
    await reopened.restore()
    expect(reopened.slot.user).toEqual(second)
    expect(reopened.slot.progress.profile.stars).toEqual({})
    expect(new PlayerSlot(local, first).progress.profile.stars.meadow).toBe(2)
  })

  it('未同步时普通退出仍保留断点、音量和奖章，重新登录后只上传原账号的数据', async () => {
    const local = new Device()
    const cloud = new Cloud()
    const transport: Transport = async (action, body, id) => {
      if (action === 'login') return { status: 200, data: { user: first } }
      if (action === 'logout') return { status: 200, data: { ok: true } }
      if (id !== first.id) throw new Error('写错玩家')
      if (action === 'readSave') return { status: 200, data: await cloud.read(id) }
      if (action === 'writeSave') {
        const data = body as { revision: number; save: PlayerSave & { proof?: Proof } }
        const { proof, ...save } = data.save
        return { status: 200, data: await cloud.write(id, data.revision, save, proof) }
      }
      throw new Error('其他请求')
    }
    const hub = new PlayerHub(local, transport)
    await hub.signIn('login', first.name, '')
    hub.slot.progress.profile.settings.musicVolume = 0.33
    win(hub.slot, trials[0].pass)
    leaveCheckpoint(hub.slot)
    await hub.change('logout')
    expect(hub.slot.checkpoints.load()).toBeUndefined()
    expect(hub.slot.album.size).toBe(0)
    const reconnect = new PlayerHub(local, transport)
    await reconnect.signIn('login', first.name, '')
    expect(reconnect.slot.checkpoints.load()?.speed).toBe(2)
    expect(reconnect.slot.progress.profile.settings.musicVolume).toBe(0.33)
    expect(reconnect.slot.progress.profile.stars.meadow).toBe(3)
    expect((await cloud.read(first.id)).save?.medals['prism-meadow'].verified).toBe(true)
  })

  it('会话已失效时，显式合并也不能把游客星级先留在前一个账号', async () => {
    const local = new Device()
    const hub = new PlayerHub(local, async (action) => {
      if (action === 'login') return { status: 200, data: { user: first } }
      if (action === 'session') return { status: 200, data: { user: second } }
      if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
      throw new Error('过期会话不应执行写操作')
    })
    hub.slot.progress.award('meadow', 3)
    await hub.signIn('login', first.name, '')
    expect(await hub.adopt()).toContain('重新登录')
    expect(hub.slot.user).toBeUndefined()
    expect(hub.slot.progress.profile.stars.meadow).toBe(3)
    expect(new PlayerSlot(local, first).progress.profile.stars).toEqual({})
  })

  it('另一页注销后，不等跨页事件送达也拒绝旧战斗重新写回', async () => {
    const local = new Device()
    const a = new PlayerHub(local, accountTransport)
    const b = new PlayerHub(local, accountTransport)
    await a.signIn('login', first.name, '')
    await b.signIn('login', first.name, '')
    const stale = b.slot
    await a.change('delete', '')
    stale.progress.award('meadow', 2)
    expect(stale.warning).not.toBe('')
    expect(b.detachIfChanged()).toBe(true)
    expect(b.slot.user).toBeUndefined()
    expect(local.size).toBe(0)
  })

  it('注销清除本机该账号三类数据，同名重建不会复用旧进度，游客保持原样', async () => {
    const local = new Device()
    let current = first
    const transport: Transport = async (action, _, id) => {
      if (action === 'register' || action === 'session') return { status: 200, data: { user: current } }
      if (id !== current.id) throw new Error('操作身份不符')
      if (action === 'delete') return { status: 200, data: { ok: true } }
      if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
      throw new Error('意外的账号操作')
    }
    const hub = new PlayerHub(local, transport)
    hub.slot.progress.award('meadow', 1)
    const guestData = new Map(local)
    await hub.signIn('register', first.name, '')
    win(hub.slot, trials[0].pass)
    leaveCheckpoint(hub.slot)
    expect(hub.slot.album.size).toBeGreaterThan(0)
    await hub.change('delete', '')
    expect(hub.slot.user).toBeUndefined()
    expect(new Map(local)).toEqual(guestData)
    current = { ...first, id: 'new-slot' }
    await hub.signIn('register', first.name, '')
    expect(hub.slot.user?.name).toBe(first.name)
    expect(hub.slot.progress.profile.stars).toEqual({})
    expect(hub.slot.album.size).toBe(0)
    expect(hub.slot.checkpoints.load()).toBeUndefined()
  })
})
