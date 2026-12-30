import { describe, expect, it } from 'vitest'
import config from '../data/matchups.json'
import { Battle } from '../src/core/battle'
import { chapterIndex, CLASSIC_LEVELS, LEVELS, TOWERS } from '../src/core/content'
import { canHit, enemyHealth, enemyProfile, strikePower, towerProfile } from '../src/core/matchups'
import { openingOf } from '../src/core/opening'
import { coverage } from '../src/core/path'
import { ENEMY_IDS, TOWER_IDS } from '../src/core/types'
import { validateLevel, validateMatchups } from '../src/core/validate'
import { counterTowers, resistanceText } from '../src/ui/matchup-ui'

describe('地空与抗性配置', () => {
  it('配置覆盖所有种类，独立校验漏配、不可能的组合和越界百分比', () => {
    expect(validateMatchups(config)).toEqual([])
    const bad = structuredClone(config)
    bad.enemies.moth.physical = -20
    bad.enemies.turtle.hp = 0
    bad.enemies.puff.layer = 'cloud'
    bad.enemies.medic.magic = 20.5
    bad.towers.fan.targets = 'both'
    bad.heroes.king = 'support'
    Reflect.deleteProperty(bad.towers, 'pod')
    expect(validateMatchups(bad)).toHaveLength(7)
    expect(validateMatchups(null)).not.toEqual([])
    expect(validateLevel({ ...LEVELS[3], affinities: 'true' }).join()).toContain('affinities')
  })

  it('旧关的地面阵容可继续，编辑器与正式新局必须给来犯的飞行小兽留出可达火力', () => {
    const layout = { ...LEVELS[5], available: ['quill', 'nut'] }
    expect(validateLevel(layout).join()).toContain('对空')
    expect(validateLevel({ ...layout, affinities: false })).toEqual([])
    for (const [i, level] of LEVELS.entries()) {
      const old = CLASSIC_LEVELS[i]
      expect(level.affinities).toBe(true)
      expect(old.affinities).toBeUndefined()
      expect(chapterIndex(old)).toBe(i)
      expect(chapterIndex(structuredClone(level))).toBe(-1)
      expect(new Battle(level, 1, 'classic').level).toBe(old)
      expect(new Battle(level, 1, '0.4.0').level).toBe(old)
      expect(new Battle(level).level).toBe(level)
      for (const { groups } of level.waves) {
        for (const { kind, path } of groups) {
          if (enemyProfile(kind).layer !== 'air') continue
          const choices = counterTowers(level, kind)
          expect(choices.length).toBeGreaterThanOrEqual(2)
          for (const tower of choices) {
            const range = TOWERS[tower].ranks[2].range
            expect(level.sites.some((p) => coverage(level.paths[path], p, range) > 0)).toBe(true)
          }
        }
      }
    }
  })

  it('所有塔种的推荐和判定一致，控制与伤害分开，旧局不套用新血量', () => {
    for (const kind of ENEMY_IDS) {
      for (const tower of TOWER_IDS) {
        expect(canHit(tower, kind, false)).toBe(tower !== 'fan')
        expect(canHit(tower, kind)).toBe(
          tower !== 'fan' && (towerProfile(tower).targets === 'both' || enemyProfile(kind).layer === 'ground'),
        )
      }
    }
    expect(enemyHealth(LEVELS[0], 'turtle')).toBe(248)
    expect(enemyHealth(CLASSIC_LEVELS[0], 'turtle')).toBe(310)
    expect(strikePower(160, 'physical', 'turtle')).toBe(128)
    expect(strikePower(160, 'physical', 'turtle', false)).toBe(160)
    expect(strikePower(32, 'magic', 'medic')).toBe(22)
    expect(strikePower(0, 'magic', 'snail')).toBe(0)
    expect(strikePower(80, 'support', 'puff')).toBe(0)
    expect(resistanceText('puff')).toBe('')
    expect(counterTowers(LEVELS[5], 'medic')).toEqual(['pod', 'volt'])
    expect(counterTowers(LEVELS[9], 'moth')).toEqual(['prism', 'pod'])
  })

  it('续玩老局保留原塔，沿用开局一旦含有退场塔就不扣半套钱', () => {
    const game = new Battle(LEVELS[6], 10086, 'classic')
    expect(game.command({ op: 'build', kind: 'pod', site: 0 }).ok).toBe(true)
    expect(openingOf(game)?.level).toBe(LEVELS[6])
    expect(game.command({ op: 'build', kind: 'nut', site: 2 }).ok).toBe(true)
    const gold = game.gold
    expect(openingOf(game)).toBeUndefined()
    expect(game.gold).toBe(gold)
    expect(game.towers).toHaveLength(2)
  })
})
