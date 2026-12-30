import { expect, it } from 'vitest'
import { Battle } from '../src/core/battle'
import { inRange } from '../src/core/combat'
import { LEVELS } from '../src/core/content'
import { HZ, type Enemy } from '../src/core/types'
import { detail } from '../src/ui/fieldbook/details'
import { invest, type Strategy } from '../tools/strategies'

// 前九波同一购买顺序、波间清障、纯塔不点灯。木台下标从 0 开始，对应图鉴的 1 至 12 号。
const opening: Strategy = {
  name: '古树末波余光对照',
  clear: 'break',
  purchases: [
    [0, 'pod'],
    [1, 'pod'],
    [2, 'nut'],
    [3, 'pod'],
    [5, 'nut'],
    [2, 'nut', 2],
    [5, 'nut', 2],
    [0, 'pod', 3],
    [1, 'pod', 3],
    [2, 'nut', 3],
    [5, 'nut', 3],
    [3, 'pod', 3],
    [8, 'pod', 3],
    [9, 'pod', 3],
  ],
}

function replay(kind: 'pod' | 'prism', at: number) {
  const battle = new Battle(LEVELS[9], 10086)
  invest(battle, opening)
  expect(battle.command({ op: 'launch' }).ok).toBe(true)
  for (let i = 0; i < 8000 && battle.wave < 10; i++) {
    const resting = battle.phase === 'break'
    if (
      (battle.tick - battle.launchedAt) % HZ === 0 ||
      (resting && battle.breakLeft === battle.level.breakTicks)
    ) {
      invest(battle, opening)
      if (resting && !battle.focus) {
        const target = battle.crystals.find((c) => battle.towers.some((tower) => inRange(tower, c)))
        if (target)
          expect(battle.command({ op: 'focus', target: { type: 'crystal', site: target.site } }).ok).toBe(
            true,
          )
      }
    }
    battle.step()
    battle.drain()
  }
  expect([battle.wave, battle.tick, battle.gold, battle.hearts, battle.crystals.length]).toEqual([
    10, 5966, 743, 10, 0,
  ])
  expect(battle.command({ op: 'build', site: 7, kind }).ok).toBe(true)
  for (let i = 0; i < 2; i++) expect(battle.command({ op: 'upgrade', site: 7 }).ok).toBe(true)
  const balance = battle.gold
  let boss: Enemy | undefined
  let hits = 0
  for (let i = 0; i < 3000 && battle.phase === 'active'; i++) {
    const offset = battle.tick - battle.launchedAt
    if (offset === 3 * HZ) {
      boss = battle.enemies.find((enemy) => enemy.kind === 'moth')
      if (!boss) throw new Error('蛾王没有在第 3 秒前出现')
      expect(battle.command({ op: 'focus', target: { type: 'enemy', id: boss.id } }).ok).toBe(true)
    }
    if (offset === at * HZ) {
      expect(battle.links(7)).toEqual(kind === 'prism' ? [7, 0, 3, 8] : [7, 0, 3])
      expect(battle.command({ op: 'light', site: 7 }).ok).toBe(true)
      const remote = battle.towers.find((tower) => tower.site === 8)
      expect(remote?.litUntil).toBe(kind === 'prism' ? battle.tick + 4 * HZ : 0)
    }
    battle.step()
    const events = battle.drain()
    if (offset >= at * HZ && offset < (at + 4) * HZ) {
      hits += events.filter((e) => e.type === 'impact' && e.site === 8 && e.enemyId === boss?.id).length
    }
  }
  expect(battle.stats.lights).toBe(1)
  return {
    balance,
    hits,
    hp: boss?.hp,
    hearts: battle.hearts,
    stars: battle.stars,
    leak: battle.stats.lastLeak,
  }
}

it('古树末波同阵容只换 8 号三级塔，早灯省金，晚灯靠 9 号豆荚接力补足火力', () => {
  const pod = replay('pod', 8)
  const lamp = replay('prism', 8)
  expect([pod.stars, lamp.stars, pod.balance - lamp.balance]).toEqual([3, 3, 170])
  expect(replay('pod', 14)).toMatchObject({ hits: 8, hp: 23, hearts: 0, stars: 0, leak: 'moth' })
  expect(replay('prism', 14)).toMatchObject({ hits: 17, hp: 0, hearts: 10, stars: 3 })
  const page = detail({ section: 'how', id: 'relay' })
  for (const fact of ['第 8 秒', '170 金', '第 14 秒', '9 号豆荚再亮 4 秒', '17 发', '8 发', '23 血']) {
    expect(page).toContain(fact)
  }
  expect(detail({ section: 'towers', id: 'prism' })).toContain('data-id="relay"')
  expect(detail({ section: 'stages', id: 'sanctum', wave: 10 })).toContain('data-id="relay"')
})
