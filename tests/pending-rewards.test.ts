import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { campDay } from '../src/camp/collection'
import { CAMP_KEY } from '../src/camp/store'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HERO_COOLDOWN } from '../src/core/hero'
import { HZ } from '../src/core/types'
import type { Transport } from '../src/player/client'
import { PlayerHub } from '../src/player/hub'
import { PENDING_REWARDS_PREFIX } from '../src/player/pending-rewards'
import { type LocalPort, PlayerSlot, personalStore } from '../src/player/slot'
import { Victory } from '../src/player/victory'
import { RUN_KEY } from '../src/storage/checkpoint'
import { campaign } from '../tools/campaign-plans'
import { invest } from '../tools/strategies'

const before = Date.UTC(2026, 11, 29, 15, 59)
const after = before + 120_000
const first = { hero: 'guo', levelId: 'meadow', wonAt: before }
const second = { hero: 'xu', levelId: 'mill', wonAt: after }
const account = { id: 'player-a', name: 'tester_A' }
const watch = 'project10086.watch'

const transport: Transport = async (action, body) => {
  if (action === 'login') return { status: 200, data: { user: account } }
  if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
  if (action === 'writeSave' && body && 'save' in body)
    return { status: 200, data: { revision: 1, save: body.save } }
  if (action === 'logout' || action === 'delete') return { status: 200, data: { ok: true } }
  throw new Error('意外的账号操作')
}

class Device extends Map<string, string> implements LocalPort {
  blocked = ''
  writes: string[] = []

  getItem(key: string) {
    return this.get(key) ?? null
  }

  setItem(key: string, value: string) {
    if (key === this.blocked) throw new Error('无法写入')
    this.writes.push(key)
    this.set(key, value)
  }

  removeItem(key: string) {
    if (key === this.blocked) throw new Error('无法清理')
    this.delete(key)
  }
}

function stored(win: object) {
  return JSON.stringify({ version: 1, ...win })
}

function keyOf(win: typeof first) {
  return `project10086.pendingRewards.${win.wonAt}.${win.hero}.${win.levelId}`
}

const firstKey = keyOf(first)
const secondKey = keyOf(second)
const personalKey = `project10086.player.${account.id}.${firstKey.slice('project10086.'.length)}`

function holdLock(alreadyPaid = false) {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const request = vi.fn(async (key: string, write: () => void) => {
    expect(key).toBe(CAMP_KEY)
    if (!alreadyPaid) await wait
    write()
    if (alreadyPaid) await wait
  })
  vi.stubGlobal('navigator', { locks: { request } })
  return { release, request }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(before)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// 保存能续玩的末波，再用真实战斗胜利来触发星级、奖章和小队结算。
function win(slot: PlayerSlot) {
  const hero = slot.camp.state.hero
  const game = new Battle(LEVELS[0], 10086, 'current', hero)
  const plan = campaign.meadow[0]
  invest(game, plan)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  while (game.wave < 10 && game.phase !== 'lost') {
    if (game.tick % HZ === 0) invest(game, plan)
    game.step()
  }
  slot.saveRun(game, 2, 'pod-pair')
  expect(slot.checkpoints.isCurrent(game)).toBe(true)
  while (game.phase === 'active') game.step()
  expect(game.phase).toBe('won')
  return new Victory(slot, game, hero)
}

function mill(slot: PlayerSlot) {
  const hero = slot.camp.state.hero
  const game = new Battle(LEVELS[1], 10086, 'current', hero)
  expect(game.command({ op: 'build', site: 4, kind: 'pod' }).ok).toBe(true)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  for (let step = 0; step < 120; step++) game.step()
  expect(game.command({ op: 'hero', hero }).ok).toBe(true)
  expect(game.command({ op: 'pause' }).ok).toBe(true)
  return game
}

test.each(['login', 'logout'] as const)('第二关保存后 %s，重进只补原玩家的首胜和亲守', async (mode) => {
  const local = new Device()
  const hub = new PlayerHub(local, transport)
  if (mode === 'logout') await hub.signIn('login', account.name, '')
  const slot = hub.slot
  const key = slot.user ? personalKey : firstKey
  const gate = holdLock()
  const old = win(slot)
  const saving = old.save()
  expect(local.get(key)).toBe(stored(first))
  expect(slot.pendingWin).toBe(false)
  old.clearIfSaved()
  const next = mill(slot)
  slot.saveRun(next, 2, 'quill-row')
  slot.saveRun(next, 2, 'quill-row')
  expect(local.get(key)).toBe(stored(first))
  expect(local.writes.filter((item) => item === key)).toHaveLength(1)
  expect(local.writes.indexOf(key)).toBeLessThan(local.writes.lastIndexOf(slot.runKey))
  const run = local.get(slot.runKey)
  expect(slot.checkpoints.isCurrent(next)).toBe(true)
  if (mode === 'login') await hub.signIn('login', account.name, '')
  else await hub.change('logout')
  expect(slot.isClosed).toBe(true)
  const snapshot = new Map(local)
  gate.release()
  await saving
  await old.save(true)
  expect(await slot.recoverRewards()).toBe(0)
  expect(await hub.slot.recoverRewards()).toBe(0)
  expect(new Map(local)).toEqual(snapshot)
  expect(gate.request).toHaveBeenCalledTimes(1)
  vi.mocked(Date.now).mockReturnValue(after)
  if (mode === 'login') await hub.change('logout')
  else await hub.signIn('login', account.name, '')
  const back = hub.slot
  expect(back.camp.state.dew).toBe(0)
  expect(back.camp.apply({ type: 'hero', hero: 'xu' }).ok).toBe(true)
  expect(await back.recoverRewards()).toBe(2)
  expect(await back.recoverRewards()).toBe(0)
  expect(gate.request).toHaveBeenCalledTimes(2)
  expect(local.has(key)).toBe(false)
  expect(back.camp.state).toMatchObject({
    hero: 'xu',
    dew: 2,
    wins: { guo: ['meadow'], xu: [] },
    lastWin: campDay(before),
  })
  expect(local.get(back.runKey)).toBe(run)
  const restored = back.checkpoints.load()
  expect(restored).toMatchObject({ speed: 2, tracking: 'quill-row' })
  expect(restored?.game.level.id).toBe('mill')
  expect(restored?.game.tick).toBe(120)
  expect(restored?.game.hero).toMatchObject({ id: 'guo', readyAt: 120 + HERO_COOLDOWN })
  expect(restored?.game.towers).toMatchObject([{ site: 4, kind: 'pod' }])
})

test.each([false, true])('获胜等锁前已有凭据，到账即清理，无需等回调结束（已到账=%s）', async (paid) => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock(paid)
  expect(await slot.recoverRewards()).toBe(0)
  expect(gate.request).not.toHaveBeenCalled()
  const old = win(slot)
  const saving = old.save()
  expect(local.has(firstKey)).toBe(!paid)
  if (paid) slot.saveRun(mill(slot), 2)
  gate.release()
  await saving
  expect(slot.camp.state.dew).toBe(2)
  expect(local.writes.filter((key) => key === firstKey)).toHaveLength(1)
  expect(local.has(firstKey)).toBe(false)
  expect(slot.checkpoints.load()?.game.level.id).toBe(paid ? 'mill' : undefined)
})

test.each(['retry', 'paid'] as const)(
  '待发记录拒写先保留旧断点，暂停中 %s 后可补存第二关',
  async (mode) => {
    const local = new Device()
    const slot = new PlayerSlot(local)
    const gate = holdLock()
    local.blocked = firstKey
    const saving = win(slot).save()
    const original = local.get(RUN_KEY)
    const mark = local.get(watch)
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }), clearTimeout() {}, setTimeout() {} })
    vi.stubGlobal('document', { querySelector: () => ({ classList: { toggle() {} }, dataset: {} }) })
    const { Session } = await import('../src/ui/session')
    const game = mill(slot)
    const session: InstanceType<typeof Session> = Object.assign(Object.create(Session.prototype), {
      slot,
      game,
      speed: 2,
      resize() {},
    })
    session.trackMedal('quill-row')
    expect(slot.pendingWin).toBe(true)
    expect(slot.canRetryWin).toBe(true)
    expect(slot.warning).toContain('星露')
    slot.retryWin()
    expect(session.saveDeferredRun()).toBe(false)
    expect(local.get(RUN_KEY)).toBe(original)
    expect(local.get(watch)).toBe(mark)
    if (mode === 'retry') {
      local.blocked = ''
      slot.retryWin()
      expect(local.get(firstKey)).toBe(stored(first))
    } else {
      gate.release()
      await saving
    }
    expect(slot.pendingWin).toBe(false)
    expect(slot.canRetryWin).toBe(false)
    expect(slot.warning).toBe('')
    expect(session.saveDeferredRun()).toBe(true)
    expect(session.saveDeferredRun()).toBe(false)
    expect(slot.checkpoints.isCurrent(game)).toBe(true)
    const current = local.get(RUN_KEY)
    gate.release()
    await saving
    expect(local.has(firstKey)).toBe(false)
    expect(slot.camp.state.dew).toBe(2)
    expect(local.get(RUN_KEY)).toBe(current)
    expect(slot.checkpoints.load()).toMatchObject({ tracking: 'quill-row', speed: 2 })
  },
)

test('注销时一个键清理失败仍清除其余键，保留游客与其他账号并提示', async () => {
  const local = new Device()
  const hub = new PlayerHub(local, transport)
  await hub.signIn('login', account.name, '')
  const prefix = 'project10086.player.player-a.'
  local.set(firstKey, stored(first))
  const otherKey = personalKey.replace('player-a.', 'other.')
  local.set(otherKey, stored(first))
  for (const key of ['camp', 'notices', 'profile', 'run', 'medals', 'watch'])
    local.set(prefix + key, '原账号')
  const scoped = personalStore(local, account.id)
  scoped.setItem(firstKey, stored(first))
  scoped.setItem(secondKey, stored(second))
  local.blocked = personalKey
  await hub.change('delete')
  expect(hub.message).toContain('未能清理')
  expect(hub.slot.user).toBeUndefined()
  expect([...local.keys()].filter((key) => key.startsWith(prefix))).toEqual([local.blocked])
  expect(local.get(firstKey)).toBe(stored(first))
  expect(local.get(otherKey)).toBe(stored(first))
})

test('同一把锁前连续跨日获胜，换回玩家按获胜顺序逐笔补发', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock()
  const a = win(slot).save()
  vi.mocked(Date.now).mockReturnValue(after)
  const b = win(slot).save()
  slot.saveRun(mill(slot), 2)
  const later = { ...first, wonAt: after }
  expect(local.get(firstKey)).toBe(stored(first))
  expect(local.get(keyOf(later))).toBe(stored(later))
  slot.close()
  gate.release()
  await Promise.all([a, b])
  // 让枚举顺序与获胜时间相反，不得少发前一日首胜或重发亲守。
  local.delete(firstKey)
  local.set(firstKey, stored(first))
  const back = new PlayerSlot(local)
  expect(await back.recoverRewards()).toBe(3)
  expect(back.camp.state).toMatchObject({
    revision: 2,
    dew: 3,
    wins: { guo: ['meadow'] },
    lastWin: campDay(after),
  })
  expect(local.has(firstKey)).toBe(false)
  expect(local.has(keyOf(later))).toBe(false)
  expect(back.checkpoints.load()?.game.level.id).toBe('mill')
})

test('次日首胜已在别页领取，旧记录只补原英雄首次亲守，不倒写日期', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  slot.progress.award(first.levelId, 2)
  slot.camp.apply({ type: 'win', hero: 'xu', levelId: 'mill' }, after)
  local.set(firstKey, stored(first))
  vi.mocked(Date.now).mockReturnValue(after)
  holdLock().release()
  expect(await slot.recoverRewards()).toBe(1)
  expect(slot.camp.state).toMatchObject({ dew: 3, lastWin: campDay(after), wins: { guo: ['meadow'] } })
  expect(local.has(firstKey)).toBe(false)
})

test.each(['victory', 'recovery'] as const)(
  '别页在 %s 等锁或落盘时追加的记录不得被旧回调删除',
  async (source) => {
    const local = new Device()
    const slot = new PlayerSlot(local)
    const gate = holdLock()
    let pending: Promise<unknown>
    if (source === 'victory') {
      pending = win(slot).save()
      slot.saveRun(mill(slot), 2)
    } else {
      slot.progress.award(first.levelId, 2)
      local.set(firstKey, stored(first))
      pending = slot.recoverRewards()
    }
    vi.mocked(Date.now).mockReturnValue(after)
    const other = new PlayerSlot(local)
    other.progress.award(second.levelId, 2)
    local.set(secondKey, stored(second))
    const extra = { ...first, hero: 'wei', wonAt: after }
    const save = local.setItem.bind(local)
    vi.spyOn(local, 'setItem').mockImplementation((key, value) => {
      save(key, value)
      if (key === CAMP_KEY) local.set(keyOf(extra), stored(extra))
    })
    gate.release()
    await pending
    expect(local.has(firstKey)).toBe(false)
    expect(local.get(secondKey)).toBe(stored(second))
    expect(local.get(keyOf(extra))).toBe(stored(extra))
    expect(slot.camp.state.dew).toBe(2)
    vi.mocked(local.setItem).mockRestore()
    expect(await other.recoverRewards()).toBe(3)
    expect(other.camp.state).toMatchObject({ dew: 5, revision: 3, lastWin: campDay(after) })
    expect(local.has(secondKey)).toBe(false)
    expect(local.has(keyOf(extra))).toBe(false)
  },
)

test('两页排队补同一笔时只到账一次，过期页面不重复报到账', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  slot.progress.award(first.levelId, 2)
  local.set(firstKey, stored(first))
  const gate = holdLock()
  const a = slot.recoverRewards()
  const b = new PlayerSlot(local).recoverRewards()
  gate.release()
  expect(await Promise.all([a, b])).toEqual([2, 0])
  expect(new PlayerSlot(local).camp.state).toMatchObject({ dew: 2, revision: 1 })
})

test('待发记录仍在排队时注销，只清本账号，旧补发不能重建已删的键', async () => {
  const local = new Device()
  const hub = new PlayerHub(local, transport)
  const other = new PlayerHub(local, transport)
  await hub.signIn('login', account.name, '')
  await other.signIn('login', account.name, '')
  hub.slot.progress.award(first.levelId, 2)
  local.set(personalKey, stored(first))
  const gate = holdLock()
  const pending = hub.slot.recoverRewards()
  await other.change('delete')
  gate.release()
  expect(await pending).toBe(0)
  expect(hub.detachIfChanged()).toBe(true)
  expect(local.size).toBe(0)
})

test('奖励写入中途失败，保留未支付部分，清理失败后重进也不重复支付', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  slot.progress.award(first.levelId, 2)
  slot.progress.award(second.levelId, 2)
  vi.mocked(Date.now).mockReturnValue(after)
  holdLock().release()
  local.set(firstKey, stored(first))
  local.set(secondKey, stored(second))
  const save = local.setItem.bind(local)
  vi.spyOn(local, 'setItem').mockImplementation((key, value) => {
    save(key, value)
    if (key === CAMP_KEY) local.blocked = CAMP_KEY
  })
  expect(await slot.recoverRewards()).toBe(2)
  expect(local.has(firstKey)).toBe(false)
  expect(local.get(secondKey)).toBe(stored(second))
  expect(slot.warning).not.toBe('')
  vi.mocked(local.setItem).mockRestore()
  local.blocked = secondKey
  expect(await slot.recoverRewards()).toBe(2)
  expect(slot.pendingWin).toBe(false)
  expect(slot.canRetryWin).toBe(false)
  expect(slot.warning).toContain('星露已到账，待发记录未能清理')
  expect(local.get(secondKey)).toBe(stored(second))
  local.blocked = ''
  const back = new PlayerSlot(local)
  expect(await back.recoverRewards()).toBe(0)
  expect(back.camp.state).toMatchObject({ dew: 4, revision: 2 })
  expect(local.has(secondKey)).toBe(false)
})

test.each([
  ['坏 JSON', firstKey, '{'],
  ['未来版本', firstKey, JSON.stringify({ version: 2, ...first })],
  ['键名与正文不一致', firstKey, stored({ ...first, hero: 'xu' })],
  ['额外奖励数字', firstKey, stored({ ...first, dew: 9999 })],
  ['未知英雄', firstKey.replace('.guo.', '.other.'), stored({ ...first, hero: 'other' })],
  ['未招募英雄', firstKey.replace('.guo.', '.king.'), stored({ ...first, hero: 'king' })],
  ['未知关卡', firstKey.replace('meadow', 'other'), stored({ ...first, levelId: 'other' })],
  ['本机未通关', firstKey.replace('meadow', 'mill'), stored({ ...first, levelId: 'mill' })],
  ['负时间', keyOf({ ...first, wonAt: -1 }), stored({ ...first, wonAt: -1 })],
  ['将来时间', keyOf({ ...first, wonAt: after }), stored({ ...first, wonAt: after })],
  ['长度超限', firstKey, ' '.repeat(8192) + stored(first)],
])('待发记录%s，原文保留并提示，不伪造奖励', async (_, key, raw) => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  slot.progress.award(first.levelId, 2)
  local.set(key, raw)
  holdLock().release()
  expect(await slot.recoverRewards()).toBe(0)
  expect(local.has(CAMP_KEY)).toBe(false)
  expect(local.get(key)).toBe(raw)
  expect(slot.warning).not.toBe('')
  expect(slot.pendingWin).toBe(false)
})

test('同一胜局已由别页保护，即使当前不能追加也可保存后续战斗', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock()
  local.set(firstKey, stored(first))
  local.blocked = firstKey
  const saving = win(slot).save()
  const game = mill(slot)
  slot.saveRun(game, 2)
  expect(slot.pendingWin).toBe(false)
  expect(slot.checkpoints.isCurrent(game)).toBe(true)
  local.blocked = ''
  gate.release()
  await saving
  expect(slot.camp.state.dew).toBe(2)
  expect(local.has(firstKey)).toBe(false)
})

test('别页已退出但通知未送达，旧账号不能清除已入账的待发条目', async () => {
  const local = new Device()
  const hub = new PlayerHub(local, transport)
  const other = new PlayerHub(local, transport)
  await hub.signIn('login', account.name, '')
  await other.signIn('login', account.name, '')
  hub.slot.progress.award(first.levelId, 2)
  local.set(personalKey, stored(first))
  const gate = holdLock()
  const recovering = hub.slot.recoverRewards()
  expect(other.slot.camp.apply({ type: 'win', hero: 'guo', levelId: 'meadow' }).ok).toBe(true)
  await other.change('logout')
  const beforeRelease = new Map(local)
  gate.release()
  expect(await recovering).toBe(0)
  expect(new Map(local)).toEqual(beforeRelease)
  expect(hub.detachIfChanged()).toBe(true)
})

test('前一日小队拒写，直接开下一局跨日获胜，先补前日再结算新首胜', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock()
  gate.release()
  local.blocked = CAMP_KEY
  const old = win(slot)
  await old.save()
  await old.save(true)
  expect(old.canRetry).toBe(true)
  vi.mocked(Date.now).mockReturnValue(after)
  const current = win(slot)
  expect(local.get(firstKey)).toBe(stored(first))
  local.blocked = ''
  await current.save()
  expect(slot.camp.state).toMatchObject({ dew: 3, revision: 2, lastWin: campDay(after) })
  expect(current.reward?.dew).toBe(1)
  expect(await slot.recoverRewards()).toBe(0)
  expect(local.has(firstKey)).toBe(false)
})

test('账号奖励已支付但清理失败，保留原文，重进无须排锁即可回收', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local, account)
  const key = personalKey
  const gate = holdLock()
  gate.release()
  slot.progress.award(first.levelId, 2)
  local.set(key, stored(first))
  const remove = vi.spyOn(local, 'removeItem').mockImplementationOnce(() => {
    throw new Error('清理失败')
  })
  expect(await slot.recoverRewards()).toBe(2)
  expect(slot.warning).toContain('星露已到账，待发记录未能清理')
  expect(slot.pendingWin).toBe(false)
  expect(slot.canRetryWin).toBe(false)
  expect(local.get(key)).toBe(stored(first))
  remove.mockRestore()
  const back = new PlayerSlot(local, account)
  expect(await back.recoverRewards()).toBe(0)
  expect(back.warning).toBe('')
  expect(back.camp.state).toMatchObject({ dew: 2, revision: 1 })
  expect(local.has(key)).toBe(false)
  expect(gate.request).toHaveBeenCalledTimes(1)
})

test('补前日奖励暂时失败，不让后一天越过它记账，原地重试按两天各发一次', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  holdLock().release()
  slot.progress.award(first.levelId, 2)
  local.set(firstKey, stored(first))
  vi.mocked(Date.now).mockReturnValue(after)
  const current = win(slot)
  vi.spyOn(local, 'setItem').mockImplementationOnce(() => {
    throw new Error('首笔写入失败')
  })
  await current.save()
  expect(current.canRetry).toBe(true)
  expect(local.has(CAMP_KEY)).toBe(false)
  expect(local.get(firstKey)).toBe(stored(first))
  await current.save(true)
  expect(slot.warning).toBe('')
  expect(slot.camp.state).toMatchObject({ dew: 3, revision: 2, lastWin: campDay(after) })
  expect(current.reward?.dew).toBe(1)
  expect(local.has(firstKey)).toBe(false)
})

test('前日待发已保存，次日同英雄同关只拒写主档，恢复后两日首胜都能领取', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  holdLock().release()
  local.blocked = CAMP_KEY
  const old = win(slot)
  await old.save()
  await old.save(true)
  expect(old.canRetry).toBe(true)
  vi.mocked(Date.now).mockReturnValue(after)
  local.blocked = 'project10086.profile'
  const current = win(slot)
  const checkpoint = local.get(RUN_KEY)
  expect(local.get(firstKey)).toBe(stored(first))
  expect(slot.progress.canRetryWin).toBe(true)
  expect(slot.album.pendingWin).toBe(false)
  await current.save()
  expect(current.canRetry).toBe(true)
  expect(current.reward).toBeUndefined()
  expect(local.has(CAMP_KEY)).toBe(false)
  expect(local.get(firstKey)).toBe(stored(first))
  expect(local.get(RUN_KEY)).toBe(checkpoint)
  local.blocked = ''
  await current.save(true)
  await current.save(true)
  expect(slot.camp.state).toMatchObject({
    dew: 3,
    revision: 2,
    lastWin: campDay(after),
    wins: { guo: ['meadow'] },
  })
  expect(current.reward?.dew).toBe(1)
  expect(current.canRetry).toBe(false)
  expect(slot.warning).toBe('')
  expect(local.has(firstKey)).toBe(false)
  expect(local.has(RUN_KEY)).toBe(false)
})

test.each([
  ['格式损坏', firstKey, '{'],
  ['未招募英雄', firstKey.replace('.guo.', '.king.'), stored({ ...first, hero: 'king' })],
  ['没有通关记录', firstKey.replace('meadow', 'mill'), stored({ ...first, levelId: 'mill' })],
])('旧记录%s，保留原文并提示，不阻断正常胜局', async (_, key, raw) => {
  const local = new Device()
  local.set(key, raw)
  const slot = new PlayerSlot(local)
  holdLock().release()
  vi.mocked(Date.now).mockReturnValue(after)
  const current = win(slot)
  await current.save()
  expect(current.reward?.dew).toBe(2)
  expect(current.canRetry).toBe(false)
  expect(local.get(key)).toBe(raw)
  expect(slot.warning).not.toBe('')
  expect(slot.camp.state).toMatchObject({ dew: 2, revision: 1, lastWin: campDay(after) })
})

test('甲页胜局排队，乙页接替断点另开麦丘后甲页关闭，重载仍能补发并续玩麦丘', async () => {
  const local = new Device()
  const a = new PlayerSlot(local)
  const gate = holdLock()
  const saving = win(a).save()
  const b = new PlayerSlot(local)
  expect(b.checkpoints.load()?.game.level.id).toBe('meadow')
  b.saveRun(mill(b), 2, 'quill-row')
  const next = local.get(RUN_KEY)
  expect(next && JSON.parse(next).levelId).toBe('mill')
  a.close()
  b.close()
  gate.release()
  await saving
  const back = new PlayerSlot(local)
  expect(await back.recoverRewards()).toBe(2)
  expect(await back.recoverRewards()).toBe(0)
  expect(back.camp.state.wins.guo).toEqual(['meadow'])
  expect(local.get(RUN_KEY)).toBe(next)
  const run = back.checkpoints.load()
  expect(run).toMatchObject({ speed: 2, tracking: 'quill-row' })
  expect(run?.game.level.id).toBe('mill')
  expect(run?.game.tick).toBe(120)
})

test('甲页读完待发记录即将删除时，乙页保存次日胜局和新断点，两笔都能到账', async () => {
  const local = new Device()
  const a = new PlayerSlot(local)
  const gateA = holdLock()
  const savingA = win(a).save()
  a.saveRun(mill(a), 2)
  const b = new PlayerSlot(local)
  expect(b.checkpoints.load()?.game.level.id).toBe('mill')
  const gateB = holdLock()
  const remove = local.removeItem.bind(local)
  let savingB: Promise<void> | undefined
  let inserted = false
  vi.spyOn(local, 'removeItem').mockImplementation((key) => {
    if (key === firstKey && !inserted) {
      inserted = true
      vi.mocked(Date.now).mockReturnValue(after)
      savingB = win(b).save()
      b.saveRun(mill(b), 2, 'quill-row')
      b.close()
    }
    remove(key)
  })
  gateA.release()
  await savingA
  expect(savingB).toBeDefined()
  expect(gateB.request).toHaveBeenCalledTimes(1)
  expect(local.has(firstKey)).toBe(false)
  expect(local.get(keyOf({ ...first, wonAt: after }))).toBe(stored({ ...first, wonAt: after }))
  gateB.release()
  await savingB
  const back = new PlayerSlot(local)
  expect(back.camp.state.dew).toBe(2)
  expect(await back.recoverRewards()).toBe(1)
  expect(back.camp.state).toMatchObject({ dew: 3, revision: 2, lastWin: campDay(after) })
  expect(back.checkpoints.load()?.tracking).toBe('quill-row')
})

test.each([true, false])('保留末波断点，自动补领与直接续完同日只发两份（先补领=%s）', async (recover) => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock()
  const pending = win(slot).save()
  const run = local.get(RUN_KEY)
  const mark = local.get(watch)
  expect(local.get(firstKey)).toBe(stored(first))
  slot.close()
  gate.release()
  await pending
  const back = new PlayerSlot(local)
  vi.mocked(Date.now).mockReturnValue(before + 30_000)
  if (recover) expect(await back.recoverRewards()).toBe(2)
  expect(local.get(RUN_KEY)).toBe(run)
  expect(local.get(watch)).toBe(mark)
  const restored = back.checkpoints.load()
  if (!restored) throw new Error('没有保留原局断点')
  while (restored.game.phase === 'active') restored.game.step()
  expect(restored.game.phase).toBe('won')
  const replay = new Victory(back, restored.game, 'guo')
  await replay.save()
  expect(replay.reward?.dew).toBe(recover ? undefined : 2)
  expect(back.camp.state).toMatchObject({ dew: 2, revision: 1, wins: { guo: ['meadow'] } })
  expect([...local.keys()].filter((key) => key.startsWith(PENDING_REWARDS_PREFIX))).toEqual([])
  expect(local.has(RUN_KEY)).toBe(false)
})

test('只枚举当前玩家的待发记录，保留其他账号和游客的独立记录', async () => {
  const local = new Device()
  local.set(firstKey, stored(first))
  local.set(personalKey, stored(first))
  const other = personalKey.replace('player-a.', 'player-aa.')
  local.set(other, '其他账号原文')
  local.set('unrelated', '无关记录')
  const slot = new PlayerSlot(local, account)
  slot.progress.award(first.levelId, 2)
  const keys = [...personalStore(local, account.id).keys()]
  expect(keys).toEqual([firstKey, 'project10086.profile'])
  const get = vi.spyOn(local, 'getItem')
  holdLock().release()
  expect(await slot.recoverRewards()).toBe(2)
  expect(get).not.toHaveBeenCalledWith(firstKey)
  expect(get).not.toHaveBeenCalledWith(other)
  expect(get).not.toHaveBeenCalledWith('unrelated')
  expect(local.get(firstKey)).toBe(stored(first))
  expect(local.get(other)).toBe('其他账号原文')
  expect(local.has(personalKey)).toBe(false)
})

test('超过 64 笔保留全部原文，合法新胜局仍能正常结算', async () => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  slot.progress.award(first.levelId, 2)
  for (let i = 1; i <= 65; i++) {
    const older = { ...first, wonAt: before - i }
    local.set(keyOf(older), stored(older))
  }
  const gate = holdLock()
  const snapshot = new Map(local)
  expect(await slot.recoverRewards()).toBe(0)
  expect(slot.warning).toContain('过多')
  expect(new Map(local)).toEqual(snapshot)
  expect(gate.request).not.toHaveBeenCalled()
  gate.release()
  const current = win(slot)
  await current.save()
  expect(current.reward?.dew).toBe(2)
  expect(slot.pendingWin).toBe(false)
  expect([...local.keys()].filter((key) => key.startsWith(PENDING_REWARDS_PREFIX))).toHaveLength(65)
})

test('注销时无法枚举待发记录仍清常用档案，并向账号入口报告未清理', async () => {
  const local = new Device()
  const hub = new PlayerHub(local, transport)
  await hub.signIn('login', account.name, '')
  const previous = hub.slot
  const scoped = personalStore(local, account.id)
  for (const suffix of ['camp', 'notices', 'profile', 'run', 'medals', 'watch'])
    scoped.setItem(`project10086.${suffix}`, '原账号')
  local.set(personalKey, stored(first))
  let closedAtScan = false
  vi.spyOn(local, 'keys').mockImplementationOnce(() => {
    closedAtScan = previous.isClosed
    throw new Error('无法枚举')
  })
  await hub.change('delete')
  expect(closedAtScan).toBe(true)
  expect(previous.isClosed).toBe(true)
  expect(hub.message).toContain('未能清理')
  expect([...local.keys()]).toEqual([personalKey])
})

test.each(['胜局', '重进'] as const)(
  '%s 等锁时别页才补上前日记录，持锁后要按两天的顺序发放',
  async (path) => {
    const local = new Device()
    const slot = new PlayerSlot(local)
    const gate = holdLock()
    vi.mocked(Date.now).mockReturnValue(after)
    const later = { ...first, wonAt: after }
    if (path === '重进') {
      slot.progress.award(first.levelId, 2)
      local.set(keyOf(later), stored(later))
    }
    const current = path === '胜局' ? win(slot) : undefined
    const saving = current ? current.save() : slot.recoverRewards()
    expect(gate.request).toHaveBeenCalledTimes(1)
    local.set(firstKey, stored(first))
    gate.release()
    const credited = await saving
    expect(slot.camp.state).toMatchObject({ dew: 3, revision: 2, lastWin: campDay(after) })
    if (current) expect(current.reward?.dew).toBe(1)
    else expect(credited).toBe(3)
    expect(local.has(firstKey)).toBe(false)
    expect(local.has(keyOf(later))).toBe(false)
  },
)

test.each([
  ['胜局', 'getItem'],
  ['胜局', 'keys'],
  ['重进', 'getItem'],
  ['重进', 'keys'],
])('%s 持锁时 %s 临时失败，不能越过前日待发，恢复后两日各得一次首胜', async (path, failure) => {
  const local = new Device()
  const slot = new PlayerSlot(local)
  const gate = holdLock()
  local.set(firstKey, stored(first))
  vi.mocked(Date.now).mockReturnValue(after)
  const later = { ...first, wonAt: after }
  if (path === '重进') {
    slot.progress.award(first.levelId, 2)
    local.set(keyOf(later), stored(later))
  }
  const current = path === '胜局' ? win(slot) : undefined
  const saving = current ? current.save() : slot.recoverRewards()
  expect(gate.request).toHaveBeenCalledTimes(1)
  const nextKey = keyOf(later)
  const checkpoint = local.get(RUN_KEY)
  if (failure === 'keys') {
    vi.spyOn(local, 'keys').mockImplementationOnce(() => {
      throw new Error('暂时无法枚举')
    })
  } else {
    const read = local.getItem.bind(local)
    let failed = false
    vi.spyOn(local, 'getItem').mockImplementation((key) => {
      if (key === firstKey && !failed) {
        failed = true
        throw new Error('暂时无法读取前日记录')
      }
      return read(key)
    })
  }
  gate.release()
  const credited = await saving
  expect(local.has(CAMP_KEY)).toBe(false)
  if (current) {
    expect(current.reward).toBeUndefined()
    expect(current.canRetry).toBe(true)
  } else expect(credited).toBe(0)
  expect(slot.warning).toContain('读取')
  expect(local.get(firstKey)).toBe(stored(first))
  expect(local.has(nextKey)).toBe(true)
  expect(local.get(RUN_KEY)).toBe(checkpoint)
  if (current) {
    await current.save(true)
    await current.save(true)
    expect(current.reward?.dew).toBe(1)
  } else {
    expect(await slot.recoverRewards()).toBe(3)
    expect(await slot.recoverRewards()).toBe(0)
  }
  expect(slot.camp.state).toMatchObject({ dew: 3, revision: 2, lastWin: campDay(after) })
  expect(slot.warning).toBe('')
  expect(local.has(firstKey)).toBe(false)
  expect(local.has(nextKey)).toBe(false)
})
