import { describe, expect, it } from 'vitest'
import { HERO_NAMES } from '../src/camp/heroes'
import { Battle } from '../src/core/battle'
import { coveredByTower } from '../src/core/combat'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import type { HeroId } from '../src/core/hero'
import { type Command, HZ, type Level, type TowerKind } from '../src/core/types'
import { campaign } from '../tools/campaign-plans'
import { classicGuardPlans } from '../tools/guard-checkpoint'
import { invest, type Strategy, simulate } from '../tools/strategies'

const seed = 10086
const [grottoMain] = campaign.grotto
const [marshMain] = campaign.marsh

// 末波 200 号双生菇缺少接应，提前打散会让两只幼菇同时越线。
const grotto: Strategy = {
  ...grottoMain,
  purchases: grottoMain.purchases.slice(0, 8),
  lights: [{ wave: 8, offset: 255, site: 1 }],
}

// 逐光盏和爆栗炮瞄准 234 号幼菇。若粉笔头抢先补刀，逐光盏会先将它击杀，炮弹失去落点。
const marsh: Strategy = {
  ...marshMain,
  purchases: marshMain.purchases.map(([site, kind, grade]) => [site, kind, grade === 3 ? 2 : grade]),
  lights: [{ wave: 9, offset: 330, site: 3 }],
}

// 普攻可能改变收入和下一波的开波时间。沿用守灯对照的决策节奏，按本局进度购买、清障和点灯。
function play(level: Level, plan: Strategy, leader: HeroId, start: number | 'rest') {
  const game = new Battle(level, seed, level.affinities === true ? 'current' : 'classic', leader)
  const shots: [tick: number, id: number][] = []
  const impacts: [tick: number, id: number, tower: TowerKind][] = []
  function issue(command: Command) {
    expect(game.command(command), `第 ${game.tick} 步 ${command.op}`).toEqual({ ok: true })
  }

  if (start !== 0) issue({ op: 'guard', resting: true })
  invest(game, plan)
  issue({ op: 'launch' })
  while (game.phase !== 'won' && game.phase !== 'lost') {
    if (game.tick >= 1800 * HZ) throw new Error(`${level.name} 模拟超过 30 分钟`)
    const offset = game.tick - game.launchedAt
    const between = game.phase === 'break'
    if (offset % HZ === 0 || (between && game.breakLeft === level.breakTicks)) {
      invest(game, plan)
      if (!game.focus && (plan.clear === 'early' || (between && plan.clear === 'break'))) {
        const crystal = game.crystals.find((c) => coveredByTower(game, c))
        if (crystal) issue({ op: 'focus', target: { type: 'crystal', site: crystal.site } })
      }
    }
    for (const light of plan.lights ?? []) {
      if (light.wave === game.wave && light.offset === offset) issue({ op: 'light', site: light.site })
    }
    if (start !== 0 && game.tick === start) {
      expect(game.hero.guard?.shots).toBe(0)
      issue({ op: 'guard', resting: false })
    }
    game.step()
    const last = game.hero.guard?.last
    if (last?.tick === game.tick) shots.push([last.tick, last.id])
    for (const event of game.drain()) {
      if (event.type === 'impact' && event.enemyId !== undefined && event.tower)
        impacts.push([game.tick, event.enemyId, event.tower])
    }
  }
  expect(game.hero.casts).toBe(0)
  expect(game.stats.lights).toBe(plan.lights?.length ?? 0)
  return { game, shots, impacts }
}

for (const { id, plan, leaders, start, hearts, defended } of [
  { id: 'grotto', plan: grotto, leaders: ['wei', 'king'], start: 0, hearts: 1, defended: 1 },
  { id: 'marsh', plan: marsh, leaders: ['xu'], start: 5707, hearts: 2, defended: 4 },
] as const) {
  const level = LEVELS.find((item) => item.id === id)
  const classic = CLASSIC_LEVELS.find((item) => item.id === id)
  if (!level || !classic) throw new Error(`缺少关卡 ${id}`)

  describe(`${level.name} 守灯时机`, () => {
    it('v4 原阵容复演仍与休战基线一致，参战时沿用原来的补刀步号', () => {
      const original = classicGuardPlans[id]
      const towers = simulate(classic, original, seed)
      expect(towers).toMatchObject({ phase: 'won', hearts, stars: 2 })
      for (const leader of leaders) {
        const resting = play(classic, original, leader, 'rest').game
        expect(resting.hero.guard?.shots).toBe(0)
        expect(resting).toMatchObject({ phase: 'won', hearts, stars: 2, stats: towers.stats })
        const { game, shots } = play(classic, original, leader, start)
        expect(game).toMatchObject({ rules: 'classic', phase: 'won', stars: 2, hearts: 1 })
        expect(game.hero.guard?.damage).toBeGreaterThan(0)
        expect(shots).toContainEqual(id === 'grotto' ? [5775, 188] : [6243, 220])
      }
    })

    it(`纯塔和全程休战均余 ${hearts} 灯、两星通关`, () => {
      expect(level.affinities).toBe(true)
      const towers = simulate(level, plan, seed)
      expect(towers).toMatchObject({ phase: 'won', hearts, stars: 2 })
      for (const leader of leaders) {
        const { game } = play(level, plan, leader, 'rest')
        expect(game.hero.guard?.shots).toBe(0)
        expect(game).toMatchObject({ phase: 'won', hearts, stars: 2 })
        expect(game.stats).toEqual(towers.stats)
      }
    })

    for (const leader of leaders) {
      const when = start === 0 ? '开局守灯' : `第 ${start} 步取消休战`
      it(`${HERO_NAMES[leader]}${when}，只用普攻仍能通关`, () => {
        const { game, shots, impacts } = play(level, plan, leader, start)
        expect(game.hero.guard?.shots).toBeGreaterThan(0)
        expect(game.hero.guard?.damage).toBeGreaterThan(0)
        expect(game).toMatchObject({ phase: 'won', stars: 2, hearts: defended })
        if (id === 'grotto') {
          expect(shots.some(([, target]) => target === 200)).toBe(false)
          expect(shots).toContainEqual([5064, 188])
        } else {
          expect(shots.filter(([tick]) => tick >= 6177 && tick <= 6182)).toEqual([])
          expect(impacts.filter(([, target]) => target === 234)).toEqual([
            [6178, 234, 'prism'],
            [6182, 234, 'nut'],
          ])
          expect(shots).toContainEqual([6220, 195])
        }
      })
    }
  })
}
