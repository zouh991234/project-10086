import { describe, it, expect } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { openingOf } from '../src/core/opening'
import { Board } from '../src/rendering/board'
import { nextTarget, pickTarget } from '../src/rendering/hit'
import { Viewport } from '../src/rendering/viewport'
import { waveCue, waveRoster, waveSummary } from '../src/ui/waves'

describe('手机与键盘辅助操作', () => {
  it('只复用开波前的布阵，扣款按原价，随时可无损改阵', () => {
    const g = new Battle(LEVELS[0])
    expect(openingOf(g)).toBeUndefined()
    g.command({ op: 'build', site: 0, kind: 'pod' })
    g.command({ op: 'sell', site: 0 })
    g.command({ op: 'build', site: 2, kind: 'pod' })
    g.command({ op: 'upgrade', site: 2 })
    g.command({ op: 'focus', target: { type: 'crystal', site: 8 } })
    g.command({ op: 'launch' })
    g.command({ op: 'sell', site: 2 })
    while (g.phase === 'active' || g.phase === 'break') g.step()
    expect(g.phase).toBe('lost')
    const fresh = openingOf(g)
    expect(fresh?.phase).toBe('ready')
    expect(fresh?.tick).toBe(0)
    expect(fresh?.towers).toMatchObject([{ kind: 'pod', grade: 2, site: 2 }])
    expect(fresh?.gold).toBe(10)
    expect(fresh?.refund(2)).toBe(170)
    expect(fresh?.focus).toBeNull()
    expect(fresh?.drain()).toEqual([])
  })

  it('小屏建造时不抢选旁边的蜜晶，点灯时不落到空台和风车上', () => {
    const level = LEVELS[2]
    const g = new Battle(level)
    const board = new Board(level, {})
    const v = new Viewport(320, 568, { top: 64, bottom: 182 })
    const crystal = g.crystals[0]
    const projected = v.project(crystal)
    const tap = { x: projected.x, y: projected.y - v.scale * 20 }
    expect(pickTarget(g, board, v, tap, { site: null, kind: null, lighting: false }, 1).site).toBe(
      crystal.site,
    )
    expect(pickTarget(g, board, v, tap, { site: null, kind: 'pod', lighting: false }, 1)).toEqual({
      blocked: crystal.site,
      site: -1,
      enemy: -1,
    })
    const grotto = LEVELS[6]
    const fan = new Battle(grotto)
    const site = grotto.sites.findIndex((s) => !s.crystal)
    expect(fan.command({ op: 'build', kind: 'fan', site }).ok).toBe(true)
    expect(
      pickTarget(
        fan,
        new Board(grotto, {}),
        v,
        v.project(grotto.sites[site]),
        { site: null, kind: null, lighting: true },
        1,
      ),
    ).toEqual({ site: -1, enemy: -1, blocked: site })
  })

  it('可以提前点名远处的医生，再按剩余路程轮换', () => {
    const sample = LEVELS[0]
    const groups = (['puff', 'medic', 'fox'] as const).map((kind) => ({
      kind,
      path: 0,
      at: 0,
      count: 1,
      gap: 1,
    }))
    const g = new Battle({ ...sample, waves: [{ title: '追击', groups }] })
    expect(nextTarget(g)).toBeUndefined()
    g.command({ op: 'build', kind: 'pod', site: 0 })
    g.command({ op: 'launch' })
    g.step()
    expect(nextTarget(g)?.kind).toBe('medic')
    for (let i = 0; i < 9; i++) g.step()
    const medic = nextTarget(g)
    expect(medic?.kind).toBe('medic')
    g.command({ op: 'focus', target: { type: 'enemy', id: medic?.id ?? 0 } })
    expect(nextTarget(g)?.kind).toBe('fox')
    expect(g.enemies.map((e) => e.kind)).toEqual(['puff', 'medic', 'fox'])
  })

  it('同一波按入口统计，屏幕旋转时改变方位，首领数量不混入小怪', () => {
    const level = LEVELS[9]
    const last = level.waves[level.waves.length - 1]
    expect(waveSummary(last)).toEqual({ kind: 'moth', mixed: true, count: 25 })
    expect(waveCue(level, last, true)).toContain('右路')
    expect(waveCue(level, last, false)).toContain('上路')
    expect(waveRoster(level, last, true).find((g) => g.kind === 'moth')).toEqual({
      gate: '右路',
      kind: 'moth',
      count: 1,
    })
    expect(waveRoster(LEVELS[7], LEVELS[7].waves[7], false).every((g) => g.gate === '')).toBe(true)
  })
})
