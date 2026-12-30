import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ACHIEVEMENTS } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { readMedalProof } from '../src/player/proof'
import { isPlayerSave, newSave, type Proof } from '../src/player/schema'
import { prismProofs, prismTrials } from '../tools/achievement-trials'
import { validateSave } from '../tools/validate-save'
import { verifyMedal } from '../tools/verify-medal'
import { classicPrisms } from './classic-records'

const earlier = Date.UTC(2025, 2, 1)
const later = Date.UTC(2025, 6, 1)

describe('云端只合并可识别的游戏进度', () => {
  it('各关保留最高星，旅程只认合并后的成绩，普通挑战进度取大不累加', () => {
    const old = newSave()
    old.stars = { meadow: 3, mill: 2, brook: 1 }
    old.medals = {
      'honey-harvest': { value: 3 },
      'firefly-parade': { value: 3, earnedAt: later },
      'second-spring': { value: 2, earnedAt: earlier },
    }
    const next = newSave()
    next.stars = { meadow: 1, mill: 3, hive: 2, falls: 3 }
    next.medals = {
      'first-light': { value: 1 },
      'forest-sky': { value: 30, earnedAt: earlier },
      'honey-harvest': { value: 2 },
      'firefly-parade': { value: 3, earnedAt: earlier },
      'second-spring': { value: 2, earnedAt: later },
    }
    next.equipped = 'forest-sky'
    const originals = structuredClone([old, next])
    const merged = validateSave(next, old)
    expect(isPlayerSave(merged)).toBe(true)
    expect(merged.stars).toEqual({ meadow: 3, mill: 3, brook: 1, hive: 2, falls: 3 })
    expect(merged.medals['morning-trail']).toEqual({ value: 5 })
    expect(merged.medals['forest-sky']).toEqual({ value: 12 })
    expect(merged.equipped).toBeNull()
    expect(merged.medals['honey-harvest']).toEqual({ value: 3 })
    expect(merged.medals['firefly-parade']).toEqual({ value: 3, earnedAt: earlier })
    expect(merged.medals['second-spring']).toEqual({ value: 2, earnedAt: earlier })
    expect(validateSave(next, merged)).toEqual(merged)
    expect([old, next]).toEqual(originals)
  })

  it('保留旧档无日期的成就，忽略不合理的日期，不丢星级和普通佩戴', () => {
    const next = newSave()
    next.stars = { meadow: 3 }
    next.medals = {
      'first-light': { value: 1, earnedAt: Date.now() + 86_400_000 },
      'honey-harvest': { value: 4, earnedAt: 1_700_000_000 },
    }
    next.equipped = 'honey-harvest'
    const merged = validateSave(next, null)
    expect(merged.stars).toEqual(next.stars)
    expect(merged.medals['first-light']).toEqual({ value: 1 })
    expect(merged.medals['first-trio']).toEqual({ value: 3 })
    expect(merged.medals['honey-harvest']).toEqual({ value: 4 })
    expect(merged.equipped).toBe(next.equipped)
    next.equipped = null
    expect(validateSave(next, merged).equipped).toBeNull()
  })

  it('不兼容的输入和旧档都拒绝，避免丢失无法识别的值', () => {
    const save = newSave()
    for (const invalid of [
      undefined,
      false,
      [],
      { ...save, version: 2 },
      { ...save, stars: { meadow: 4 } },
      { ...save, stars: { draft: 1 } },
      { ...save, medals: { 'first-light': { value: 2 } } },
      { ...save, equipped: 'first-light' },
      { ...save, replay: [] },
    ]) {
      expect(() => validateSave(invalid, save)).toThrow()
      expect(() => validateSave(save, invalid)).toThrow()
    }
    expect(() => validateSave(null, save)).toThrow()
    expect(save).toEqual(newSave())
  })
})

it('原版六项炫彩按原关卡和获胜步号复算，保留原佩戴与获得时间', () => {
  let previous = newSave()
  for (const proof of classicPrisms) {
    const { id, levelId } = proof
    expect(readMedalProof(proof, { id, levelId })?.level).toBe(CLASSIC_LEVELS.find((l) => l.id === levelId))
    const next = newSave()
    next.medals[id] = { value: 1, earnedAt: earlier }
    next.equipped = id
    previous = validateSave({ ...next, proof }, previous)
    expect(previous.medals[id]).toEqual({ value: 1, earnedAt: earlier, verified: true })
    expect(previous.equipped).toBe(id)
    expect(previous).not.toHaveProperty('proof')
  }
  expect(Object.keys(previous.medals)).toHaveLength(6)
})

describe('炫彩记录只用于单次复算', () => {
  let proofs: Proof[]
  beforeAll(() => {
    proofs = prismProofs()
  })

  it('客户端标记和本地佩戴不能直接授予炫彩，其余进度照常保存', () => {
    const next = newSave()
    next.stars = { meadow: 3 }
    for (const { id } of proofs) next.medals[id] = { value: 1, verified: true, earnedAt: earlier }
    next.equipped = proofs[0].id
    const merged = validateSave(next, null)
    expect(merged.equipped).toBeNull()
    for (const { id } of proofs) expect(merged.medals[id]).toBeUndefined()
    expect(merged.stars.meadow).toBe(3)
    expect(merged.medals['first-light']).toEqual({ value: 1 })
  })

  it('逐次实证六枚炫彩，每轮只新增本项，历史不降级，不存操作原文', () => {
    const ids = ACHIEVEMENTS.filter((item) => item.tier === 'prism').map((item) => item.id)
    expect(ids).toHaveLength(6)
    expect(proofs.map((proof) => proof.id).sort()).toEqual(ids.sort())
    expect(proofs.every((proof) => proof.version === 5)).toBe(true)
    let previous = newSave()
    for (const [index, proof] of proofs.entries()) {
      const next = newSave()
      for (const id of ids) next.medals[id] = { value: 1, verified: false, earnedAt: earlier }
      next.equipped = proof.id
      const merged = validateSave({ ...next, proof }, previous)
      expect(isPlayerSave(merged)).toBe(true)
      expect(merged.medals[proof.id]).toEqual({ value: 1, verified: true, earnedAt: earlier })
      expect(merged.equipped).toBe(proof.id)
      expect(Object.keys(merged.medals)).toHaveLength(index + 1)
      expect(merged.stars).toEqual({})
      expect(merged).not.toHaveProperty('proof')
      expect(JSON.stringify(merged)).not.toContain('record')
      previous = merged
    }
    expect(validateSave(newSave(), previous).medals).toEqual(previous.medals)
  })

  it('逐项核对真实相邻反例，虽已通关，差一步也会整份拒绝', () => {
    for (const { miss } of prismTrials(10086)) {
      const id = `prism-${miss.level.id}`
      const proof = {
        version: 5,
        id,
        levelId: miss.level.id,
        seed: miss.seed,
        tick: miss.tick,
        record: miss.record,
      }
      const next = newSave()
      next.stars[miss.level.id] = miss.stars
      next.medals[id] = { value: 1, verified: true }
      expect(() => validateSave({ ...next, proof }, null)).toThrow('未通过复算')
    }
  })

  it('石窟旧爆栗炮和新版电萤枝只属于对应塔池，换版或去掉新版标记不能通过', () => {
    const old = classicPrisms.find((p) => p.levelId === 'grotto')
    const current = proofs.find((p) => p.levelId === 'grotto')
    if (!old || !current) throw new Error('缺少石窟炫彩记录')
    const { version, ...unmarked } = current
    expect(version).toBe(5)
    expect(() => validateSave({ ...newSave(), proof: { ...old, version } }, null)).toThrow('未通过复算')
    expect(() => validateSave({ ...newSave(), proof: unmarked }, null)).toThrow('未通过复算')
  })

  it('新旧证明各自只走一套规则，失败不尝试另一代', () => {
    for (const proof of [...classicPrisms, ...proofs]) {
      const { id, levelId } = proof
      const item = { id, levelId, target: 1 }
      const levels = proof.version === 5 ? LEVELS : CLASSIC_LEVELS
      const level = levels.find((l) => l.id === levelId)
      const judge = vi.fn((_stars: unknown, game?: { level: unknown }) => ({
        [id]: Number(game?.level !== level),
      }))
      expect(verifyMedal(proof, item, judge)).toBe(false)
      expect(judge).toHaveBeenCalledTimes(1)
      expect(judge.mock.calls[0][1]?.level).toBe(level)
    }
  })

  it('已有标记由旧档决定，合法重复证明不再推进模拟，不能改写授予日期', () => {
    const proof = proofs[0]
    const old = newSave()
    old.medals[proof.id] = { value: 1, verified: true, earnedAt: later }
    const next = newSave()
    next.medals[proof.id] = { value: 1, earnedAt: earlier }
    const step = vi.spyOn(Battle.prototype, 'step')
    try {
      expect(validateSave({ ...next, proof }, old)).toEqual(old)
      expect(step).not.toHaveBeenCalled()
      expect(() => validateSave({ ...next, proof: { ...proof, seed: 9 } }, old)).toThrow()
      expect(() => validateSave({ ...next, proof: { ...proof, version: 4 } }, old)).toThrow()
      expect(validateSave({ ...next, proof: classicPrisms[0] }, old)).toEqual(old)
      expect(step).not.toHaveBeenCalled()
    } finally {
      step.mockRestore()
    }
  })

  it('一次只受理一项，拒绝错误编号、普通成就、异关和无法复算的记录', () => {
    const old = newSave()
    old.stars.meadow = 2
    const source = proofs[0]
    for (const proof of [
      null,
      undefined,
      proofs,
      { ...source, id: 'unknown' },
      { ...source, id: 'first-light' },
      { ...source, levelId: 'mill' },
      { ...source, tick: source.tick + 1 },
      { ...source, record: [] },
    ])
      expect(() => validateSave({ ...newSave(), proof }, old)).toThrow()
    expect(old).toEqual({ ...newSave(), stars: { meadow: 2 } })
  })
})
