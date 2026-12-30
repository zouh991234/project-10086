import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { AccountError, type CloudPort } from '../src/player/client'
import type { CloudVersion, PlayerSave, Proof } from '../src/player/schema'
import { type LocalPort, PlayerSlot } from '../src/player/slot'
import { prismTrials } from '../tools/achievement-trials'
import { validateSave } from '../tools/validate-save'

const user = { id: 'sync-player', name: 'traveller' }
const meadowId = 'prism-meadow'
const fallsId = 'prism-falls'
let meadow: Battle
let falls: Battle
let longRun: Battle
let nextRun: Battle

// 用同一套获胜操作重打。在开波前暂停若干次，模拟超过云端复算上限的合法对局。
function replay(game: Battle, pauses: number) {
  const next = new Battle(game.level, game.seed)
  for (let n = 0; n < pauses; n++) {
    if (!next.command({ op: 'pause' }).ok || !next.command({ op: 'resume' }).ok)
      throw new Error('暂停或继续失败')
  }
  let cursor = 0
  for (let tick = 0; tick < game.tick; tick++) {
    while (game.record[cursor]?.tick === tick) {
      if (!next.command(game.record[cursor++].command).ok) throw new Error('重放失败')
    }
    next.step()
    next.drain()
  }
  expect(next.phase).toBe('won')
  expect(next.stars).toBe(3)
  return next
}

beforeAll(() => {
  const trials = prismTrials(10086)
  meadow = trials[0].pass
  falls = trials[1].pass
  longRun = replay(meadow, 512)
  nextRun = replay(meadow, 1)
})

function device() {
  const files = new Map<string, string>()
  const local: LocalPort = {
    keys: () => files.keys(),
    getItem: (key) => files.get(key) ?? null,
    setItem: (key, value) => files.set(key, value),
    removeItem: (key) => files.delete(key),
  }
  let remote: CloudVersion = { revision: 0, save: null }
  const write = vi.fn(async (_id: string, revision: number, save: PlayerSave, proof?: Proof) => {
    if (revision !== remote.revision) throw new AccountError('revision_conflict', '版本冲突')
    const merged = validateSave(proof ? { ...save, proof } : save, remote.save)
    remote = { revision: revision + 1, save: merged }
    return structuredClone(remote)
  })
  const cloud: CloudPort = { read: async () => structuredClone(remote), write }
  const reopen = () => new PlayerSlot(local, user, cloud)
  return { files, reopen, player: reopen(), write, saved: () => remote.save }
}

function win(slot: PlayerSlot, game: Battle) {
  slot.progress.award(game.level.id, game.stars)
  slot.album.award(slot.progress.profile.stars, game)
}

async function pinOrdinary(slot: PlayerSlot) {
  slot.progress.award('meadow', 1)
  slot.refresh()
  expect(slot.album.wear('first-light')).toBe(true)
  await slot.sync()
}

describe('炫彩与普通进度的同步边界', () => {
  it('长局只在本机佩戴，重载不空写；重新达成后恢复验证并同步名片', async () => {
    const { player, reopen, saved, write } = device()
    await pinOrdinary(player)
    expect(longRun.record.length).toBeGreaterThan(1024)
    win(player, longRun)
    expect(player.album.wear(meadowId)).toBe(true)
    await player.sync()
    expect(player.warning).toBe('')
    expect(player.syncWarning).toContain('仅在本机')
    expect(player.state).toContain('重新达成')
    expect(saved()?.stars.meadow).toBe(3)
    expect(saved()?.equipped).toBe('first-light')
    expect(saved()?.medals[meadowId]).toBeUndefined()
    expect(write.mock.calls[1][2].medals[meadowId]).toBeUndefined()
    const again = reopen()
    await again.sync()
    expect(write).toHaveBeenCalledTimes(2)
    expect(again.album.equipped).toBe(meadowId)
    expect(again.syncWarning).toContain('一萤守草甸')
    win(again, meadow)
    await again.sync()
    expect(saved()?.medals[meadowId].verified).toBe(true)
    expect(saved()?.equipped).toBe(meadowId)
    expect(again.syncWarning).toBe('')
    expect(again.state).toBe('已同步')
  })

  it('一枚证明被拒，保留本机成就、普通星章和下一枚有效证明；跨页重试不重新发旧局', async () => {
    const { player, reopen, write, saved } = device()
    await pinOrdinary(player)
    win(player, meadow)
    win(player, falls)
    player.album.wear(fallsId)
    const other = reopen()
    write.mockRejectedValueOnce(new AccountError('invalid_save', '复算失败'))
    await player.sync()
    expect(write.mock.calls.map(([, , , proof]) => proof?.id)).toEqual([
      undefined,
      meadowId,
      undefined,
      fallsId,
    ])
    expect(write.mock.calls[1][2].equipped).toBe('first-light')
    expect(write.mock.calls[2][2].equipped).toBe('first-light')
    expect(saved()?.equipped).toBe(fallsId)
    expect(saved()?.medals[fallsId].verified).toBe(true)
    expect(saved()?.medals[meadowId]).toBeUndefined()
    expect(saved()?.stars).toEqual({ meadow: 3, falls: 3 })
    expect(player.syncWarning).toContain('一萤守草甸')
    await other.sync()
    await reopen().sync()
    expect(write).toHaveBeenCalledTimes(4)
    expect(other.album.items().find((m) => m.id === meadowId)?.value).toBe(1)
    expect(other.album.proof).toBeUndefined()
  })

  it('普通进度也未能提交时保留原始证明，联网后可完成验证', async () => {
    const { player, reopen, write, saved } = device()
    win(player, meadow)
    write.mockRejectedValueOnce(new AccountError('invalid_save', '存档未通过'))
    write.mockRejectedValueOnce(new AccountError('offline', '连接中断'))
    await expect(player.sync()).rejects.toMatchObject({ code: 'offline' })
    expect(player.syncWarning).toBe('连接中断')
    expect(player.warning).toBe('')
    expect(reopen().album.proof?.id).toBe(meadowId)
    await player.sync()
    expect(player.syncWarning).toBe('')
    expect(saved()?.medals[meadowId].verified).toBe(true)
  })

  it.each([true, false])('旧局被拒时已有新局，同页达成=%s，保留最新一局', async (samePage) => {
    const { player, reopen, write, saved } = device()
    win(player, meadow)
    const again = samePage ? player : reopen()
    write.mockImplementationOnce(async () => {
      win(again, nextRun)
      throw new AccountError('invalid_save', '旧局未通过')
    })
    await player.sync()
    expect(saved()?.medals[meadowId].verified).toBe(true)
    expect(write.mock.calls.at(-1)?.[3]?.record).toEqual(nextRun.record)
    expect(player.syncWarning).toBe('')
  })

  it('同一套操作再次达成，旧回包不会撤下新局；普通重试不重复提交', async () => {
    const { player, write, saved } = device()
    win(player, meadow)
    write.mockImplementationOnce(async () => {
      win(player, meadow)
      throw new AccountError('invalid_save', '旧局未通过')
    })
    await player.sync()
    await player.sync()
    expect(write.mock.calls.filter(([, , , proof]) => proof)).toHaveLength(2)
    expect(saved()?.medals[meadowId].verified).toBe(true)
    expect(player.syncWarning).toBe('')
  })

  it('服务仅认可普通成绩时保留本机炫彩，不反复增加远端版本', async () => {
    const { player, write, saved } = device()
    win(player, meadow)
    write.mockImplementationOnce((id, revision, save) => write(id, revision, save))
    await player.sync()
    const calls = write.mock.calls.length
    expect(saved()?.stars.meadow).toBe(3)
    expect(saved()?.medals[meadowId]).toBeUndefined()
    expect(player.album.proof).toBeUndefined()
    expect(player.syncWarning).toContain('仅在本机')
    await player.sync()
    expect(write).toHaveBeenCalledTimes(calls)
  })

  it('普通进度补交发生版本冲突，重读后保留另一端名片，证明不再重复发送', async () => {
    const { player, write, saved } = device()
    win(player, meadow)
    player.album.wear(meadowId)
    write.mockRejectedValueOnce(new AccountError('invalid_save', '复算失败'))
    write.mockImplementationOnce(async () => {
      const remote = device().player
      await pinOrdinary(remote)
      await write(user.id, 0, remote.album.snapshot(remote.progress.profile.stars))
      throw new AccountError('revision_conflict', '其他设备已同步')
    })
    await player.sync()
    expect(write.mock.calls.filter(([, , , proof]) => proof)).toHaveLength(1)
    expect(saved()?.equipped).toBe('first-light')
    expect(saved()?.stars.meadow).toBe(3)
    expect(player.album.equipped).toBe(meadowId)
    expect(player.syncWarning).toContain('重新达成')
  })

  it('账号已关闭后送达的拒绝不能补交或重新落盘', async () => {
    const { player, files, write } = device()
    win(player, meadow)
    write.mockImplementationOnce(async () => {
      player.close(true)
      throw new AccountError('invalid_save', '复算失败')
    })
    await player.sync()
    expect(files.size).toBe(0)
    expect(write).toHaveBeenCalledTimes(1)
  })
})
