import { expect, test } from 'vitest'
import { heroTarget } from '../../src/core/hero'
import { HZ } from '../../src/core/types'
import { nextLetter, result } from './interface'
import { type Choice, createTrial, defaultChoice, presets, replay } from './model'

function settle(choice: Choice, casts: number[] = [], delivered: string[] = []) {
  const score = replay(choice, casts)
  const wins = new Set(delivered)
  if (score.phase === 'won') {
    wins.add(choice.scenario)
    wins.add(`${choice.scenario}-${choice.bridge}`)
  }
  const html = result({ choice, score }, undefined, wins)
  const tip = html.match(/<p class="tip">([^<]*)<\/p>/)?.[1]
  return { html, tip, score, next: nextLetter(wins) }
}

test('潮群短渠第 7.3 秒减速失守，先提示原阵不出招，不能再推桥头炮阵或长渠', () => {
  const choice: Choice = { ...defaultChoice, hero: 'wei' }
  const early = settle(choice, [219])
  expect(early.score).toMatchObject({ hearts: 0, kills: 8, skillHits: 4, leaks: 3 })
  expect(early.score.leaksByEnemy.map(({ kind }) => kind)).toEqual(['mole', 'mole', 'mole'])
  expect(early.tip).toContain('先不出招')
  expect(early.tip).toContain('漏了 3 只掘根鼹')
  expect(early.tip).not.toContain('桥头炮阵')
  expect(early.html).toContain('同阵不出招，拦住 23 只，余 5 灯')
  expect(early.html).not.toContain('data-act="reverse"')
  expect(early.html).toContain('data-act="choose" class="gold"')
})

test('掘根鼹冲到前排时能照着提示减速，晚一两秒也能守住', () => {
  for (const seed of [10086, 1, 42, 2026]) {
    const choice: Choice = { ...defaultChoice, hero: 'wei', seed }
    const trial = createTrial(choice)
    const { battle } = trial
    expect(trial.launch().ok).toBe(true)
    while (battle.phase === 'active' && heroTarget(battle.enemies, battle.focus)?.kind !== 'mole') {
      trial.step()
    }
    expect(battle.phase).toBe('active')
    expect(battle.tick).toBeGreaterThan(219)
    for (const delay of [0, HZ, 2 * HZ]) {
      expect(replay(choice, [battle.tick + delay])).toMatchObject({ hearts: 5, kills: 23 })
    }
  }
})

test('不出招和第 12.7 秒减速都送达，首次下一封对应暮冠压桥，已送达后按进度前往两岸', () => {
  const choice: Choice = { ...defaultChoice, hero: 'wei' }
  for (const casts of [[], [381]]) {
    const { score, next, tip, html } = settle(choice, casts)
    expect(score).toMatchObject({ hearts: 5, kills: 23 })
    expect(next).toBe('escort')
    expect(tip).toContain('暮冠兽')
    expect(html).toContain('data-act="advance" class="gold"')
    expect(html).not.toContain('data-act="reverse"')
  }
  const later = settle(choice, [381], ['escort'])
  expect(later.next).toBe('relay')
  expect(later.tip).toContain('两岸急件')
})

test('首两封只能从失守的不利桥换到另一条路，不能把玩家引回无解的桥', () => {
  for (const scenario of ['surge', 'escort'] as const) {
    for (const preset of ['battery', 'watch'] as const) {
      const bridge = scenario === 'surge' ? 'long' : 'short'
      const other = bridge === 'long' ? 'short' : 'long'
      const change = settle({ ...defaultChoice, scenario, bridge, preset })
      expect(change.score.phase).toBe('lost')
      expect(change.html).toContain('data-act="reverse" class="gold"')
      expect(change.tip).not.toContain(presets[preset].name)
      const keep = settle({ ...defaultChoice, scenario, bridge: other, preset })
      expect(keep.html).not.toContain('data-act="reverse"')
      expect(keep.tip).not.toContain(presets[preset].name)
    }
  }
})

test('暮冠压桥和两岸急件也先看同阵不出招的结果，送达但少灯时仍可比较', () => {
  const setup: Choice = { ...defaultChoice, bridge: 'long', hero: 'wei', preset: 'watch' }
  for (const scenario of ['escort', 'relay'] as const) {
    const choice = { ...setup, scenario }
    const round = settle(choice, [scenario === 'escort' ? 4 * HZ : 5 * HZ])
    expect(round.score.phase).toBe('lost')
    expect(round.tip).toContain('先不出招')
    expect(round.tip).not.toContain('分岸哨阵')
    expect(round.html.includes('data-act="reverse"')).toBe(scenario === 'relay')
  }
  const partial = settle({ ...setup, scenario: 'relay' }, [190])
  expect(partial.score.hearts).toBe(2)
  expect(partial.tip).toContain('先不出招')
  expect(partial.html).toContain('data-act="reverse"')
})

test('两岸急件两桥均可换阵重试，失败时只建议当前阵型以外的有效选择', () => {
  for (const bridge of ['short', 'long'] as const) {
    const preset = bridge === 'short' ? 'watch' : 'battery'
    const replacement = bridge === 'short' ? 'battery' : 'watch'
    const choice: Choice = { ...defaultChoice, scenario: 'relay', bridge, preset }
    const { score, html, tip } = settle(choice)
    expect(score.phase).toBe('lost')
    expect(tip).not.toContain(presets[preset].name)
    expect(tip).toContain(presets[replacement].name)
    expect(replay({ ...choice, preset: replacement }).hearts).toBe(5)
    expect(html).toContain('data-act="reverse"')
    expect(html).toContain('data-act="choose" class="gold"')
  }
})
