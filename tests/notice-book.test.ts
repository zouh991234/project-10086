import { expect, test } from 'vitest'
import { NOTICES_KEY, NoticeBook } from '../src/camp/notice-book'
import { CAMP_KEY, CampStore } from '../src/camp/store'
import { type LocalPort, personalStore } from '../src/player/slot'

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

const record = (read: unknown[]) => JSON.stringify({ version: 1, read })

test('进入营地和查询不写档，首期活动独用小队档，其余公告按内容标识分别记录', () => {
  const device = new Device()
  const camp = new CampStore(device)
  const book = new NoticeBook(device)
  book.refresh()
  expect(book.has('0.9.0')).toBe(false)
  expect(book.mark('star-crown')).toBe(false)
  expect(device.writes).toBe(0)
  expect(camp.apply({ type: 'readNotice' }, 0).ok).toBe(true)
  const original = device.get(CAMP_KEY)
  expect(book.has('star-crown')).toBe(false)
  expect(book.mark('0.9.0')).toBe(true)
  expect(book.has('0.9.1')).toBe(false)
  expect(device.get(CAMP_KEY)).toBe(original)
  expect(device.get(NOTICES_KEY)).toBe(record(['0.9.0']))
  expect(new NoticeBook(device).has('0.9.0')).toBe(true)
})

test('游客和各账号复用各自的存储空间，未传存储时只在本实例内有效', () => {
  const device = new Device()
  const guest = new NoticeBook(device)
  const a = new NoticeBook(personalStore(device, 'account-a'))
  const b = new NoticeBook(personalStore(device, 'account-b'))
  expect(guest.mark('1')).toBe(true)
  expect(a.mark('news_2-a')).toBe(true)
  expect(b.mark('v0.9.0')).toBe(true)
  expect([...device]).toEqual([
    ['project10086.notices', record(['1'])],
    ['project10086.player.account-a.notices', record(['news_2-a'])],
    ['project10086.player.account-b.notices', record(['v0.9.0'])],
  ])
  const temporary = new NoticeBook()
  expect(temporary.mark('1')).toBe(true)
  temporary.refresh()
  expect(temporary.has('1')).toBe(true)
  expect(new NoticeBook().has('1')).toBe(false)
})

test('两页轮流标记时复读最新内容，同条不重复写，清空后不带回旧标记', () => {
  const device = new Device()
  const a = new NoticeBook(device)
  const b = new NoticeBook(device)
  expect(a.mark('a')).toBe(true)
  expect(b.mark('b')).toBe(true)
  expect(b.has('a')).toBe(true)
  expect(a.mark('b')).toBe(true)
  expect(a.has('b')).toBe(true)
  expect(a.mark('b')).toBe(true)
  expect(device.writes).toBe(2)
  expect(a.mark('c')).toBe(true)
  b.refresh()
  expect(b.has('c')).toBe(true)
  expect(device.get(NOTICES_KEY)).toBe(record(['a', 'b', 'c']))
  device.removeItem(NOTICES_KEY)
  expect(b.mark('d')).toBe(true)
  expect(device.get(NOTICES_KEY)).toBe(record(['d']))
  a.refresh()
  expect(a.has('a')).toBe(false)
})

test('换号后排队的旧操作不能再读写或恢复已删除的账号记录', async () => {
  const device = new Device()
  const port = personalStore(device, 'account-a')
  const old = new NoticeBook(port)
  expect(old.mark('a')).toBe(true)
  const delayed = Promise.resolve().then(() => old.mark('b'))
  old.close()
  port.removeItem(NOTICES_KEY)
  const reads = device.reads
  old.refresh()
  expect(await delayed).toBe(false)
  expect(old.mark('a')).toBe(false)
  expect(old.has('a')).toBe(false)
  expect(device.reads).toBe(reads)
  expect(device.writes).toBe(1)
  expect(device.size).toBe(0)
})

test('别页已换号但关闭通知还未送到时，写入仍须通过原账号端口的授权检查', async () => {
  const device = new Device()
  const port = personalStore(device, 'account-a')
  let active = true
  const book = new NoticeBook({
    getItem: port.getItem,
    setItem(key, value) {
      if (!active) throw new Error('账号已切换')
      port.setItem(key, value)
    },
  })
  expect(book.mark('a')).toBe(true)
  const delayed = Promise.resolve().then(() => book.mark('b'))
  active = false
  expect(await delayed).toBe(false)
  expect(book.has('b')).toBe(false)
  expect(port.getItem(NOTICES_KEY)).toBe(record(['a']))
  expect(device.writes).toBe(1)
})

test('读取受限、坏档和写入失败时保留有效状态，恢复后可重试', () => {
  const device = new Device([[NOTICES_KEY, record(['a'])]])
  const book = new NoticeBook(device)
  device.blocked = true
  expect(book.mark('b')).toBe(false)
  device.blocked = false
  device.set(NOTICES_KEY, '{}')
  book.refresh()
  expect(book.has('a')).toBe(true)
  expect(book.mark('b')).toBe(false)
  expect(device.writes).toBe(0)
  device.set(NOTICES_KEY, record(['a', 'c']))
  device.full = true
  expect(book.mark('b')).toBe(false)
  expect(book.has('b')).toBe(false)
  expect(book.has('c')).toBe(true)
  expect(device.get(NOTICES_KEY)).toBe(record(['a', 'c']))
  device.full = false
  expect(book.mark('b')).toBe(true)
  expect(device.get(NOTICES_KEY)).toBe(record(['a', 'c', 'b']))
})

test('非法标识、未知版本或字段、重复标记及过大记录整份拒绝，原文不变', () => {
  const badIds = ['', 'A', 'a b', 'a/b', 'a\n', '公告', 'a'.repeat(81), 'star-crown']
  const device = new Device()
  const book = new NoticeBook(device)
  for (const id of badIds) expect(book.mark(id)).toBe(false)
  const invalid = [
    '{',
    'null',
    '[]',
    '{"version":2,"read":[]}',
    '{"version":1,"read":["a"],"extra":true}',
    '{"version":1,"read":"a"}',
    record(['a', 'a']),
    ...[...badIds, 0, null, {}, ['b']].map((id) => record(['a', id])),
    record(Array.from({ length: 4097 }, (_, i) => String(i))),
    ' '.repeat(512 * 1024) + record(['a']),
  ]
  for (const raw of invalid) {
    device.set(NOTICES_KEY, raw)
    const loaded = new NoticeBook(device)
    expect(loaded.has('a')).toBe(false)
    expect(loaded.mark('b')).toBe(false)
    expect(device.get(NOTICES_KEY)).toBe(raw)
  }
  expect(device.writes).toBe(0)
})

test('多年累积的最长标识可写至上限并重载，满额时保留原记录且仍能判重', () => {
  const ids = Array.from({ length: 4095 }, (_, i) => String(i).padStart(80, '0'))
  const device = new Device([[NOTICES_KEY, record(ids)]])
  const final = 'x'.repeat(80)
  expect(new NoticeBook(device).mark(final)).toBe(true)
  const full = new NoticeBook(device)
  expect(full.has(ids[0])).toBe(true)
  expect(full.has(final)).toBe(true)
  expect(full.mark(final)).toBe(true)
  expect(full.mark('next')).toBe(false)
  expect(full.has('next')).toBe(false)
  expect(device.writes).toBe(1)
})
