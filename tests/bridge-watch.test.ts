import { expect, test } from 'vitest'
import { medalStatus } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS, TOWERS } from '../src/core/content'
import { within } from '../src/core/path'
import { type Command, HZ } from '../src/core/types'

const brook = LEVELS[2]

test('三哨守双桥满级射程覆盖四颗蜜晶的组合只有两种', () => {
  const range = Math.max(...brook.available.map((kind) => TOWERS[kind].ranks[2].range))
  const { crystals } = new Battle(brook)
  // 清障后能在原位建塔，但这座塔不能用来打碎脚下的蜜晶。
  const reach = brook.sites.map((spot, site) =>
    crystals.filter((c) => c.site !== site && within(spot, c, range)),
  )
  const groups: number[][] = []
  for (let a = 0; a < reach.length; a++) {
    for (let b = a + 1; b < reach.length; b++) {
      for (let c = b + 1; c < reach.length; c++) {
        if (new Set([...reach[a], ...reach[b], ...reach[c]]).size === crystals.length)
          groups.push([a + 1, b + 1, c + 1])
      }
    }
  }
  expect(groups).toEqual([
    [2, 3, 5],
    [2, 3, 6],
  ])
})

const clear = (site: number): Command => ({ op: 'focus', target: { type: 'crystal', site } })
const upgrade = (site: number): Command => ({ op: 'upgrade', site })

// 开战后只在波间操作，每秒一条指令。命令里的塔位从 0 起算。
function defend(seed: number, delay: number, cannon = 2) {
  const game = new Battle(brook, seed)
  const rejected: { command: Command; reason: string }[] = []
  const rests: Command[][] = [
    [clear(6)],
    [{ op: 'build', site: 1, kind: 'quill' }, clear(7)],
    [upgrade(cannon), clear(8)],
    [upgrade(cannon), upgrade(4), clear(9)],
    [upgrade(4)],
    [upgrade(1)],
    // 少一颗蜜晶会少 45 金。两组都等第七波打完再升满棘羽矢。
    [upgrade(1)],
  ]
  function issue(command: Command) {
    const result = game.command(command)
    if (!result.ok) rejected.push({ command, reason: result.reason })
  }
  issue({ op: 'build', site: cannon, kind: 'nut' })
  issue({ op: 'build', site: 4, kind: 'pod' })
  issue({ op: 'launch' })
  for (let i = 0; i < 240 * HZ && game.phase !== 'won' && game.phase !== 'lost'; i++) {
    if (game.phase === 'break') {
      const elapsed = brook.breakTicks - game.breakLeft - delay
      if (elapsed >= 0 && elapsed % HZ === 0) {
        const command = rests[game.wave - 1]?.[elapsed / HZ]
        if (command) issue(command)
      }
    }
    game.step()
    game.drain()
  }
  expect(game.towers.map((tower) => tower.grade)).toEqual([3, 3, 3])
  return { game, rejected }
}

test.each([10086, 1, 17, 20261230])('种子 %i 不出招，波间早晚动手均能拿到三哨守双桥', (seed) => {
  for (const delay of [HZ / 2, 2 * HZ]) {
    const { game, rejected } = defend(seed, delay)
    expect(rejected).toEqual([])
    expect(game).toMatchObject({ phase: 'won', hearts: 10, stars: 3, hero: { casts: 0 } })
    expect(game.stats).toMatchObject({ kills: 159, cleared: 4, lights: 0 })
    expect(medalStatus(game, 'bridge-watch')?.state).toBe('achieved')
  }
})

test('爆栗炮从 3 号移到 4 号，虽无伤全歼却够不到 10 号蜜晶，只得两星', () => {
  const { game, rejected } = defend(10086, HZ / 2, 3)
  expect(rejected).toEqual([{ command: clear(9), reason: '没有塔能打到这里' }])
  expect(game).toMatchObject({ phase: 'won', hearts: 10, stars: 2, crystals: [{ site: 9 }] })
  expect(game.stats).toMatchObject({ kills: 159, cleared: 3, lights: 0 })
  expect(medalStatus(game, 'bridge-watch')).toMatchObject({
    state: 'missed',
    reason: '蜜晶未清完，无法获得三星',
  })
})
