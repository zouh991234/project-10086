import { expect, test } from 'vitest'
import { createCollection, V10_CODE } from '../src/camp/collection'
import { CAMP_KEY, CampStore } from '../src/camp/store'
import { type LocalPort, personalStore } from '../src/player/slot'

const today = Date.UTC(2026, 11, 29, 16)
const day = 86_400_000
const first = { type: 'charge', amount: 6, revision: 0 } as const
const win = { type: 'win', hero: 'guo', levelId: 'meadow' } as const
const claim = { type: 'claimCard' } as const

class Device extends Map<string, string> implements LocalPort {
  reads = 0
  writes = 0
  blocked = false
  full = false

  getItem(key: string) {
    this.reads++
    if (this.blocked) throw new Error('禁止读取')
    return this.get(key) ?? null
  }

  setItem(key: string, value: string) {
    this.writes++
    if (this.full) throw new Error('空间不足')
    this.set(key, value)
  }

  removeItem(key: string) {
    this.delete(key)
  }
}

test('打开营地不写入，游客与不同账号各用自己的小队和公告记录', () => {
  const device = new Device()
  const guest = new CampStore(device)
  const a = new CampStore(personalStore(device, 'account-a'))
  const b = new CampStore(personalStore(device, 'account-b'))
  guest.refresh()
  expect(device.writes).toBe(0)
  expect(guest.apply({ type: 'readNotice' }, today).ok).toBe(true)
  expect(a.apply(first, today).ok).toBe(true)
  expect(b.apply({ type: 'hero', hero: 'wei' }, today).ok).toBe(true)
  expect([...device.keys()]).toEqual([
    'project10086.camp',
    'project10086.player.account-a.camp',
    'project10086.player.account-b.camp',
  ])
  expect(new CampStore(device).state).toMatchObject({ firstGift: false, noticeRead: true })
  expect(new CampStore(personalStore(device, 'account-a')).state).toMatchObject({
    firstGift: true,
    noticeRead: false,
    hero: 'guo',
  })
  expect(new CampStore(personalStore(device, 'account-b')).state).toMatchObject({
    firstGift: false,
    hero: 'wei',
  })
})

test('旧弹窗在档案关闭后不再读写，注销删除的记录不会复活', () => {
  const device = new Device()
  const port = personalStore(device, 'account-a')
  const old = new CampStore(port)
  old.apply(first, today)
  old.close()
  port.removeItem(CAMP_KEY)
  const reads = device.reads
  old.refresh()
  expect(old.apply({ ...first, revision: 1 }, today)).toMatchObject({ ok: false, dew: 0 })
  expect(old.apply(win, today).ok).toBe(false)
  expect(device.reads).toBe(reads)
  expect(device.writes).toBe(1)
  expect(device.size).toBe(0)
})

test.each(['{', JSON.stringify({ ...createCollection(), version: 2 })])(
  '启动时坏档或未知版本保留原文，不会按新档发放首礼',
  (raw) => {
    const device = new Device([[CAMP_KEY, raw]])
    const store = new CampStore(device)
    expect(store.warning).toContain('原档已保留')
    expect(store.apply(first, today)).toMatchObject({ ok: false, dew: 0, message: store.warning })
    expect(store.state).toEqual(createCollection())
    expect(device.get(CAMP_KEY)).toBe(raw)
    expect(device.writes).toBe(0)
  },
)

test('运行中遇到坏档或读权限丢失，保持上一次有效状态，读档恢复后允许重试', () => {
  const device = new Device()
  const store = new CampStore(device)
  const saved = store.apply(first, today).state
  const raw = JSON.stringify(saved)
  device.set(CAMP_KEY, '{}')
  expect(store.apply(win, today).ok).toBe(false)
  expect(store.warning).toContain('原档已保留')
  expect(device.get(CAMP_KEY)).toBe('{}')
  device.set(CAMP_KEY, raw)
  device.blocked = true
  expect(store.apply(win, today).ok).toBe(false)
  expect(store.warning).toContain('无法读取')
  expect(store.state).toBe(saved)
  expect(device.writes).toBe(1)
  device.blocked = false
  expect(store.apply(win, today)).toMatchObject({ ok: true, dew: 2 })
  expect(store.warning).toBe('')
  expect(new CampStore(device).state).toMatchObject({ firstGift: true, dew: 3 })
})

test('模拟首充写入失败时不发英雄和星露，同一确认可重试，成功后不可再次使用', () => {
  const device = new Device()
  const store = new CampStore(device)
  const initial = store.state
  device.full = true
  expect(store.apply(first, today)).toMatchObject({ ok: false, dew: 0, state: initial })
  expect(store.warning).toContain('未保存')
  expect(store.state).toBe(initial)
  expect(device.has(CAMP_KEY)).toBe(false)
  device.full = false
  expect(store.apply(first, today)).toMatchObject({ ok: true, dew: 1 })
  expect(store.warning).toBe('')
  expect(store.apply(first, today).ok).toBe(false)
  expect(new CampStore(device).state).toMatchObject({ firstGift: true, points: 6, dew: 1, revision: 1 })
  expect(device.writes).toBe(2)
})

test('月卡补领和首胜写入失败不消耗资格，重试后各发一次，普通重复胜利无存储告警', () => {
  const device = new Device()
  const store = new CampStore(device)
  store.apply({ type: 'openCard' }, today)
  const expiry = today + 30 * day
  for (const action of [claim, win]) {
    const before = device.get(CAMP_KEY)
    device.full = true
    expect(store.apply(action, expiry)).toMatchObject({ ok: false, dew: 0 })
    expect(device.get(CAMP_KEY)).toBe(before)
    expect(JSON.stringify(store.state)).toBe(before)
    device.full = false
    expect(store.apply(action, expiry).ok).toBe(true)
    expect(store.apply(action, expiry)).toMatchObject({ ok: false, dew: 0 })
    expect(store.warning).toBe('')
  }
  expect(device.writes).toBe(5)
  expect(new CampStore(device).state).toMatchObject({ card: { claimed: 30 }, dew: 32, revision: 3 })
})

test('另页先模拟、换人或购买时，写前复读拒绝过期确认并保住新余额和装扮', () => {
  const device = new Device()
  const a = new CampStore(device)
  const b = new CampStore(device)
  expect(a.apply(first, today).ok).toBe(true)
  expect(b.apply(first, today).ok).toBe(false)
  expect(b.state).toEqual(a.state)
  expect(b.apply({ type: 'hero', hero: 'king' }, today).ok).toBe(true)
  expect(a.apply({ type: 'redeem', code: V10_CODE }, today).ok).toBe(true)
  expect(b.apply({ type: 'buy', frame: 'dawn' }, today).ok).toBe(true)
  expect(a.apply({ type: 'buy', frame: 'dawn' }, today).ok).toBe(false)
  expect(a.apply(win, today)).toMatchObject({ ok: true, dew: 6 })
  expect(b.apply(win, today)).toMatchObject({ ok: false, dew: 0 })
  expect(b.state).toMatchObject({ hero: 'king', frame: 'dawn', dew: 10, revision: 5 })
  expect(device.writes).toBe(5)
})

test('两页同日领取月卡只入账一次，主动刷新取得另一页的已领记录', () => {
  const device = new Device()
  const a = new CampStore(device)
  const b = new CampStore(device)
  a.apply({ type: 'openCard' }, today)
  b.refresh()
  expect(b.state.card).toEqual(a.state.card)
  expect(b.apply(claim, today).dew).toBe(1)
  expect(a.apply(claim, today).ok).toBe(false)
  expect(a.apply(claim, today + day).dew).toBe(1)
  b.refresh()
  expect(b.state).toMatchObject({ card: { claimed: 2 }, dew: 2 })
  expect(device.writes).toBe(3)
})
