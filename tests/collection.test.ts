import { describe, expect, it } from 'vitest'
import {
  applyCollection,
  CHARGE_AMOUNTS,
  type Collection,
  type CollectionAction,
  campDay,
  cardStatus,
  createCollection,
  dailyDew,
  decodeCollection,
  FRAMES,
  HERO_IDS,
  hasFrame,
  hasHero,
  NOBLE_THRESHOLDS,
  nobleLevel,
  V10_CODE,
} from '../src/camp/collection'
import { LEVELS } from '../src/core/content'

const midnight = Date.UTC(2026, 11, 29, 16)
const day = 86_400_000
const redeem = { type: 'redeem', code: V10_CODE } as const
const win = { type: 'win', hero: 'guo', levelId: 'meadow' } as const

function apply(c: Collection, action: CollectionAction, time = midnight) {
  const before = JSON.stringify(c)
  const result = applyCollection(c, action, time)
  expect(result.ok, result.message).toBe(true)
  expect(result.state.revision).toBe(c.revision + 1)
  expect(result.state.dew).toBe(c.dew + result.dew)
  expect(JSON.stringify(c)).toBe(before)
  expect(decodeCollection(JSON.stringify(result.state))).toEqual(result.state)
  return result.state
}

function reject(c: Collection, action: CollectionAction, time = midnight) {
  const before = JSON.stringify(c)
  const result = applyCollection(c, action, time)
  expect(result.ok, result.message).toBe(false)
  expect(result.state).toBe(c)
  expect(result.dew).toBe(0)
  expect(JSON.stringify(c)).toBe(before)
}

describe('小队与模拟首充', () => {
  it('默认郭出战，三位英雄可免费切换，未解锁魔王郭时不能出战或领亲守奖励', () => {
    const a = decodeCollection(null)
    const b = createCollection()
    expect(a).toEqual(b)
    expect(a.hero).toBe('guo')
    expect(HERO_IDS.filter((id) => hasHero(a, id))).toEqual(['guo', 'xu', 'wei'])
    const changed = apply(apply(a, { type: 'hero', hero: 'wei' }), { type: 'hero', hero: 'xu' })
    expect(changed.hero).toBe('xu')
    expect(b.hero).toBe('guo')
    reject(changed, { type: 'hero', hero: 'king' })
    reject(changed, { ...win, hero: 'king' })
  })

  it.each(CHARGE_AMOUNTS)('首次模拟 %i 元解锁魔王郭，保留原出战人选，旧确认不可重放', (amount) => {
    const c = apply(createCollection(), { type: 'hero', hero: 'wei' })
    const confirmation = { type: 'charge', amount, revision: c.revision } as const
    const first = apply(c, confirmation)
    expect(first).toMatchObject({ firstGift: true, hero: 'wei', points: amount })
    expect(hasHero(first, 'king')).toBe(true)
    reject(first, confirmation)
    const selected = apply(first, { type: 'hero', hero: 'king' })
    reject(selected, { ...confirmation, revision: first.revision })
    const next = applyCollection(
      selected,
      { type: 'charge', amount: 6, revision: selected.revision },
      midnight,
    )
    expect(next.state).toMatchObject({ points: amount + 6, hero: 'king', firstGift: true })
    expect(next.message).not.toContain('加入小队')
  })

  it('拒绝虚构面额、无效确认和非演示码', () => {
    const c = createCollection()
    for (const amount of [0, -6, 5.99, 7, 648, NaN, Infinity])
      reject(c, { type: 'charge', amount, revision: 0 })
    reject(c, { type: 'charge', amount: 6, revision: 1 })
    for (const code of ['', 'YADENG', 'YADENG-V10!', 'YADENG-V 10']) reject(c, { type: 'redeem', code })
  })

  it('兑换直升 V10 不伪造累计点数、不发首礼，之后仍可模拟首充一次', () => {
    const c = apply(createCollection(), { type: 'redeem', code: '  yadeng-v10\n' })
    expect(c).toMatchObject({ redeemed: true, points: 0, firstGift: false, dew: 10, card: null })
    expect(nobleLevel(c)).toBe(10)
    reject(c, redeem)
    reject(c, { type: 'hero', hero: 'king' })
    const first = apply(c, { type: 'charge', amount: 6, revision: c.revision })
    expect(first).toMatchObject({ points: 6, dew: 10, firstGift: true, redeemed: true })
    expect(nobleLevel(first)).toBe(10)
    reject(first, { type: 'charge', amount: 30, revision: first.revision })
  })

  it('首次 6 元到 V1，跨级补齐星露，兑换只发缺失等级', () => {
    const first = apply(createCollection(), { type: 'charge', amount: 6, revision: 0 })
    expect(nobleLevel(first)).toBe(1)
    expect(first.dew).toBe(1)
    const jump = apply(first, { type: 'charge', amount: 30, revision: first.revision })
    expect(nobleLevel(jump)).toBe(3)
    expect(jump.dew).toBe(3)
    expect(apply(jump, redeem)).toMatchObject({ points: 36, dew: 10, firstGift: true })
  })

  it('全等级按阈值生效，累计跨过 V10 不再发放等级礼', () => {
    expect(NOBLE_THRESHOLDS).toEqual([0, 6, 18, 36, 68, 108, 168, 258, 388, 518, 648])
    NOBLE_THRESHOLDS.forEach((points, level) => {
      expect(nobleLevel({ ...createCollection(), points })).toBe(level)
      if (level) expect(nobleLevel({ ...createCollection(), points: points - 1 })).toBe(level - 1)
    })
    let c = createCollection()
    for (let i = 0; i < 6; i++) c = apply(c, { type: 'charge', amount: 128, revision: i })
    expect(c).toMatchObject({ points: 768, dew: 10, redeemed: false })
    expect(nobleLevel(c)).toBe(10)
    reject(c, redeem)
    reject(c, { type: 'charge', amount: 6, revision: c.revision })
  })
})

describe('亲守、首胜和名片', () => {
  it('首胜每天全队一次，每英雄每关亲守一次，按本局人选发到对应英雄', () => {
    const c = apply(createCollection(), { type: 'hero', hero: 'wei' })
    const a = apply(c, win)
    expect(a.hero).toBe('wei')
    expect(a.wins.guo).toEqual(['meadow'])
    expect(a.dew).toBe(2)
    reject(a, win)
    reject(a, { ...win, levelId: 'unknown' })
    const b = apply(a, { ...win, hero: 'wei' })
    const next = apply(b, { ...win, hero: 'wei', levelId: 'mill' })
    expect(next.dew).toBe(4)
    expect(next.wins.wei).toEqual(['meadow', 'mill'])
    const max = apply(next, redeem)
    reject(max, win)
    const tomorrow = apply(max, win, midnight + day)
    expect(tomorrow.dew).toBe(max.dew + 5)
    reject(tomorrow, win, midnight)
    reject(tomorrow, win, midnight + day)
    expect(NOBLE_THRESHOLDS.map((_, level) => dailyDew(level))).toEqual([1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5])
  })

  it('旧战报补存不占用新一天首胜，也不倒写另页已领取的日期', () => {
    const current = apply(createCollection(), { type: 'openCard' }, midnight + day)
    const back = apply(current, win, midnight)
    expect(back.lastDay).toBe(campDay(midnight + day))
    expect(back.lastWin).toBe(campDay(midnight))
    const today = apply(back, win, midnight + day)
    expect(today.dew).toBe(3)
    const other = apply(today, { ...win, hero: 'xu' }, midnight)
    expect(other.lastWin).toBe(today.lastWin)
    expect(other.dew).toBe(4)
    reject(other, win, midnight + day)
  })

  it('免费英雄亲守也能换星露名片框，重复购买和未购买佩戴均不扣款', () => {
    let c = createCollection()
    reject(c, { type: 'frame', frame: 'dawn' })
    reject(c, { type: 'buy', frame: 'dawn' })
    for (const level of LEVELS.slice(0, 5)) c = apply(c, { ...win, levelId: level.id })
    expect(c.dew).toBe(6)
    const purchased = apply(c, { type: 'buy', frame: 'dawn' })
    expect(purchased).toMatchObject({ frame: 'dawn', dew: 0, owned: ['dawn'] })
    reject(purchased, { type: 'buy', frame: 'dawn' })
    const plain = apply(purchased, { type: 'frame', frame: 'plain' })
    expect(apply(plain, { type: 'frame', frame: 'dawn' }).dew).toBe(0)
  })

  it('各级名片框独立解锁，需要主动佩戴，兑换不赠送星露商店装扮', () => {
    let c = createCollection()
    for (const f of FRAMES.filter((frame) => !frame.cost)) {
      expect(hasFrame({ ...c, points: NOBLE_THRESHOLDS[f.level] }, f.id)).toBe(true)
      if (f.level) expect(hasFrame({ ...c, points: NOBLE_THRESHOLDS[f.level] - 1 }, f.id)).toBe(false)
    }
    reject(c, { type: 'buy', frame: 'crown' })
    reject(c, { type: 'frame', frame: 'crown' })
    c = apply(c, redeem)
    expect(c.frame).toBe('plain')
    expect(hasFrame(c, 'galaxy')).toBe(false)
    expect(apply(c, { type: 'frame', frame: 'crown' }).frame).toBe('crown')
  })

  it('四位英雄亲守十关各发一份，连同等级礼和首胜足够换齐全部名片框', () => {
    let c = apply(createCollection(), { type: 'charge', amount: 6, revision: 0 })
    c = apply(c, redeem)
    for (const hero of HERO_IDS) {
      for (const level of LEVELS) {
        const guard = { type: 'win', hero, levelId: level.id } as const
        c = apply(c, guard)
        reject(c, guard)
      }
    }
    expect(c.dew).toBe(10 + 5 + HERO_IDS.length * LEVELS.length)
    for (const frame of FRAMES) {
      if (frame.cost) c = apply(c, { type: 'buy', frame: frame.id })
      expect(hasFrame(c, frame.id)).toBe(true)
    }
    expect(c.dew).toBe(4)
  })
})

describe('月卡与日期', () => {
  it('按 UTC+8 零点换日，开卡首日可领一次，漏领累计，回拨不重复', () => {
    expect(campDay(midnight)).toBe(campDay(midnight - 1) + 1)
    const c = createCollection()
    reject(c, { type: 'claimCard' })
    const opened = apply(c, { type: 'openCard' }, midnight - 1)
    expect(opened.firstGift).toBe(false)
    expect(cardStatus(opened, midnight - 1)).toEqual({
      active: true,
      remaining: 30,
      available: 1,
      claimed: 0,
    })
    const one = apply(opened, { type: 'claimCard' }, midnight - 1)
    reject(one, { type: 'claimCard' }, midnight - 1)
    reject(one, { type: 'openCard' })
    const two = apply(one, { type: 'claimCard' })
    expect(two.dew).toBe(2)
    const ten = apply(two, { type: 'claimCard' }, midnight + 8 * day)
    expect(ten.dew).toBe(10)
    expect(cardStatus(ten, midnight)).toEqual({ active: true, remaining: 21, available: 0, claimed: 10 })
    reject(ten, { type: 'claimCard' })
    reject(ten, { type: 'claimCard' }, midnight + 8 * day)
  })

  it('第 30 天仍有效，到期后一键补领上限 30 份，换银河框后不再发放上期奖励', () => {
    const c = apply(createCollection(), { type: 'openCard' })
    const end = midnight + 30 * day
    expect(cardStatus(c, end - 1)).toMatchObject({ active: true, remaining: 1, available: 30 })
    expect(cardStatus(c, end)).toMatchObject({ active: false, remaining: 0, available: 30 })
    const claimed = apply(c, { type: 'claimCard' }, end + day * 365)
    expect(claimed.dew).toBe(30)
    reject(claimed, { type: 'claimCard' }, end + day * 366)
    const spent = apply(claimed, { type: 'buy', frame: 'galaxy' }, end + day * 366)
    expect(spent).toMatchObject({ dew: 0, frame: 'galaxy' })
    const renewed = apply(spent, { type: 'openCard' }, end + day * 366)
    expect(renewed.dew).toBe(0)
    expect(cardStatus(renewed, end + day * 366).available).toBe(1)
  })

  it('直接续开自动补齐未领部分，新周期独立计数，重复开卡无效', () => {
    const c = apply(createCollection(), { type: 'openCard' })
    const part = apply(c, { type: 'claimCard' }, midnight + 4 * day)
    expect(part.dew).toBe(5)
    const end = midnight + 30 * day
    const fresh = apply(part, { type: 'openCard' }, end)
    expect(fresh.dew).toBe(30)
    expect(fresh.card).toEqual({ start: campDay(end), claimed: 0 })
    reject(fresh, { type: 'openCard' }, end)
    expect(apply(fresh, { type: 'claimCard' }, end).dew).toBe(31)
  })
})

describe('档案校验', () => {
  it('公告只标记一次，独立新档保留未读状态', () => {
    const c = apply(createCollection(), { type: 'readNotice' })
    expect(c.noticeRead).toBe(true)
    reject(c, { type: 'readNotice' })
    expect(createCollection().noticeRead).toBe(false)
  })

  it('拒绝损坏、未知版本、无来源的英雄或名片、重复关卡及超领记录', () => {
    const c = createCollection()
    for (const raw of ['{', 'null', '[]', '{}', '']) expect(() => decodeCollection(raw)).toThrow()
    for (const patch of [
      { version: 2 },
      { futureField: true },
      { noticeRead: undefined },
      { hero: 'king' },
      { hero: 'other' },
      { points: 6 },
      { points: 8, firstGift: true },
      { points: 999, firstGift: true },
      { points: 648, firstGift: true, redeemed: true },
      { revision: -1 },
      { dew: -1 },
      { frame: 'crown' },
      { owned: ['leaf'] },
      { owned: ['dawn', 'dawn'] },
      { lastWin: 1 },
      { wins: { ...c.wins, guo: ['meadow', 'meadow'] }, lastWin: 0 },
      { wins: { ...c.wins, king: ['meadow'] }, lastWin: 0 },
      { wins: { ...c.wins, wei: ['missing'] }, lastWin: 0 },
      { card: { start: 0, claimed: 2 } },
      { card: { start: 1, claimed: 0 } },
      { card: { start: 0, claimed: 31 }, lastDay: 31 },
    ])
      expect(() => decodeCollection(JSON.stringify({ ...c, ...patch }))).toThrow()
  })
})
