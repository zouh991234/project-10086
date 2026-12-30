import { describe, expect, it } from 'vitest'
import { HERO_NAMES } from '../src/camp/heroes'
import { Battle } from '../src/core/battle'
import { coveredByTower } from '../src/core/combat'
import { LEVELS } from '../src/core/content'
import type { HeroId } from '../src/core/hero'
import { type Command, HZ, type Level } from '../src/core/types'
import { campaign } from '../tools/campaign-plans'
import { invest, type Strategy, simulate } from '../tools/strategies'

const seed = 10086
const [grottoMain] = campaign.grotto
const [marshMain] = campaign.marsh

// 双生菇提前被塔击杀，分裂出的两只幼菇可能同时越线。
const grotto: Strategy = {
  ...grottoMain,
  purchases: grottoMain.purchases.slice(0, 7),
  lights: [{ wave: 8, offset: 240, site: 1 }],
}

// 逐光盏和爆栗炮瞄准同一只幼菇。普攻让逐光盏提前击杀它，后到的炮弹就会失去目标。
const marsh: Strategy = {
  ...marshMain,
  purchases: marshMain.purchases.map(([site, kind, grade]) => [site, kind, grade === 3 ? 2 : grade]),
  lights: [],
}

// 普攻可能改变收入和下一波的开波时间。沿用守灯对照的决策节奏，按本局进度购买、清障和点灯。
function play(level: Level, plan: Strategy, leader: HeroId, start: number | 'rest') {
  const game = new Battle(level, seed, 'current', leader)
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
    game.drain()
  }
  expect(game.hero.casts).toBe(0)
  expect(game.stats.lights).toBe(plan.lights?.length ?? 0)
  return game
}

for (const { id, plan, leaders, start, hearts } of [
  { id: 'grotto', plan: grotto, leaders: ['wei', 'king'], start: 0, hearts: 1 },
  { id: 'marsh', plan: marsh, leaders: ['xu'], start: 5707, hearts: 2 },
] as const) {
  const level = LEVELS.find((item) => item.id === id)
  if (!level) throw new Error(`缺少关卡 ${id}`)

  describe(`${level.name} 守灯时机`, () => {
    it(`旧局和全程休战均余 ${hearts} 灯、两星通关`, () => {
      const towers = simulate(level, plan, seed)
      expect(towers).toMatchObject({ phase: 'won', hearts, stars: 2 })
      for (const leader of leaders) {
        const game = play(level, plan, leader, 'rest')
        expect(game.hero.guard?.shots).toBe(0)
        expect(game).toMatchObject({ phase: 'won', hearts, stars: 2 })
        expect(game.stats).toEqual(towers.stats)
      }
    })

    for (const leader of leaders) {
      const when = start === 0 ? '开局守灯' : `第 ${start} 步取消休战`
      it(`${HERO_NAMES[leader]}${when}，只用普攻仍能通关`, () => {
        const game = play(level, plan, leader, start)
        expect(game.hero.guard?.shots).toBeGreaterThan(0)
        expect(game.hero.guard?.damage).toBeGreaterThan(0)
        expect(game.phase, `第 ${game.tick} 步，剩余 ${game.hearts} 灯`).toBe('won')
      })
    }
  })
}
