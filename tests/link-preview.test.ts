import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { type Command, HZ, LIGHT, type TowerKind } from '../src/core/types'
import { type LinkPreview, previewLinks } from '../src/rendering/link-preview'

const grotto = LEVELS[6]
const marsh = LEVELS[7]
const build = (site: number, kind: TowerKind) => ({ op: 'build', site, kind }) as const
const clear = (site: number) => ({ op: 'focus', target: { type: 'crystal', site } }) as const

function accept(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

function checkPrism(game: Battle, site: number, expected: LinkPreview) {
  const before = structuredClone(game)
  expect(previewLinks(game, site, 'prism')).toEqual(expected)
  expect(structuredClone(game)).toEqual(before)

  accept(game, build(site, 'prism'))
  expect(game.links(site)).toEqual([...expected.direct, ...expected.relay])
  game.drain()
  accept(game, { op: 'light', site })
  const relays = game.drain().filter((event) => event.type === 'relay')
  expect(relays.map((event) => event.site)).toEqual(expected.relay)
  expect(relays.map((event) => event.from)).toEqual(
    expected.relayFrom.map((source) => {
      const { x, y } = game.level.sites[source]
      return { x, y }
    }),
  )
  for (const id of expected.direct)
    expect(game.towers.find((tower) => tower.site === id)?.litUntil).toBe(game.tick + LIGHT.ticks)
}

test('只预览本关空台可放置的风车苔与逐光盏，金币不足时仍可规划', () => {
  const game = new Battle(grotto)
  accept(game, build(2, 'volt'))
  expect(previewLinks(game, 2, 'fan')).toBeUndefined()
  expect(previewLinks(game, 8, 'fan')).toBeUndefined()
  expect(previewLinks(game, -1, 'fan')).toBeUndefined()
  expect(previewLinks(game, 4, 'prism')).toBeUndefined()
  expect(previewLinks(game, 4, 'pod')).toBeUndefined()
  expect(previewLinks(game, 4, 'fan')?.direct).toEqual([2])
  expect(game.command(build(4, 'fan'))).toMatchObject({ ok: false, reason: '金币不足' })
  accept(game, { op: 'pause' })
  expect(previewLinks(game, 4, 'fan')).toBeUndefined()
})

test('晶芽石窟第 5 个木台仅加速弯道邻塔，实际建造后冷却每步推进 1.12', () => {
  const game = new Battle(grotto)
  expect(previewLinks(game, 4, 'fan')?.direct).toEqual([])
  accept(game, build(2, 'pod'), clear(8), { op: 'launch' })
  game.step()
  const before = structuredClone(game)
  expect(previewLinks(game, 4, 'fan')).toEqual({ direct: [2], relay: [], relayFrom: [] })
  expect(structuredClone(game)).toEqual(before)
  accept(game, build(4, 'fan'))
  const cooldown = game.towers[0].cooldown
  game.step()
  expect(cooldown - game.towers[0].cooldown).toBeCloseTo(1.12)
})

test.each([1, 2])('风车含 210 边缘，排除圈外和已享受 %i 级风车加速的攻击塔', (grade) => {
  const game = new Battle({
    ...grotto,
    gold: 2000,
    sites: [
      ...[300, 90, 89, 510, 490].map((x) => ({ x, y: 500 })),
      { x: 300, y: 510, crystal: { hp: 100, gold: 0 } },
    ],
  })
  accept(game, build(1, 'pod'), build(2, 'pod'), build(3, 'pod'), build(4, 'fan'))
  if (grade === 2) accept(game, { op: 'upgrade', site: 4 })
  accept(game, clear(5), { op: 'launch' })
  game.step()
  expect(previewLinks(game, 0, 'fan')?.direct).toEqual([1])
  accept(game, build(0, 'fan'))
  game.step()
  expect(game.towers.slice(0, 3).map((tower) => tower.cooldown)).toEqual([
    10.88,
    11,
    grade === 2 ? 10.82 : 10.88,
  ])
})

test('月莲环池无萤火时可规划，清障后预览与实际点灯、余光一致', () => {
  const game = new Battle(marsh)
  expect(previewLinks(game, 4, 'prism')).toEqual({ direct: [4], relay: [], relayFrom: [] })
  accept(game, build(3, 'pod'), build(0, 'pod'))
  const expected = { direct: [4, 3], relay: [0], relayFrom: [4] }
  expect(game.sparks).toBe(0)
  expect(previewLinks(game, 4, 'prism')).toEqual(expected)
  expect(previewLinks(game, 7, 'prism')).toBeUndefined()
  accept(game, clear(7), { op: 'launch' })
  for (let i = 0; i < 5 * HZ && !game.sparks; i++) game.step()
  expect(game.sparks).toBe(1)
  expect(previewLinks(game, 7, 'prism')?.direct).toEqual([7, 3])
  checkPrism(game, 4, expected)
  expect(game.towers[1].litUntil).toBe(game.tick + 2 * HZ)
})

function relayArena() {
  const game = new Battle({
    ...marsh,
    gold: 2000,
    available: ['prism', 'pod', 'fan'],
    // 1、2、3 到起点都是 410，4、5 都是 500。反序建造以验证等距按塔位取舍。
    sites: [
      ...[500, 90, 910, 500, 0, 1000, 505].map((x, i) => ({ x, y: i === 3 ? 90 : 500 })),
      { x: 910, y: 510, crystal: { hp: 1, gold: 0 } },
      { x: 910, y: 520, crystal: { hp: 1, gold: 0 } },
    ],
  })
  accept(game, build(2, 'pod'), clear(7), { op: 'launch' })
  game.step()
  accept(game, clear(8))
  for (let i = 0; i < 12; i++) game.step()
  expect(game.sparks).toBe(2)
  accept(game, build(3, 'pod'), build(1, 'prism'), { op: 'upgrade', site: 1 }, build(6, 'fan'))
  return game
}

test('直连含起点最多三座，余光分别来自两盏，收到余光的逐光盏不再转传', () => {
  const game = relayArena()
  accept(game, build(5, 'pod'), build(4, 'prism'))
  checkPrism(game, 0, { direct: [0, 1, 2], relay: [4, 5], relayFrom: [0, 1] })
  expect(game.towers.find((tower) => tower.site === 3)?.litUntil).toBe(0)
  expect(game.towers.find((tower) => tower.site === 5)?.litUntil).toBe(game.tick + 3 * HZ)
})

test('同一步内已满时长的逐光盏不再传光，下一步延长时恢复传光并跳过已亮远塔', () => {
  const game = relayArena()
  accept(game, build(4, 'pod'), { op: 'light', site: 1 }, build(5, 'pod'))
  expect(previewLinks(game, 0, 'prism')).toEqual({ direct: [0, 1, 2], relay: [5], relayFrom: [0] })
  game.step()
  checkPrism(game, 0, { direct: [0, 1, 2], relay: [5, 3], relayFrom: [0, 1] })
})

test('直连名额有空也不跨越 410，远塔在灯光到期当步重新接收余光', () => {
  const game = relayArena()
  accept(game, { op: 'sell', site: 1 }, { op: 'sell', site: 3 }, build(5, 'pod'), { op: 'light', site: 5 })
  for (let i = 1; i < LIGHT.ticks; i++) game.step()
  expect(previewLinks(game, 0, 'prism')).toEqual({ direct: [0, 2], relay: [], relayFrom: [] })
  game.step()
  checkPrism(game, 0, { direct: [0, 2], relay: [5], relayFrom: [0] })
})
