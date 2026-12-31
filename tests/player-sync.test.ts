import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { AccountError, type CloudPort } from '../src/player/client'
import type { CloudVersion, PlayerSave, Proof } from '../src/player/schema'
import { type LocalPort, PlayerSlot } from '../src/player/slot'
import { prismTrials } from '../tools/achievement-trials'
import { validateSave } from '../tools/validate-save'
import { classicPrisms } from './classic-records'

const user = { id: 'sync-player', name: 'traveller' }
const meadowId = 'prism-meadow'
const fallsId = 'prism-falls'
let meadow: Battle
let classicMeadow: Battle
let falls: Battle
let grotto: Battle
let longRun: Battle
let nextRun: Battle

// 用同一套获胜操作重打。在开波前暂停若干次，模拟超过云端复算上限的合法对局。
function replay(
  game: Pick<Battle, 'level' | 'seed' | 'tick' | 'record'>,
  pauses: number,
  rules: 'current' | 'classic' = 'current',
) {
  const next = new Battle(game.level, game.seed, rules)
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
  classicMeadow = replay({ ...classicPrisms[0], level: meadow.level }, 0, 'classic')
  falls = trials[1].pass
  grotto = trials[2].pass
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
  let remote: CloudVersion = { revision: 0, save: null, proofVersion: 5 }
  const write = vi.fn(async (_id: string, revision: number, save: PlayerSave, proof?: Proof) => {
    if (revision !== remote.revision) throw new AccountError('revision_conflict', '版本冲突')
    const merged = validateSave(proof ? { ...save, proof } : save, remote.save)
    remote = { revision: revision + 1, save: merged, proofVersion: 5 }
    return structuredClone(remote)
  })
  const cloud: CloudPort = { read: async () => structuredClone(remote), write }
  const reopen = () => new PlayerSlot(local, user, cloud)
  return { files, reopen, player: reopen(), cloud, write, saved: () => remote.save }
}

// 格式能读、结束步比原胜局晚一步，真实复算器会拒绝。
function invalidClassic(files: Map<string, string>) {
  const original = classicPrisms[2]
  const proof = { ...original, tick: original.tick + 1 }
  files.set(
    `project10086.player.${user.id}.medals`,
    JSON.stringify({
      version: 1,
      medals: { [proof.id]: { value: 1 }, 'first-trio': { value: 3 } },
      proofs: { [proof.id]: proof },
      equipped: null,
      pinChanged: false,
    }),
  )
  return proof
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

  it('经典证明被拒后先补交普通成绩，再验证下一枚，跨页重试不重新发旧局', async () => {
    const { player, reopen, write, saved } = device()
    await pinOrdinary(player)
    win(player, classicMeadow)
    expect(player.album.proof).toEqual(classicPrisms[0])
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

  it('经典证明被拒时另一页反复换佩戴，同一内容只提交和复算一次', async () => {
    const { player, files, write, reopen, saved } = device()
    const original = invalidClassic(files)
    player.progress.award('grotto', 3)
    const other = reopen()
    const put = write.getMockImplementation()
    if (!put) throw new Error('缺少写入实现')
    let attempts = 0
    write.mockImplementation(async (...args) => {
      const [, , save, proof] = args
      if (!proof) return put(...args)
      attempts++
      if (attempts > 5) throw new Error('重复复算未停止')
      expect(proof).toEqual(original)
      expect(() => validateSave({ ...save, proof }, saved())).toThrow('未通过复算')
      if (attempts <= 4) expect(other.album.wear('first-trio', attempts % 2 === 1)).toBe(true)
      throw new AccountError('invalid_save', '复算失败')
    })
    const step = vi.spyOn(Battle.prototype, 'step')
    try {
      await player.sync()
      await reopen().sync()
      expect(attempts).toBe(1)
      expect(step).toHaveBeenCalledTimes(5313)
    } finally {
      step.mockRestore()
    }
    expect(reopen().album.proof).toBeUndefined()
    expect(saved()?.equipped).toBe('first-trio')
    expect(player.syncWarning).toContain('重新达成')
  })

  it('无效经典证明等待拒收时另一页达成新版石窟，保留并上传新胜局', async () => {
    const { player, files, write, reopen, saved } = device()
    const original = invalidClassic(files)
    const other = reopen()
    let replacement: Proof | undefined
    const put = write.getMockImplementation()
    if (!put) throw new Error('缺少写入实现')
    write.mockImplementation(async (...args) => {
      const [, , save, proof] = args
      if (proof?.tick !== original.tick) return put(...args)
      expect(() => validateSave({ ...save, proof }, saved())).toThrow('未通过复算')
      if (!replacement) {
        win(other, grotto)
        replacement = reopen().album.proof
      }
      if (write.mock.calls.length > 5) throw new Error('重复提交')
      throw new AccountError('invalid_save', '经典局复算失败')
    })
    await player.sync()
    expect(replacement).toMatchObject({ version: 5, tick: 4540 })
    expect(write.mock.calls.flatMap((call) => (call[3] ? [call[3].tick] : []))).toEqual([5313, 4540])
    expect(saved()?.medals['prism-grotto'].verified).toBe(true)
    expect(reopen().album.proof).toBeUndefined()
    expect(player.syncWarning).toBe('')
  })

  it('经典证明换了字段顺序仍是同一份内容，拒收后不再复算', async () => {
    const { player, files, write, reopen, saved } = device()
    const original = invalidClassic(files)
    const key = `project10086.player.${user.id}.medals`
    write.mockImplementationOnce(async (_id, _revision, save, proof) => {
      expect(() => validateSave({ ...save, proof }, saved())).toThrow('未通过复算')
      const cabinet = JSON.parse(files.get(key) ?? '{}')
      const record = original.record.map(({ tick, command }) => ({
        command: Object.fromEntries(Object.entries(command).reverse()), tick,
      }))
      const { id, levelId, seed, tick } = original
      cabinet.proofs[original.id] = { record, tick, seed, levelId, id }
      files.set(key, JSON.stringify(cabinet))
      throw new AccountError('invalid_save', '复算失败')
    })
    await player.sync()
    expect(write.mock.calls.filter((call) => call[3])).toHaveLength(1)
    expect(reopen().album.proof).toBeUndefined()
  })

  it('同一枚奖章连续收到未确认的成功回包，另一页又换新胜局，本轮最多两次', async () => {
    const { player, write, reopen, saved } = device()
    win(player, meadow)
    const other = reopen()
    const put = write.getMockImplementation()
    if (!put) throw new Error('缺少写入实现')
    let submitted = 0
    write.mockImplementation(async (id, revision, save) => {
      if (++submitted > 2) throw new Error('相同输入再次提交')
      win(other, submitted === 1 ? nextRun : meadow)
      return put(id, revision, save)
    })
    await player.sync()
    expect(submitted).toBe(2)
    expect(saved()?.stars.meadow).toBe(3)
    expect(player.syncWarning).toContain('重试')
    expect(reopen().album.proof?.record).toEqual(meadow.record)
    write.mockImplementation(put)
    await player.sync()
    expect(saved()?.medals[meadowId].verified).toBe(true)
    expect(reopen().album.proof).toBeUndefined()
  })

  it('读档后服务回退，拒收新版证明仍能补交普通成绩，恢复后只验证一次', async () => {
    const { player, reopen, cloud, write, saved } = device()
    win(player, meadow)
    const proof = player.album.proof
    const read = cloud.read
    const next = vi.spyOn(cloud, 'read')
    next.mockImplementationOnce(read)
    next.mockResolvedValueOnce({ revision: 0, save: null })
    const put = write.getMockImplementation()
    if (!put) throw new Error('缺少写入实现')
    write.mockRejectedValueOnce(new AccountError('invalid_save', '旧服务未识别新版证明'))
    write.mockImplementationOnce(async (...args) => {
      const { revision, save } = await put(...args)
      return { revision, save }
    })
    await player.sync()
    expect(saved()?.stars.meadow).toBe(3)
    expect(saved()?.medals[meadowId]).toBeUndefined()
    expect(write.mock.calls.map((args) => args[3])).toEqual([proof, undefined])
    const again = reopen()
    expect(again.album.proof).toEqual(proof)
    await again.sync()
    expect(write).toHaveBeenCalledTimes(3)
    expect(saved()?.medals[meadowId].verified).toBe(true)
    expect(again.album.proof).toBeUndefined()
  })

  it('新版读取、旧版拒收、再读新版时保留原始证明，稳定后补传且不空写', async () => {
    const { player, reopen, write, saved } = device()
    win(player, grotto)
    const proof = player.album.proof
    expect(proof).toMatchObject({ id: 'prism-grotto', version: 5, tick: 4540 })
    await write(user.id, 0, player.album.upload(player.progress.profile.stars, null))
    write.mockClear()
    write.mockRejectedValueOnce(new AccountError('invalid_save', '存档内容无效'))
    await player.sync()
    expect(write).toHaveBeenCalledTimes(1)
    expect(saved()?.medals['prism-grotto']).toBeUndefined()
    const later = reopen()
    expect(later.album.proof).toEqual(proof)
    expect(player.syncWarning).toContain('重试')
    await later.sync()
    await later.sync()
    expect(write.mock.calls.map((call) => call[3])).toEqual([proof, proof])
    expect(saved()?.medals['prism-grotto'].verified).toBe(true)
    expect(reopen().album.proof).toBeUndefined()
  })

  it('本轮跳过被拒的新版证明，继续同步普通成绩和另一枚炫彩，下一轮仅补传原局', async () => {
    const { player, write, saved, reopen } = device()
    win(player, grotto)
    const first = player.album.proof
    win(player, falls)
    write.mockRejectedValueOnce(new AccountError('invalid_save', '存档内容无效'))
    await player.sync()
    expect(write.mock.calls.map((call) => call[3]?.id)).toEqual(['prism-grotto', fallsId])
    expect(saved()?.stars).toEqual({ grotto: 3, falls: 3 })
    expect(saved()?.medals[fallsId].verified).toBe(true)
    expect(saved()?.medals['prism-grotto']).toBeUndefined()
    expect(player.syncWarning).toContain('重试')
    const later = reopen()
    expect(later.album.proof).toEqual(first)
    await later.sync()
    expect(write.mock.calls.at(-1)?.[3]).toEqual(first)
    expect(write).toHaveBeenCalledTimes(3)
    expect(later.syncWarning).toBe('')
  })

  it('等待拒绝回包时另一页只更换佩戴，复读同一证明不会在本轮再次提交', async () => {
    const { player, write, saved, reopen } = device()
    win(player, grotto)
    const proof = player.album.proof
    const other = reopen()
    write.mockImplementationOnce(async () => {
      expect(other.album.wear('first-trio')).toBe(true)
      throw new AccountError('invalid_save', '存档内容无效')
    })
    await player.sync()
    expect(write.mock.calls.map((call) => call[3]?.id)).toEqual(['prism-grotto', undefined])
    expect(saved()?.equipped).toBe('first-trio')
    expect(reopen().album.proof).toEqual(proof)
    await player.sync()
    expect(saved()?.medals['prism-grotto'].verified).toBe(true)
    expect(write).toHaveBeenCalledTimes(3)
  })

  it('写入端一直不支持新版时每轮只交一次原局，不重复保存普通成绩', async () => {
    const { player, write, saved, reopen } = device()
    win(player, grotto)
    const proof = player.album.proof
    const put = write.getMockImplementation()
    if (!put) throw new Error('缺少写入实现')
    write.mockImplementation(async (...args) => {
      if (args[3]) throw new AccountError('invalid_save', '存档内容无效')
      return put(...args)
    })
    for (const page of [player, reopen()]) {
      await page.sync()
      expect(page.syncWarning).toContain('重试')
      expect(page.album.proof).toEqual(proof)
    }
    expect(write.mock.calls.map((call) => call[3])).toEqual([proof, undefined, proof])
    expect(saved()?.stars.grotto).toBe(3)
    expect(reopen().album.proof).toEqual(proof)
  })

  it('新版证明与普通进度都被拒时显示真实失败，保留原证明且不循环重传', async () => {
    const { player, write, reopen } = device()
    win(player, grotto)
    const proof = player.album.proof
    const error = new AccountError('invalid_save', '普通进度无法保存')
    write.mockRejectedValueOnce(new AccountError('invalid_save', '存档内容无效'))
    write.mockRejectedValueOnce(error)
    await expect(player.sync()).rejects.toBe(error)
    expect(player.syncWarning).toBe(error.message)
    expect(write.mock.calls.map((call) => call[3])).toEqual([proof, undefined])
    expect(reopen().album.proof).toEqual(proof)
  })

  it('同一枚新版炫彩在等待时反复重打且连续被拒，本轮只补交一次新局并报告失败', async () => {
    const { player, write, reopen } = device()
    win(player, meadow)
    const error = new AccountError('invalid_save', '验证未完成')
    write.mockImplementation(async () => {
      if (write.mock.calls.length > 2) throw new Error('重复提交')
      win(player, nextRun)
      throw error
    })
    await expect(player.sync()).rejects.toBe(error)
    expect(write).toHaveBeenCalledTimes(2)
    expect(reopen().album.proof?.record).toEqual(nextRun.record)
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

  it('经典证明被拒后补交普通进度发生冲突，重读保留另一端名片且不重复发送', async () => {
    const { player, write, saved } = device()
    win(player, classicMeadow)
    expect(player.album.proof).toEqual(classicPrisms[0])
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
