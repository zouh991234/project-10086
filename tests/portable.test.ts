import { afterEach, expect, it, vi } from 'vitest'
import { portableFiles } from '../src/platform/portable'

const home = 'file:///games/森林 营地/'
const run = 'project10086.run'
const pending = 'project10086.pendingRewards.1.guo.meadow'

function sharedStorage() {
  class Shared {
    [key: string]: unknown
    getItem(key: string) {
      return this[key] ?? null
    }
    setItem(key: string, value: string) {
      this[key] = value
    }
    removeItem(key: string) {
      delete this[key]
    }
  }
  const items = new Shared()
  vi.stubGlobal('localStorage', items)
  return items
}

afterEach(() => vi.unstubAllGlobals())

it('同目录重新打开、带查询或锚点仍是原局，键名不记录路径', () => {
  const items = sharedStorage()
  portableFiles(`${home}index.html`).port.setItem(run, '草甸')
  const other = portableFiles(`${encodeURI(home)}index.html?from=camp#route`)
  expect(other.port.getItem(run)).toBe('草甸')
  expect(Object.keys(items)).toEqual([expect.stringMatching(/^portable\.[0-9a-f]{16}\.project10086\.run$/)])
})

it('Windows 盘符、目录大小写和同义转义不另起一份游戏', () => {
  sharedStorage()
  portableFiles('file:///D:/Forest/Star%20Port/index.html').port.setItem(run, '古树')
  const alias = portableFiles('file:///d:/%66orest/STAR%20PORT/index.html?again')
  expect(alias.port.getItem(run)).toBe('古树')
  expect(portableFiles('file:///e:/forest/STAR%20PORT/index.html').port.getItem(run)).toBeNull()
})

it('在同一存储区只列举和删除本副本的待发记录，保留旧网页原键', () => {
  sharedStorage()
  localStorage.setItem(run, '普通档')
  const a = portableFiles(home).port
  const b = portableFiles(`${home}副本/`).port
  expect(a.getItem(run)).toBeNull()
  a.setItem(run, '草甸')
  a.setItem(pending, '甲')
  b.setItem(pending, '乙')
  expect([...b.keys()]).toEqual([pending])
  a.removeItem(pending)
  expect([...a.keys()]).toEqual([run])
  expect(b.getItem(pending)).toBe('乙')
  expect(localStorage.getItem(run)).toBe('普通档')
})

it('只响应同一份解压目录的变更，保留浏览器清空通知', () => {
  const items = sharedStorage()
  const a = portableFiles(home)
  const b = portableFiles(`${home}副本/`)
  a.port.setItem(run, '草甸')
  const [key] = Object.keys(items)
  expect(a.change({ key }).key).toBe(run)
  expect(b.change({ key }).key).toBeUndefined()
  expect(a.change({ key: run }).key).toBeUndefined()
  expect(b.change({ key: null }).key).toBeNull()
})
