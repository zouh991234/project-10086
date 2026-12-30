import { afterEach, expect, test, vi } from 'vitest'
import { campDay } from '../src/camp/collection'
import { CAMP_KEY } from '../src/camp/store'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { HZ } from '../src/core/types'
import type { Transport } from '../src/player/client'
import { PlayerHub } from '../src/player/hub'
import { type LocalPort, PlayerSlot } from '../src/player/slot'
import { Victory } from '../src/player/victory'
import { RUN_KEY } from '../src/storage/checkpoint'
import { campaign } from '../tools/campaign-plans'
import { invest } from '../tools/strategies'

const watch = 'project10086.watch'
const player = { id: 'slot-a', name: 'player_one' }
const transport: Transport = async (action) => {
  if (action === 'login') return { status: 200, data: { user: player } }
  if (action === 'readSave') return { status: 200, data: { revision: 0, save: null } }
  if (action === 'logout' || action === 'delete') return { status: 200, data: { ok: true } }
  throw new Error('意外的账号操作')
}

function device() {
  const files = new Map<string, string>()
  const local: LocalPort = {
    keys: () => files.keys(),
    getItem: (key) => files.get(key) ?? null,
    setItem: (key, value) => files.set(key, value),
    removeItem: (key) => files.delete(key),
  }
  return { files, local, hub: new PlayerHub(local, transport) }
}

// 只控制宿主交还写锁的时机，实际结算仍走 writeCamp 和小队存档。
function holdCamp(afterWrite = false) {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const locks = {
    async request(_key: string, write: () => void) {
      if (!afterWrite) await wait
      write()
      if (afterWrite) await wait
    },
  }
  vi.stubGlobal('navigator', { locks })
  return release
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function win(slot: PlayerSlot, game = new Battle(LEVELS[0], 10086, 'current', 'guo')) {
  const plan = campaign.meadow[0]
  invest(game, plan)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  while (game.wave < 10 && game.phase !== 'lost') {
    if (game.tick % HZ === 0) invest(game, plan)
    game.step()
  }
  slot.checkpoints.save(game, 2, 'pod-pair')
  expect(slot.checkpoints.isCurrent(game)).toBe(true)
  return finish(slot, game)
}

function finish(slot: PlayerSlot, game: Battle) {
  while (game.phase === 'active') game.step()
  expect(game.phase).toBe('won')
  const result = new Victory(slot, game, 'guo')
  expect(slot.progress.profile.stars.meadow).toBeGreaterThan(0)
  expect(slot.album.size).toBeGreaterThan(0)
  return result
}

test.each([false, true])('游客胜利后登录，旧回调不清断点，游客续玩只领一次（已入账=%s）', async (paid) => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 29, 15))
  const { files, hub } = device()
  const release = holdCamp(paid)
  const old = win(hub.slot)
  const saving = old.save()
  expect(hub.slot.pendingWin).toBe(false)
  expect(files.has(CAMP_KEY)).toBe(paid)
  const run = files.get(RUN_KEY)
  const mark = files.get(watch)
  await hub.signIn('login', player.name, '')
  expect(hub.slot.checkpoints.load()).toBeUndefined()
  release()
  await saving
  old.clearIfSaved()
  expect(files.get(RUN_KEY)).toBe(run)
  expect(files.get(watch)).toBe(mark)
  expect(files.has(hub.slot.campKey)).toBe(false)
  expect(hub.slot.progress.profile.stars).toEqual({})
  expect(hub.slot.album.size).toBe(0)

  await hub.change('logout')
  const restored = hub.slot.checkpoints.load()
  if (!restored) throw new Error('游客胜局断点丢失')
  expect(restored).toMatchObject({ tracking: 'pod-pair', speed: 2 })
  const retry = finish(hub.slot, restored.game)
  await retry.save()
  await retry.save(true)
  expect(retry.warning).toBe('')
  expect(retry.reward?.dew).toBe(paid ? undefined : 2)
  expect(hub.slot.camp.state).toMatchObject({ revision: 1, dew: 2, wins: { guo: ['meadow'] } })
  expect(files.has(RUN_KEY)).toBe(false)
  expect(files.has(watch)).toBe(false)
})

test.each(['logout', 'delete'] as const)(
  '账号胜利排队时 %s，迟到回调不能改动原账号和游客',
  async (mode) => {
    const { files, hub } = device()
    await hub.signIn('login', player.name, '')
    const release = holdCamp()
    const account = hub.slot
    const old = win(account)
    const saving = old.save()
    await hub.change(mode)
    expect(files.has(account.runKey)).toBe(mode === 'logout')
    if (mode === 'delete') expect(files.size).toBe(0)
    win(hub.slot)
    const before = new Map(files)
    release()
    await saving
    await old.save(true)
    old.clearIfSaved()
    expect(files).toEqual(before)
    expect(old.canRetry).toBe(false)
  },
)

test('另一页注销后，旧页在收到通知前后都不能重建账号档案', async () => {
  const { files, hub, local } = device()
  const other = new PlayerHub(local, transport)
  await hub.signIn('login', player.name, '')
  await other.signIn('login', player.name, '')
  const release = holdCamp()
  const old = win(hub.slot)
  const saving = old.save()
  await other.change('delete')
  release()
  await saving
  expect(files.size).toBe(0)
  expect(hub.detachIfChanged()).toBe(true)
  await old.save(true)
  expect(files.size).toBe(0)
  expect(old.canRetry).toBe(false)
})

test.each([false, true])(
  '换人后仍按本局英雄发奖，只清仍归本局的断点（已重新载入=%s）',
  async (reloaded) => {
    const { files, hub } = device()
    const slot = hub.slot
    const release = holdCamp()
    const result = win(slot)
    const saving = result.save()
    const run = files.get(RUN_KEY)
    expect(slot.camp.apply({ type: 'hero', hero: 'xu' }).ok).toBe(true)
    if (reloaded) expect(slot.checkpoints.load()?.tracking).toBe('pod-pair')
    release()
    await saving
    await result.save(true)
    expect(result.reward?.dew).toBe(2)
    expect(slot.camp.state).toMatchObject({
      revision: 2,
      hero: 'xu',
      dew: 2,
      wins: { guo: ['meadow'], xu: [] },
    })
    expect(files.get(RUN_KEY)).toBe(reloaded ? run : undefined)
    expect(files.has(watch)).toBe(reloaded)
  },
)

test('没有守灯人的旧局跨日重试，仍按获胜日和本局出战人领一次奖励', async () => {
  const { files, hub } = device()
  const beforeMidnight = Date.UTC(2026, 11, 29, 15, 59)
  const now = vi.spyOn(Date, 'now').mockReturnValue(beforeMidnight)
  const release = holdCamp()
  const result = win(hub.slot, new Battle(LEVELS[0]))
  const run = files.get(RUN_KEY)
  const saving = result.save()
  files.set(CAMP_KEY, '{')
  release()
  await saving
  expect(result.canRetry).toBe(true)
  expect(files.get(RUN_KEY)).toBe(run)
  files.delete(CAMP_KEY)
  now.mockReturnValue(beforeMidnight + 120_000)
  await result.save(true)
  await result.save(true)
  expect(result.canRetry).toBe(false)
  expect(hub.slot.camp.state).toMatchObject({ lastWin: campDay(beforeMidnight), revision: 1, dew: 2 })
  expect(files.has(RUN_KEY)).toBe(false)
})

test('注销前未存下的成绩和奖章，旧战报重试不能写回', async () => {
  const { files, local } = device()
  const slot = new PlayerSlot(local, player)
  const release = holdCamp()
  const write = local.setItem
  local.setItem = (key, value) => {
    if (key.endsWith('.profile') || key.endsWith('.medals')) throw new Error('空间不足')
    write(key, value)
  }
  const old = win(slot)
  expect(slot.pendingWin).toBe(true)
  slot.close(true)
  local.setItem = write
  release()
  await old.save(true)
  slot.retryWin()
  expect(files.size).toBe(0)
  expect(slot.canRetryWin).toBe(false)
  expect(old.canRetry).toBe(false)
})
