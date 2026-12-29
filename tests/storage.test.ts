import { expect, test } from 'vitest'
import { createProfile, decodeProfile, Progress, type StoragePort } from '../src/storage/profile'

class MemoryStore implements StoragePort {
  writes = 0
  full = false

  constructor(public raw: string | null = null) {}

  getItem(key: string) {
    return key === 'project10086.profile' ? this.raw : null
  }

  setItem(key: string, value: string) {
    if (this.full) throw new Error('存储空间不足')
    if (key !== 'project10086.profile') throw new Error('错误的存档键')
    this.raw = value
    this.writes++
  }
}

test('无存档时各玩家的星数与音量独立，进入营地不写入', () => {
  const store = new MemoryStore()
  const progress = new Progress(store)
  expect(progress.profile).toEqual(createProfile())
  expect(progress.warning).toBe('')
  progress.profile.settings.music = false
  progress.profile.stars.meadow = 1
  expect(decodeProfile(null).stars).toEqual({})
  expect(createProfile().settings.music).toBe(true)
  expect(store.writes).toBe(0)
})

test('v1 迁移保留各关成绩与声音开关，首次保存写入 v2', () => {
  const raw = JSON.stringify({ version: 1, music: false, sfx: true, stars: { meadow: 2, grove: 1 } })
  const store = new MemoryStore(raw)
  const progress = new Progress(store)
  expect(progress.profile).toEqual({
    version: 2,
    stars: { meadow: 2, grove: 1 },
    settings: { music: false, sfx: true, musicVolume: 0.55, sfxVolume: 0.75 },
    taught: false,
  })
  expect(store.raw).toBe(raw)
  progress.profile.settings = { music: true, musicVolume: 0, sfx: false, sfxVolume: 1 }
  progress.profile.taught = true
  progress.save()
  expect(new Progress(store).profile).toEqual(progress.profile)
})

test('炫彩追踪只选一关，旧档缺省关闭，跨页调音保留另一页的选择', () => {
  const store = new MemoryStore(JSON.stringify(createProfile()))
  const first = new Progress(store)
  const stale = new Progress(store)
  expect(first.profile.settings.prismLevel).toBeUndefined()
  first.profile.settings.prismLevel = 'meadow'
  first.save()
  stale.profile.settings.sfx = false
  stale.save()
  expect(stale.profile.settings.prismLevel).toBe('meadow')
  first.profile.settings.prismLevel = 'sanctum'
  first.save()
  expect(new Progress(store).profile.settings).toMatchObject({ prismLevel: 'sanctum', sfx: false })
  first.profile.settings.prismLevel = ''
  first.save()
  expect(new Progress(store).profile.settings.prismLevel).toBe('')
  const bad = JSON.stringify({ ...first.profile, settings: { ...first.profile.settings, prismLevel: 1 } })
  expect(() => decodeProfile(bad)).toThrow('炫彩追踪关卡无效')
})

test('各关独立，重复二星不能凑三星，低星重玩与失败不降分', () => {
  const store = new MemoryStore()
  const progress = new Progress(store)
  progress.award('meadow', 2)
  progress.award('meadow', 2)
  progress.award('grove', 1)
  expect(new Progress(store).profile.stars).toEqual({ meadow: 2, grove: 1 })
  progress.award('meadow', 3)
  progress.award('meadow', 1)
  progress.award('meadow', 0)
  expect(() => progress.award('meadow', 4)).toThrow()
  expect(new Progress(store).profile.stars).toEqual({ meadow: 3, grove: 1 })
})

test('旧页面保存时保留另一页面新取得的高星和新通关的关卡', () => {
  const store = new MemoryStore()
  const earlier = new Progress(store)
  const later = new Progress(store)
  later.profile.settings.music = false
  later.profile.settings.musicVolume = 0.2
  later.profile.taught = true
  later.award('meadow', 3)
  later.award('grove', 2)
  earlier.profile.settings.sfxVolume = 0.4
  earlier.award('meadow', 1)
  expect(earlier.profile.stars).toEqual({ meadow: 3, grove: 2 })
  expect(new Progress(store).profile.stars).toEqual(earlier.profile.stars)
  expect(new Progress(store).profile).toMatchObject({
    taught: true,
    settings: { music: false, musicVolume: 0.2, sfxVolume: 0.4 },
  })
})

test.each(['{', '{"version":3}'])('旧页面不得覆盖进入后才出现的坏档或新版档，样例 %#', (raw) => {
  const store = new MemoryStore()
  const earlier = new Progress(store)
  store.raw = raw
  earlier.award('meadow', 3)
  expect(earlier.warning).toContain('保留原档')
  expect(store.raw).toBe(raw)
  expect(store.writes).toBe(0)
})

const valid = createProfile()
test.each([
  '',
  '{',
  'null',
  '[]',
  JSON.stringify({ ...valid, version: 3 }),
  JSON.stringify({ version: 1, music: true, stars: {} }),
  JSON.stringify({ ...valid, stars: [] }),
  JSON.stringify({ ...valid, stars: { meadow: 1.5 } }),
  JSON.stringify({ ...valid, stars: { meadow: 4 } }),
  JSON.stringify({ ...valid, stars: { meadow: -1 } }),
  JSON.stringify({ ...valid, stars: { meadow: '3' } }),
  JSON.stringify({ ...valid, settings: { ...valid.settings, sfx: 0 } }),
  JSON.stringify({ ...valid, settings: { ...valid.settings, musicVolume: -0.1 } }),
  JSON.stringify({ ...valid, settings: { ...valid.settings, sfxVolume: 1.01 } }),
  JSON.stringify({ ...valid, taught: 'true' }),
])('坏档或不兼容版本保留原值，设置和通关都不能覆盖，样例 %#', (raw) => {
  expect(() => decodeProfile(raw)).toThrow()
  const store = new MemoryStore(raw)
  const progress = new Progress(store)
  progress.profile.settings.sfx = false
  progress.save()
  progress.award('meadow', 3)
  expect(progress.warning).toContain('保留原档')
  expect(progress.profile.stars.meadow).toBe(3)
  expect(store.raw).toBe(raw)
  expect(store.writes).toBe(0)
})

test('读取被拒绝时只更新会话，不写入未知的旧值', () => {
  const store = new MemoryStore()
  store.getItem = () => {
    throw new Error('无法读取')
  }
  const progress = new Progress(store)
  progress.award('meadow', 1)
  expect(progress.warning).toContain('无法读取')
  expect(progress.profile.stars.meadow).toBe(1)
  expect(store.writes).toBe(0)
})

test('保存失败有明确提示，恢复后可再次保存会话中的最高星数', () => {
  const store = new MemoryStore()
  const progress = new Progress(store)
  progress.award('meadow', 1)
  store.full = true
  progress.award('meadow', 3)
  expect(progress.canRetryWin).toBe(true)
  expect(progress.warning).toContain('无法保存')
  expect(new Progress(store).profile.stars.meadow).toBe(1)
  store.full = false
  progress.award('meadow', 2)
  expect(progress.warning).toBe('')
  expect(progress.pendingWin).toBe(false)
  expect(new Progress(store).profile.stars.meadow).toBe(3)
})

test('回营只读合并新解锁，保留本页待重试的通关成绩和设置', () => {
  const store = new MemoryStore()
  const stale = new Progress(store)
  const active = new Progress(store)
  active.award('meadow', 2)
  stale.refreshScores()
  expect(stale.profile.stars).toEqual({ meadow: 2 })
  expect(store.writes).toBe(1)
  store.full = true
  stale.profile.settings.sfx = false
  stale.award('mill', 2)
  store.full = false
  active.award('meadow', 3)
  stale.refreshScores()
  expect(stale.profile.stars).toEqual({ meadow: 3, mill: 2 })
  expect(stale.profile.settings.sfx).toBe(false)
  expect(stale.canRetryWin).toBe(true)
  expect(store.writes).toBe(2)
  stale.save()
  expect(stale.pendingWin).toBe(false)
  expect(new Progress(store).profile).toEqual(stale.profile)
})

test('写入失败后重试只带上本页改动，另一页新调的音乐音量不能被旧值覆盖', () => {
  const store = new MemoryStore()
  const first = new Progress(store)
  first.award('meadow', 1)
  const second = new Progress(store)
  const settings = first.profile.settings
  second.profile.settings.musicVolume = 0.2
  second.award('meadow', 3)

  settings.sfx = false
  store.full = true
  first.award('mill', 2)
  expect(first.warning).toContain('无法保存')
  expect(settings).toMatchObject({ musicVolume: 0.55, sfx: false })
  expect(new Progress(store).profile.settings).toMatchObject({ musicVolume: 0.2, sfx: true })

  store.full = false
  second.profile.settings.musicVolume = 0.8
  second.profile.taught = true
  second.save()
  first.award('mill', 1)
  expect(first.warning).toBe('')
  expect(first.profile.settings).toBe(settings)
  expect(settings).toMatchObject({ musicVolume: 0.8, sfx: false })
  expect(new Progress(store).profile).toMatchObject({
    stars: { meadow: 3, mill: 2 },
    settings: { musicVolume: 0.8, sfx: false },
    taught: true,
  })
})
