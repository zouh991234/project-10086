import { describe, expect, it } from 'vitest'
import { purchaseRule } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { beforeWave, regroupWave } from '../src/core/opening'
import { HZ, type RecordEntry } from '../src/core/types'
import { settlement } from '../src/ui/menu'
import { roadAhead } from '../src/ui/route-coverage'
import { scouting } from '../src/ui/scouting'
import { shotPreview } from '../src/ui/target-readout'
import { prismTrials } from '../tools/achievement-trials'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

function play(game: Battle, record: RecordEntry[], until: number) {
  let index = 0
  while (game.tick < until && game.phase !== 'lost' && game.phase !== 'won') {
    while (record[index]?.tick === game.tick) {
      const result = game.command(record[index++].command)
      if (!result.ok) throw new Error(result.reason)
    }
    game.step()
  }
  return game
}

describe('失守后重新布防', () => {
  it('合波保留上一波在场的露珠医和实际来路，不从新一波的编队猜测', () => {
    const level = LEVELS[9]
    const run = simulate(level, campaign.sanctum[0])
    const game = play(new Battle(level, run.seed, 'current', 'guo'), run.record, 2982)
    for (const site of [5, 8]) expect(game.command({ op: 'sell', site }).ok).toBe(true)
    expect(game.command({ op: 'focus', target: { type: 'enemy', id: 71 } }).ok).toBe(true)
    expect(game.command({ op: 'rush' }).ok).toBe(true)
    expect(game.wave).toBe(6)
    const preview = scouting(level, 5, false, game)
    expect(preview).toContain('第 5 波 · 下路 · 露珠医')
    expect(preview).toContain('9 号木台建豆荚连射')
    expect(game.command({ op: 'build', kind: 'pod', site: 8 }).ok).toBe(true)
    play(game, [], 3190)
    expect(game.hearts).toBe(10)
    expect(game.enemies.some((e) => e.id === 71)).toBe(false)
  })

  it('古树只给下路留一座对空塔，战报能说明上路缺口', () => {
    const level = LEVELS[9]
    const plan = simulate(level, {
      name: '上路漏防',
      clear: 'break',
      purchases: [
        [2, 'nut', 2],
        [1, 'pod'],
        [2, 'nut', 3],
        [5, 'nut', 3],
        [1, 'pod', 3],
        [0, 'nut', 3],
        [3, 'nut', 3],
      ],
    })
    const game = play(new Battle(level, plan.seed, 'current', 'guo'), plan.record, 7500)
    expect(game.breach?.hp).toBe(2700)
    expect(settlement(game, 9)).toContain('这一路没有对空火力')
  })

  it('二级塔若受限不能升三级，点名提示不能建议升级', () => {
    const level = LEVELS[6]
    const plan = prismTrials(10086).find(({ pass }) => pass.level === level)
    if (!plan) throw Error('缺少晶芽石窟的正式挑战路线')
    const game = new Battle(level, 10086, 'current', 'guo')
    game.command({ op: 'guard', resting: true })
    play(game, plan.pass.record, 4047)
    const tower = game.towers.find(({ site }) => site === 7)
    const enemy = game.enemies.find(({ id }) => id === 177)
    if (!tower || !enemy) throw Error('没有遇到尾段射程差异')
    const road = roadAhead(level.paths[enemy.path], enemy)
    const guard = purchaseRule(game, 'prism-grotto')
    expect(shotPreview(tower.kind, tower.grade, enemy, road, tower)).toBe('升级后能拦')
    expect(shotPreview(tower.kind, tower.grade, enemy, road, tower, guard)).toBe('挑战限升，够不到')
  })

  it('古树重做末波，保留九波真实资源，原样重打仍失败，推迟点灯能三星', () => {
    const level = LEVELS[9]
    const plan = campaign.sanctum[0]
    const lights = plan.lights?.filter((l) => l.wave < 10) ?? []
    const run = simulate(level, { ...plan, lights: [...lights, { wave: 10, site: 2, offset: 8 * HZ }] })
    const game = play(new Battle(level, run.seed), run.record, run.ticks)
    expect(game.phase).toBe('lost')
    expect(game.breach).toMatchObject({ hp: 700, focused: false })
    const guarded = play(new Battle(level, run.seed, 'current', 'guo'), run.record, run.ticks)
    expect(guarded.breach?.hp).toBe(674)
    expect(regroupWave(game)).toBe(10)
    expect(regroupWave(game, 'prism-sanctum')).toBeUndefined()
    expect(settlement(game, 9)).toContain('重打第 10 波')
    expect(settlement(game, 9)).toContain('先点首领牌')
    const retry = beforeWave(game, 10)
    if (!retry) throw Error('没有找到第九波结束时的休整点')
    expect(retry.phase).toBe('break')
    expect(retry.breakLeft).toBe(level.breakTicks)
    expect(retry.record).toEqual(run.record.filter((row) => row.tick < retry.tick))
    const profit = [retry.gold, retry.sparks, retry.hearts]
    const twice = beforeWave(game, 10)
    if (!twice) throw Error('再次查看战报改变了历史')
    const tail = run.record.slice(retry.record.length)
    play(retry, tail, run.ticks)
    expect(retry.breach).toEqual(game.breach)
    expect([twice.gold, twice.sparks, twice.hearts]).toEqual(profit)
    const light = tail.find((row) => row.command.op === 'light')
    if (!light) throw Error('缺少末波点灯')
    play(twice, [{ ...light, tick: light.tick + 6 * HZ }], 8000)
    expect(twice.stars).toBe(3)
    expect(regroupWave(twice)).toBeUndefined()
    expect(game.record).toEqual(run.record)
  })

  it('合波没有插入原先不存在的间隙，空阵、旧局和第一波不开放重打', () => {
    const game = new Battle(LEVELS[0])
    game.command({ op: 'launch' })
    play(game, [], 3500)
    expect(game.phase).toBe('lost')
    expect(regroupWave(game)).toBeUndefined()
    const level = LEVELS[5]
    const route = simulate(level, campaign.nocturne[0])
    const combined = play(new Battle(level), route.record, 2399)
    expect(regroupWave(combined)).toBeUndefined()
    expect(combined.command({ op: 'rush' }).ok).toBe(true)
    for (const { site } of [...combined.towers])
      expect(combined.command({ op: 'sell', site }).ok).toBe(true)
    play(combined, [], 6000)
    expect(combined.phase).toBe('lost')
    expect(combined.wave).toBe(5)
    expect(regroupWave(combined)).toBe(4)
    expect(beforeWave(combined, 5)).toBeUndefined()
    expect(beforeWave(combined, 4)?.phase).toBe('break')
    const first = new Battle({ ...LEVELS[0], hearts: 1 })
    first.command({ op: 'build', kind: 'pod', site: 0 })
    first.command({ op: 'launch' })
    play(first, [], 3000)
    expect(first.wave).toBe(1)
    expect(regroupWave(first)).toBeUndefined()
    const classic = new Battle(LEVELS[1], 10086, 'classic')
    classic.command({ op: 'build', kind: 'pod', site: 0 })
    classic.command({ op: 'launch' })
    play(classic, [], 6000)
    expect(classic.phase).toBe('lost')
    expect(regroupWave(classic)).toBeUndefined()
  })
})
