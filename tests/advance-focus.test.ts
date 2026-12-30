import { describe, expect, it } from 'vitest'
import { evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { coveredByTower } from '../src/core/combat'
import { CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { type Command, HZ } from '../src/core/types'
import { towerRecord } from '../src/player/proof'
import { nextTarget } from '../src/rendering/hit'
import { Checkpoints, RUN_KEY } from '../src/storage/checkpoint'
import { prismTrials } from '../tools/achievement-trials'
import { verifyMedal } from '../tools/verify-medal'
import { classicPrisms } from './classic-records'

const launch = { op: 'launch' } as const
const focus = (id: number) => ({ op: 'focus', target: { type: 'enemy', id } }) as const
const build = (site: number) => ({ op: 'build', site, kind: 'pod' }) as const
const send = (g: Battle, ...orders: Command[]) => {
  for (const command of orders) expect(g.command(command)).toEqual({ ok: true })
}

function twoLanes() {
  // 1 号龟更接近终点。2 号医生从左侧进入 0 号塔范围，1 号塔始终够不到医生。
  return new Battle({
    ...LEVELS[0],
    gold: 1000,
    hpScale: 12,
    sites: [
      { x: 400, y: 0 },
      { x: 480, y: 372 },
    ],
    paths: [
      [
        { x: 370, y: 200 },
        { x: 1100, y: 200 },
      ],
      [
        { x: 0, y: 0 },
        { x: 1500, y: 0 },
      ],
    ],
    waves: [
      {
        title: '守住双路',
        groups: (['turtle', 'medic'] as const).map((kind, path) => ({
          at: 0,
          gap: 1,
          count: 1,
          kind,
          path,
        })),
      },
    ],
  })
}

describe('提前点名', () => {
  it('没有塔也能切换，未出场、已离场和已暂停不能点名，同一目标再点可撤销', () => {
    const game = twoLanes()
    send(game, launch)
    expect(game.command(focus(1)).ok).toBe(false)
    game.step()
    expect(nextTarget(game)?.id).toBe(2)
    send(game, focus(2))
    expect(nextTarget(game)?.id).toBe(1)
    send(game, focus(1), { op: 'pause' })
    expect(game.command(focus(2)).ok).toBe(false)
    expect(game.focus).toEqual(focus(1).target)
    send(game, { op: 'resume' }, focus(1))
    expect(game.focus).toBeNull()
    send(game, focus(1))
    while (game.phase === 'active' && game.enemies.length > 1) game.step()
    expect(game.stats.leaks).toBe(1)
    expect(game.focus).toBeNull()
    expect(game.command(focus(1)).ok).toBe(false)
    expect(nextTarget(game)?.id).toBe(2)
  })

  it('等待时正常射击，逐塔切换，旧弹不改目标，卖光后补塔仍能接力', () => {
    const game = twoLanes()
    send(game, build(0), build(1), launch)
    game.step()
    const target = game.enemies[1]
    const inFlight = [...game.shots]
    expect(inFlight).toHaveLength(2)
    send(game, focus(target.id))
    expect(coveredByTower(game, target)).toBe(false)
    while (!coveredByTower(game, target) && game.tick < HZ * 2) game.step()
    expect(coveredByTower(game, target)).toBe(true)
    expect(game.stats.shots).toBeGreaterThan(2)
    expect(inFlight.every((shot) => shot.target.type === 'enemy' && shot.target.id === 1)).toBe(true)
    expect(game.enemies[0].hp).toBeLessThan(game.enemies[0].maxHp)
    expect(target.hp).toBe(target.maxHp)
    const at = game.tick
    while (game.tick <= at + 12 && game.towers[0].lastShot <= at) game.step()
    expect(game.shots.find((shot) => shot.site === 0)?.target).toEqual(focus(2).target)
    expect(game.shots.find((shot) => shot.site === 1)?.target).toEqual(focus(1).target)
    send(game, { op: 'sell', site: 0 })
    expect(coveredByTower(game, target)).toBe(false)
    expect(game.focus).toEqual(focus(2).target)
    send(game, build(0))
    game.step()
    expect(game.shots.at(-1)?.target).toEqual(focus(2).target)
    send(game, { op: 'focus', target: null })
    expect(game.focus).toBeNull()
  })

  it('点名的怪物被消灭后自动解除，后来的小兽不会继承编号', () => {
    const game = new Battle(LEVELS[0], 10086, 'current', 'king')
    send(game, launch)
    game.step()
    send(game, focus(1), { op: 'hero', hero: 'king' })
    game.step()
    expect(game.focus).toBeNull()
    expect(game.stats.kills).toBe(1)
    expect(game.command(focus(1)).ok).toBe(false)
  })

  it.each([
    { rules: 'classic', version: 4, leader: undefined },
    { rules: 'classic', version: 4, leader: 'king' },
    { rules: 'current', version: 5, leader: undefined },
    { rules: 'current', version: 5, leader: 'king' },
  ] as const)('v$version 断点复演保留待进射程的活敌与原出战英雄 $leader', ({ rules, version, leader }) => {
    const game = new Battle(LEVELS[0], 10086, rules, leader)
    const data = new Map<string, string>()
    const saves = new Checkpoints({
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    })
    send(game, launch)
    game.step()
    send(game, focus(1), { op: 'pause' })
    saves.save(game, 2)
    const raw = data.get(RUN_KEY) as string
    expect(JSON.parse(raw)).toMatchObject({ version, guardian: leader ?? null })
    const run = saves.load()
    expect(run?.speed).toBe(2)
    expect(run?.game.focus).toEqual(focus(1).target)
    expect(run?.game.hero.guard?.leader).toBe(leader)
    const { guardian, ...legacy } = JSON.parse(raw)
    data.set(RUN_KEY, JSON.stringify({ ...legacy, version: 1 }))
    expect(saves.load()).toBeUndefined()
    expect(saves.warning).toContain('保留原档')
  })

  it.each(['classic', 'current'] as const)('%s 休战提前点名只在塔能命中时写入炫彩证明', (rules) => {
    const pass =
      rules === 'classic' ? { ...classicPrisms[0], level: CLASSIC_LEVELS[0] } : prismTrials(10086)[0].pass
    const game = new Battle(pass.level, pass.seed, rules, 'king')
    send(game, { op: 'guard', resting: true })
    let cursor = 0
    let chosen = 0
    let at = 0
    for (let tick = 0; tick < pass.tick; tick++) {
      while (pass.record[cursor]?.tick === tick) send(game, pass.record[cursor++].command)
      const enemy = game.enemies[0]
      if (!chosen && !game.focus && game.enemies.length === 1 && !coveredByTower(game, enemy)) {
        chosen = enemy.id
        at = game.tick
        send(game, focus(chosen), focus(chosen), focus(chosen))
      }
      game.step()
    }
    expect(chosen).toBeGreaterThan(0)
    expect(game.stars).toBe(3)
    const id = `prism-${pass.level.id}`
    const record = towerRecord(game)
    const issued = record?.find(({ command }) => command.op === 'focus' && command.target?.type === 'enemy')
    expect(issued?.tick).toBeGreaterThan(at)
    expect(record?.some(({ command }) => command.op === 'guard')).toBe(false)
    const proof = {
      ...(rules === 'current' ? { version: 5 } : {}),
      id,
      levelId: pass.level.id,
      seed: pass.seed,
      tick: game.tick,
      record,
    }
    const item = { id, levelId: pass.level.id, target: 1 }
    expect(verifyMedal(proof, item, evaluateAchievements)).toBe(true)
    const raw = game.record.filter(({ command }) => command.op !== 'guard')
    expect(verifyMedal({ ...proof, record: raw }, item, evaluateAchievements)).toBe(false)
  })
})
