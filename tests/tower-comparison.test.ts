import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { TOWER_IDS } from '../src/core/types'
import { hint, towerComparison } from '../src/ui/hud'

test('风车麦丘刚建好棘羽矢，即使暂时买不起也能对照伤害、间隔、穿透和射程', () => {
  const game = new Battle(LEVELS[1])
  const site = game.level.sites.findIndex((s) => !s.crystal)
  expect(game.command({ op: 'build', kind: 'quill', site })).toEqual({ ok: true })
  expect(game.gold).toBe(90)
  const { kind, grade } = game.towers[0]
  expect(towerComparison(kind, grade)).toEqual([
    ['单发威力', '30→47'],
    ['基础间隔', '0.97→0.87秒'],
    ['穿透', '3→4'],
  ])
  expect(hint(game, { site, lighting: false, kind: null }, true, false)).toBe('升级 · 射程 280 → 300')
})

test('豆荚只列一次单发伤害，爆栗另列爆炸半径，射击间隔按秒显示', () => {
  expect(towerComparison('pod', 1)).toEqual([
    ['单发威力', '16→25'],
    ['基础间隔', '0.4→0.37秒'],
  ])
  expect(towerComparison('nut', 2)).toEqual([
    ['单发威力', '68→102'],
    ['基础间隔', '1.1→1秒'],
    ['爆炸半径', '108→126'],
  ])
})

test('风车苔只比较邻塔加速和范围，满级不虚构下一级', () => {
  expect(towerComparison('fan', 1)).toEqual([
    ['邻塔加速', '12%→18%'],
    ['加速范围', '210→235'],
  ])
  expect(towerComparison('fan', 3)).toEqual([
    ['邻塔加速', '25%'],
    ['加速范围', '260'],
  ])
  expect(towerComparison('quill', 3)).toEqual([
    ['单发威力', '70'],
    ['基础间隔', '0.77秒'],
    ['穿透', '5'],
  ])
})

test('八种塔的箭头右侧与实际升到下一级后显示的数值一致', () => {
  for (const kind of TOWER_IDS) {
    const current = towerComparison(kind, 1)
    const next = towerComparison(kind, 2)
    const full = towerComparison(kind, 3)
    for (const [i, [label, value]] of current.entries()) {
      const [first, second] = value.replace('秒', '').split('→')
      const [secondNow, third] = next[i][1].replace('秒', '').split('→')
      expect(first).toMatch(/^\d+(\.\d+)?%?$/)
      expect(secondNow).toBe(second)
      expect(full[i][0]).toBe(label)
      expect(full[i][1].replace('秒', '')).toBe(third)
    }
  }
})
