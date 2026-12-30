import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { ENEMY_IDS, HZ, type Level, TOWER_IDS } from '../src/core/types'
import { validateLevel } from '../src/core/validate'
import { battleArt } from '../src/platform/images'
import { frames, towerArt } from '../src/rendering/atlas'
import { createProfile } from '../src/storage/profile'
import { nextLevel, unlocked } from '../src/ui/menu'
import { campaign, prismAirDefense } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

function replay(level: Level, run: ReturnType<typeof simulate>) {
  const game = new Battle(level, run.seed)
  const targets = []
  let pos = 0
  for (let tick = 0; tick < run.ticks; tick++) {
    while (run.record[pos]?.tick === tick) {
      const command = run.record[pos++].command
      if (command.op === 'focus' && command.target?.type === 'enemy') {
        const { id } = command.target
        const kind = game.enemies.find((enemy) => enemy.id === id)?.kind
        targets.push({ wave: game.wave, offset: tick - game.launchedAt, kind })
      }
      expect(game.command(command).ok).toBe(true)
    }
    game.step()
    game.drain()
  }
  expect(game.record).toEqual(run.record)
  expect(game.tick).toBe(run.ticks)
  expect(game.phase).toBe('won')
  expect(game.stars).toBe(run.stars)
  expect(game.stats).toEqual(run.stats)
  expect(game.gold).toBe(run.gold)
  expect(game.preselected).toBe(false)
  return targets
}

describe('第一章星灯归林', () => {
  it('每个塔种都在主线出场，新敌人与姿态都有真实裁片', () => {
    expect(new Set(LEVELS.map((l) => l.map)).size).toBe(LEVELS.length)
    expect(new Set(LEVELS.map((l) => l.theme)).size).toBeGreaterThanOrEqual(2)
    expect(new Set(LEVELS.flatMap((l) => l.available))).toEqual(new Set(TOWER_IDS))
    const scheduled = new Set(LEVELS.flatMap((l) => l.waves.flatMap((w) => w.groups.map((g) => g.kind))))
    expect(scheduled).toEqual(new Set(ENEMY_IDS.filter((k) => k !== 'bud')))
    for (const level of LEVELS) {
      const keys = battleArt(level)
      for (const kind of level.available)
        for (const grade of [1, 2, 3] as const) expect(keys).toContain(frames[towerArt(kind, grade)][0])
      for (const group of level.waves.flatMap((w) => w.groups)) {
        expect(keys).toContain(frames[group.kind][0])
        expect(keys).toContain(frames[`${group.kind}0`][0])
      }
    }
    expect(Object.keys(TOWERS)).toHaveLength(8)
    expect(Object.keys(ENEMIES)).toHaveLength(12)
  })

  it('一星解锁下一关，全通后先补最前面未满的关，满星后可重温末关', () => {
    const profile = createProfile()
    for (const [index, level] of LEVELS.entries()) {
      expect(nextLevel(profile)).toBe(index)
      expect(unlocked(index, profile)).toBe(true)
      if (index + 1 < LEVELS.length) expect(unlocked(index + 1, profile)).toBe(false)
      profile.stars[level.id] = index === 3 ? 1 : 3
    }
    expect(nextLevel(profile)).toBe(3)
    profile.stars[LEVELS[3].id] = 3
    expect(nextLevel(profile)).toBe(LEVELS.length - 1)
  })

  it('工坊拒绝只给风车或超出三槽，也不能让风车替代攻击塔解决开局', () => {
    const level = LEVELS[0]
    expect(validateLevel({ ...level, available: ['fan'] })).not.toEqual([])
    expect(validateLevel({ ...level, available: ['nut', 'bell', 'pod', 'fan'] })).not.toEqual([])
    expect(validateLevel({ ...level, available: ['fan', 'prism'], gold: 140 })).not.toEqual([])
  })

  for (const level of LEVELS) {
    it(`${level.name} 两种开局都能纯塔三星，主案可逐步复演，空场必败`, () => {
      expect(level.affinities).toBe(true)
      const [first, second, empty] = campaign[level.id]
      const a = simulate(level, first)
      expect(a.stars).toBe(3)
      expect(a.stats.lights).toBe(first.lights?.length ?? 0)
      expect(a.stats.cleared).toBe(level.sites.filter((site) => site.crystal).length)
      replay(level, a)
      const b = simulate(level, second)
      expect(b.stars).toBe(3)
      expect(b.record[0]).not.toEqual(a.record[0])
      expect(simulate(level, empty).phase).toBe('lost')
    })
  }

  it('星灯古树仅用逐光盏防空，第九波点名露珠医可挽回漏怪', () => {
    const level = LEVELS[9]
    const automatic = simulate(level, { ...prismAirDefense, focus: undefined }, 7)
    const aimed = simulate(level, prismAirDefense, 7)
    expect(automatic.hearts).toBe(7)
    expect(automatic.stats.firstLeakWave).toBe(9)
    expect(aimed.stars).toBe(3)
    expect(aimed.spent).toBe(automatic.spent)
    expect(aimed.towers.filter((t) => t.kind === 'prism')).toHaveLength(5)
    expect(aimed.towers.filter((t) => t.kind === 'nut')).toHaveLength(2)
    expect(aimed.towers).toHaveLength(7)
    const orders = aimed.record.map(({ command }) => command)
    const other = orders.filter((cmd) => cmd.op !== 'focus' || cmd.target?.type !== 'enemy')
    expect(other).toEqual(automatic.record.map(({ command }) => command))
    expect(replay(level, aimed)).toEqual([{ wave: 9, offset: 18 * HZ, kind: 'medic' }])
  })
})
