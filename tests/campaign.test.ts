import { describe, expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { ENEMIES, LEVELS, TOWERS } from '../src/core/content'
import { ENEMY_IDS, TOWER_IDS } from '../src/core/types'
import { validateLevel } from '../src/core/validate'
import { battleArt } from '../src/platform/images'
import { frames, towerArt } from '../src/rendering/atlas'
import { createProfile } from '../src/storage/profile'
import { nextLevel, unlocked } from '../src/ui/menu'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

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
    it(`${level.name} 三星记录能逐步复演，另一路可赢，空场必败`, () => {
      const [first, second, empty] = campaign[level.id]
      const a = simulate(level, first)
      expect(a.stars).toBe(3)
      expect(a.stats.lights).toBe(first.lights?.length ?? 0)
      expect(a.stats.cleared).toBe(level.sites.filter((site) => site.crystal).length)
      const battle = new Battle(level, a.seed)
      let pos = 0
      for (let i = 0; i < a.ticks; i++) {
        while (a.record[pos]?.tick === i) expect(battle.command(a.record[pos++].command).ok).toBe(true)
        battle.step()
        battle.drain()
      }
      expect(pos).toBe(a.record.length)
      expect(battle.phase).toBe('won')
      expect(battle.stats).toEqual(a.stats)
      expect(battle.gold).toEqual(a.gold)
      const b = simulate(level, second)
      expect(b.phase).toBe('won')
      expect(b.record).not.toEqual(a.record)
      expect(simulate(level, empty).phase).toBe('lost')
    })
  }
})
