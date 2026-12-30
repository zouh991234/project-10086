import { describe, expect, it, vi } from 'vitest'
import { LEVELS } from '../src/core/content'
import type { Combat, Level, RecordEntry } from '../src/core/types'
import { campaign } from '../tools/campaign-plans'
import { meadowPlans, simulate } from '../tools/strategies'
import { type MedalProof, verifyMedal } from '../tools/verify-medal'

function proofOf(level: Level, plan = campaign[level.id][0]): MedalProof {
  const run = simulate(level, plan)
  return {
    version: 5,
    id: 'perfect',
    levelId: level.id,
    seed: run.seed,
    tick: run.ticks,
    record: run.record,
  }
}

function evaluate(stars: Readonly<Record<string, number>>, game?: Combat) {
  return { perfect: game?.phase === 'won' ? stars[game.level.id] : 0 }
}

describe('炫彩成就的单局复算', () => {
  for (const level of LEVELS) {
    it(`${level.name} 真实三星过关可验，空场失败无法领奖`, () => {
      const proof = proofOf(level)
      const item = { id: proof.id, levelId: level.id, target: 3 }
      const judge = vi.fn(evaluate)
      expect(verifyMedal(proof, item, judge)).toBe(true)
      expect(judge).toHaveBeenCalledWith(
        { [level.id]: 3 },
        expect.objectContaining({
          tick: proof.tick,
          phase: 'won',
          seed: 10086,
          record: proof.record,
          crystals: [],
          hearts: level.hearts,
        }),
      )
      expect(verifyMedal(proofOf(level, campaign[level.id][2]), item, judge)).toBe(false)
      expect(judge).toHaveBeenCalledTimes(1)
    })
  }

  const proof = proofOf(LEVELS[0])
  const item = { id: proof.id, levelId: proof.levelId, target: 3 }
  const launch: RecordEntry = { tick: 0, command: { op: 'launch' } }
  const pause: RecordEntry = { tick: 0, command: { op: 'pause' } }
  const resume: RecordEntry = { tick: 0, command: { op: 'resume' } }
  const clear: RecordEntry = { tick: 0, command: { op: 'focus', target: null } }

  it('头两星来自真实无伤胜局，未清障不能获得三星成就', () => {
    const twoStars = proofOf(LEVELS[0], meadowPlans[0])
    const judge = vi.fn(evaluate)
    expect(verifyMedal(twoStars, item, judge)).toBe(false)
    expect(judge).toHaveBeenCalledWith(
      { meadow: 2 },
      expect.objectContaining({ phase: 'won', hearts: 10, stats: expect.objectContaining({ cleared: 0 }) }),
    )
  })

  it('不使用上传的胜负或星数，不允许跨勋章、跨关、改种子或添加额外字段', () => {
    const judge = vi.fn(evaluate)
    for (const invalid of [
      null,
      [],
      {},
      { ...proof, id: 'other' },
      { ...proof, levelId: LEVELS[1].id },
      { ...proof, seed: 7 },
      { ...proof, version: 4 },
      { ...proof, version: 6 },
      { ...proof, version: '5' },
      { ...proof, version: undefined },
      { ...proof, stars: 3 },
      { ...proof, phase: 'won' },
      { ...proof, record: [] },
      { ...proof, record: [null] },
      { ...proof, record: [{ ...launch, op: 'launch' }] },
      { ...proof, record: [{ tick: 0, command: { op: 'launch', gold: 5000 } }] },
      { ...proof, record: [{ tick: 0, command: { op: 'unknown' } }, ...proof.record] },
      {
        ...proof,
        record: [{ tick: 0, command: { op: 'focus', target: { type: 'enemy', id: 1, hp: 0 } } }],
      },
    ])
      expect(verifyMedal(invalid, item, judge)).toBe(false)
    expect(verifyMedal(proof, { id: proof.id, target: 3 }, judge)).toBe(false)
    expect(verifyMedal({ ...proof, levelId: 'unknown' }, { ...item, levelId: 'unknown' }, judge)).toBe(
      false,
    )
    expect(judge).not.toHaveBeenCalled()
  })

  it('一条被拒绝的操作就使整局无效，不能跳过后再判定', () => {
    for (const invalid of [resume, { tick: 0, command: { op: 'sell', site: 1 } }, launch]) {
      expect(verifyMedal({ ...proof, record: [invalid, ...proof.record] }, item, evaluate)).toBe(false)
    }
  })

  it('同一步暂停恢复合法，暂停未恢复或步号倒退则拒绝', () => {
    expect(verifyMedal({ ...proof, record: [pause, resume, ...proof.record] }, item, evaluate)).toBe(true)
    expect(verifyMedal({ ...proof, record: [launch, pause] }, item, evaluate)).toBe(false)
    const reversed = [launch, { ...pause, tick: 2 }, { ...resume, tick: 1 }]
    expect(verifyMedal({ ...proof, record: reversed }, item, evaluate)).toBe(false)
  })

  it('必须恰在声明步首次获胜，不接受提前、超时或结算后追加指令', () => {
    const judge = vi.fn(evaluate)
    for (const tick of [0, -1, '1', 1.25, Number.NaN, 27_001, proof.tick - 1, proof.tick + 1])
      expect(verifyMedal({ ...proof, tick }, item, judge)).toBe(false)
    for (const tick of [-1, 0.5, proof.tick, proof.tick + 1]) {
      const record = [...proof.record, { ...clear, tick }]
      expect(verifyMedal({ ...proof, record }, item, judge)).toBe(false)
    }
    expect(judge).not.toHaveBeenCalled()
  })

  it('不截断超量操作，1024 条恰好通过，多一条即拒绝', () => {
    const record = [...Array(1024 - proof.record.length).fill(clear), ...proof.record]
    expect(verifyMedal({ ...proof, record }, item, evaluate)).toBe(true)
    expect(verifyMedal({ ...proof, record: [clear, ...record] }, item, evaluate)).toBe(false)
  })

  it('同一胜局只取指定勋章的有限进度，差一分也不能解锁', () => {
    for (const perfect of [item.target - 1, Infinity, Number.NaN])
      expect(verifyMedal(proof, item, () => ({ perfect }))).toBe(false)
    expect(verifyMedal(proof, item, () => ({ other: 3 }))).toBe(false)
  })
})
