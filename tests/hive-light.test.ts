import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { LEVELS } from '../src/core/content'
import { HZ } from '../src/core/types'
import { HiveLightWindow } from '../src/ui/hive-light'
import { campaign } from '../tools/campaign-plans'
import { type Strategy, simulate } from '../tools/strategies'

const hive = LEVELS[3]
const plan: Strategy = {
  name: '外圈挂蜡，9 号补豆荚',
  purchases: [...campaign.hive[0].purchases.slice(0, 5), [8, 'pod']],
  clear: 'break',
}

// 让提示旁观正式战斗。除指定的点灯操作外，原有购买、集火和开波指令保持一致。
function watch(strategy: Strategy, lightAt?: number) {
  const original = simulate(hive, strategy)
  const game = new Battle(hive, 10086, 'current', 'guo')
  const timing = new HiveLightWindow()
  const shown: { wave: number; offset: number; site: number; count: number }[] = []
  let index = 0
  let visible = false
  while (game.phase !== 'won' && game.phase !== 'lost') {
    while (original.record[index]?.tick === game.tick)
      expect(game.command(original.record[index++].command)).toEqual({ ok: true })
    const offset = game.tick - game.launchedAt
    const cue = timing.update(game)
    if (cue && !visible) {
      const links = game.links(cue.site)
      const firing = game.towers.filter(
        (tower) =>
          links.includes(tower.site) &&
          game.enemies.some((enemy) => inRange(tower, enemy, hive.affinities)),
      )
      expect(firing.length).toBeGreaterThanOrEqual(2)
      expect(cue.count).toBe(links.length)
      shown.push({ wave: game.wave, offset, site: cue.site, count: cue.count })
    }
    visible = !!cue
    if (game.wave === 8 && offset === lightAt) {
      expect(game.launchedAt).toBe(7184)
      expect(game.sparks).toBe(4)
      expect(game.links(4)).toEqual([4, 8])
      if (offset === 22 * HZ) expect(cue).toMatchObject({ site: 4, count: 2 })
      expect(game.command({ op: 'light', site: 4 })).toEqual({ ok: true })
      expect(timing.update(game)).toBeUndefined()
    }
    game.step()
    game.drain()
  }
  expect(game.record.filter(({ command }) => command.op !== 'light')).toEqual(original.record)
  return { game, shown }
}

test('蜂蜜回廊只提示首个机会和末波，错过时不扣萤火，不代替玩家点灯', () => {
  const { game, shown } = watch(plan)
  expect(shown).toHaveLength(2)
  expect(shown[0].wave).toBeLessThan(8)
  expect(shown[1]).toMatchObject({ wave: 8, site: 4, count: 2 })
  expect(shown[1].offset).toBeGreaterThan(19 * HZ)
  expect(shown[1].offset).toBeLessThan(22 * HZ)
  expect([game.sparks, game.stats.lights, game.stars]).toEqual([4, 0, 0])
})

test('同阵容末波太早点灯会失守，等双塔夹击再点保住满灯，点过后不再提示', () => {
  const early = watch(plan, 10 * HZ)
  expect(early.shown).toHaveLength(1)
  expect(early.game.phase).toBe('lost')
  const { game } = watch(plan, 22 * HZ)
  expect([game.sparks, game.stats.lights, game.hearts, game.stars]).toEqual([3, 1, 10, 3])
})

test('换成内圈先建会推荐别的塔，保留不点灯三星路线', () => {
  const { game, shown } = watch(campaign.hive[1])
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.every(({ site }) => site !== 4)).toBe(true)
  expect([game.stats.lights, game.stars]).toEqual([0, 3])
})

// 单独冻结一个敌群，核对提示取舍，不把这些人为局面作通关依据。
function crowd() {
  const game = new Battle(hive)
  game.gold = 500
  for (const site of [1, 0, 2]) game.command({ op: 'build', site, kind: 'pod' })
  game.command({ op: 'launch' })
  game.step()
  game.sparks = 1
  const { x, y } = hive.sites[0]
  game.enemies = Array.from({ length: 4 }, (_, id) => ({ ...game.enemies[0], id, x, y }))
  return game
}

function observe(game: Battle, timing: HiveLightWindow, busy = false) {
  timing.update(game, busy)
  for (let i = 0; i < HZ; i++) {
    game.tick++
    const cue = timing.update(game, busy)
    if (cue) return cue
  }
}

test('提示座数与松手名单一致，忙碌时让位，收起后不在本波反复催促', () => {
  const game = crowd()
  const timing = new HiveLightWindow()
  expect(observe(game, timing, true)).toBeUndefined()
  expect(observe(game, timing)).toMatchObject({ site: 1, count: 3 })
  expect(game.links(1)).toEqual([1, 0, 2])
  expect(timing.update(game, true)).toBeUndefined()
  expect(observe(game, timing)).toBeUndefined()
})

test('远邻即使在亮灯半径内，也必须排进实际受益名单', () => {
  const game = crowd()
  game.towers = [8, 2, 3, 4].map((site) => ({ ...game.towers[0], ...hive.sites[site], site }))
  for (const enemy of game.enemies) Object.assign(enemy, { x: 980, y: 261 })
  game.enemies.push({ ...game.enemies[0], id: 5, x: 1250, y: 676 })
  const timing = new HiveLightWindow()
  expect(game.links(8)).toEqual([8, 2, 3])
  expect(observe(game, timing)).toBeUndefined()
  game.towers.splice(2, 1)
  expect(game.links(8)).toEqual([8, 2, 4])
  expect(observe(game, timing)).toMatchObject({ site: 8, count: 3 })
})

test('其他关卡、缺少双塔机会、正点名或已经点过灯时不提示', () => {
  const { towers, enemies, stats, launchedAt } = crowd()
  const cases: Record<string, Partial<Battle>> = {
    其他关卡: { level: LEVELS[0] },
    零塔: { towers: [] },
    单塔: { towers: towers.slice(0, 1) },
    只有一塔能打: { towers: towers.slice(1) },
    空场: { enemies: [] },
    合波前的旧队伍: { enemies: enemies.map((enemy) => ({ ...enemy, born: launchedAt })) },
    暂停: { paused: true },
    波间: { phase: 'break' },
    没有萤火: { sparks: 0 },
    仍在加速: { towers: towers.map((tower) => ({ ...tower, litUntil: 3 * HZ })) },
    用过萤火: { stats: { ...stats, lights: 1 } },
    点名小兽: { focus: { type: 'enemy', id: 1 } },
    清晶: { focus: { type: 'crystal', site: 7 } },
  }
  for (const [label, patch] of Object.entries(cases)) {
    const game = Object.assign(crowd(), patch)
    expect(observe(game, new HiveLightWindow()), label).toBeUndefined()
  }
})
