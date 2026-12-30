import { afterEach, expect, test, vi } from 'vitest'
import { LEVELS } from '../src/core/content'
import { ArtLibrary, artUrl, battleArt, battleLayers } from '../src/platform/images'
import { frames, towerArt } from '../src/rendering/atlas'

function setup() {
  const requests: Picture[] = []
  class Picture {
    onload!: () => void
    onerror!: () => void
    fetchPriority = 'auto'
    name = ''
    private url = ''
    get src() {
      return this.url
    }
    set src(url: string) {
      this.url = url
      this.name = new URL(url).pathname.replace('/game/art/', '').replace('.webp', '')
      requests.push(this)
    }
  }
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('document', { baseURI: 'https://example.invalid/game/' })
  return { art: new ArtLibrary(), requests }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('每关在动作图到达前能画出所有塔级、敌人和出战英雄的静态姿态', () => {
  expect(battleLayers(LEVELS[0]).motion).toEqual(['guardians-cast', 'guardians-hurt', 'stride'])
  const king = battleLayers(LEVELS[0], 'king')
  expect(king.required).toEqual(battleLayers(LEVELS[0], 'guo').required)
  expect(king.motion).toContain('thumbs/king')
  expect(king.motion).toContain('thumbs/king-awm')
  for (const level of LEVELS) {
    const { required, opening, motion } = battleLayers(level)
    expect(opening).not.toContain('ranks')
    expect(opening).toContain(level.map)
    expect(opening).toContain('thumbs/guardians')
    expect(opening).toContain(frames[level.theme === '月露菌林' ? 'moonStump' : 'stump'][0])
    expect(opening).toContain(frames[level.theme === '月露菌林' ? 'moonCrystal' : 'crystal'][0])
    for (const kind of level.available) expect(opening).toContain(frames[kind][0])
    expect([...required, ...motion].sort()).toEqual(battleArt(level).sort())
    for (const key of ['king', 'king-awm', 'coronation', 'royal-title', 'guardians'])
      expect(battleArt(level)).not.toContain(key)
    for (const key of [
      level.map,
      'tokens',
      'thumbs/guardians',
      frames.hero[0],
      frames.happy[0],
      frames.worried[0],
    ])
      expect(required).toContain(key)
    for (const kind of level.available)
      for (const grade of [1, 2, 3] as const) expect(required).toContain(frames[towerArt(kind, grade)][0])
    const enemies = new Set(level.waves.flatMap((wave) => wave.groups.map((group) => group.kind)))
    if (enemies.has('moth')) enemies.add('bud')
    for (const kind of enemies) {
      expect(required).toContain(frames[kind][0])
      expect(motion).toContain(frames[`${kind}0`][0])
    }
  }
})

test('营地逐张预读，进入另一关时并行补图并复用仍在传输的角色', async () => {
  const { art, requests } = setup()
  const ahead = art.preload(['actors', 'meadow'])
  expect(requests.map((image) => image.name)).toEqual(['actors'])
  expect(requests[0].fetchPriority).toBe('low')
  art.keep(['actors', 'ranks', 'mill'])
  const ready = art.load('actors', 'ranks', 'mill')
  expect(requests.map((image) => image.name)).toEqual(['actors', 'ranks', 'mill'])
  requests[2].onload()
  requests[1].onload()
  requests[0].onload()
  await Promise.all([ahead, ready])
  expect(requests).toHaveLength(3)
  expect(art.pictures.actors).toBe(requests[0])
  expect(art.pictures.mill).toBe(requests[2])
})

test('回营时保留已到的图片，迟到的动作图不入库，也不再下载下一张', async () => {
  const { art, requests } = setup()
  const ready = art.load('actors')
  requests[0].onload()
  await ready
  const progress = art.preload(['lili', 'stride'])
  art.keep()
  art.keep(['haven', 'title', ...battleLayers(LEVELS[0]).required])
  requests[1].onload()
  await progress
  expect(requests).toHaveLength(2)
  expect(Object.keys(art.pictures)).toEqual(['actors'])
})

test('已发出的旧关底图晚于新关完成，不替换当前关的图片', async () => {
  const { art, requests } = setup()
  const previous = art.preload(['meadow'])
  art.keep(['mill'])
  const ready = art.load('mill')
  requests[1].onload()
  await ready
  requests[0].onload()
  await previous
  expect(Object.keys(art.pictures)).toEqual(['mill'])
})

test('一张动作图失败后仍补齐其余动作，下次可再取失败的图', async () => {
  const { art, requests } = setup()
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const progress = art.preload(['lili', 'stride'])
  requests[0].onerror()
  await new Promise((done) => setImmediate(done))
  expect(warning).toHaveBeenCalledWith('无法载入插画 lili')
  expect(requests[1].name).toBe('stride')
  requests[1].onload()
  await progress
  expect(art.pictures.stride).toBe(requests[1])
  const retry = art.preload(['lili', 'stride'])
  requests[2].onload()
  await retry
  expect(art.pictures.lili).toBe(requests[2])
  expect(requests).toHaveLength(3)
})

test('必需图失败时拒绝进入战场，重试只请求缺少的图片', async () => {
  const { art, requests } = setup()
  const ready = art.load('actors', 'ranks')
  requests[0].onload()
  requests[1].onerror()
  await expect(ready).rejects.toThrow('无法载入插画 ranks')
  const retry = art.load('actors', 'ranks')
  expect(requests[2].name).toBe('ranks')
  requests[2].onload()
  await retry
  expect(requests).toHaveLength(3)
})

test('切场和撤销立即解除各自的等待，下一局仍可共用迟到的图', async () => {
  const { art, requests } = setup()
  const scene = art.preload(['ranks', 'stride'])
  const control = new AbortController()
  const action = art.loadRanks(control.signal)
  const stillNeeded = art.load('ranks')
  control.abort()
  art.keep(['ranks'])
  await Promise.all([action, scene])
  expect(art.pictures.ranks).toBeUndefined()
  expect(requests).toHaveLength(1)
  const next = art.loadRanks(new AbortController().signal)
  expect(requests[0].src).toContain('ranks.webp')
  requests[0].onload()
  await Promise.all([stillNeeded, next])
  expect(art.pictures.ranks).toBe(requests[0])
  expect(requests).toHaveLength(1)
})

test('操作撤销后图片失败，仍在等待的请求能获知错误并重试', async () => {
  const { art, requests } = setup()
  const control = new AbortController()
  const action = art.loadRanks(control.signal)
  const active = art.load('ranks')
  control.abort()
  await action
  requests[0].onerror()
  await expect(active).rejects.toThrow('无法载入插画 ranks')
  const retry = art.load('ranks')
  requests[1].onload()
  await retry
  expect(art.pictures.ranks).toBe(requests[1])
})

test('升级图连续超时后只在玩家重试时重新下载，预读和新操作共用结果', async () => {
  const { art, requests } = setup()
  const preload = art.preload(['ranks', 'stride'])
  const url = requests[0].src
  let last = url
  let wait = new AbortController()
  const attempts = [art.loadRanks(wait.signal)]
  for (let count = 1; count <= 2; count++) {
    wait.abort(new DOMException('等待炮塔插画超时', 'TimeoutError'))
    const passive = art.preload(['ranks'])
    expect(requests).toHaveLength(count)
    expect(requests[count - 1].src).toBe(last)
    wait = new AbortController()
    attempts.push(passive, art.loadRanks(wait.signal))
    expect(requests).toHaveLength(count + 1)
    last = `${url}?retry=${count}`
    expect(requests[count].src).toBe(last)
    expect(artUrl('ranks')).toBe(`./art/ranks.webp?retry=${count}`)
    expect(artUrl('thumbs/ranks')).toBe('./art/thumbs/ranks.webp')
    expect(art.pictures.ranks).toBeUndefined()
  }
  requests[2].onload()
  await Promise.all(attempts)
  expect(art.pictures.ranks).toBe(requests[2])
  expect(requests[3].name).toBe('stride')
  requests[3].onload()
  await preload
  expect(requests).toHaveLength(4)
})
