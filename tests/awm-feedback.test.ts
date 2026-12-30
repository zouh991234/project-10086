import { afterAll, beforeAll, expect, test, vi } from 'vitest'

let snipeResult: typeof import('../src/ui/session').snipeResult

beforeAll(async () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  snipeResult = (await import('../src/ui/session')).snipeResult
})

afterAll(() => vi.unstubAllGlobals())

test('同样的狙击遇到物抗按实际减伤反馈，余血不足时只报真实扣血', () => {
  const hit = { tick: 10, damage: 128, shield: 0 }
  expect(snipeResult({ kind: 'turtle', hp: 129 }, hit, true)).toBe('AWM 命中岩甲龟 · 物抗挡 32，扣血 128')
  expect(snipeResult({ kind: 'turtle', hp: 128 }, hit, true)).toBe('AWM 击倒岩甲龟 · 打掉最后 128 点血')
})

test.each([3, 8, 28, 106, 160])('狙击打完岩甲龟最后 %i 点血，说明为什么只扣这些', (hp) => {
  expect(snipeResult({ kind: 'turtle', hp }, { tick: 10, damage: hp, shield: 0 })).toBe(
    `AWM 击倒岩甲龟 · 打掉最后 ${hp} 点血`,
  )
})

test('狙击后还剩 1 血，同一步后续火力即使击倒目标也不算狙击击倒', () => {
  expect(snipeResult({ kind: 'turtle', hp: 161 }, { tick: 10, damage: 160, shield: 0 })).toBe(
    'AWM 命中岩甲龟 · 扣血 160',
  )
})

test('护甲与护盾分别解释实扣，削盾不算扣血', () => {
  expect(snipeResult({ kind: 'snail', hp: 160 }, { tick: 10, damage: 153, shield: 0 })).toBe(
    'AWM 命中铆钉螺 · 护甲挡 7，扣血 153',
  )
  expect(snipeResult({ kind: 'crab', hp: 130, shield: 72 }, { tick: 10, damage: 88, shield: 72 })).toBe(
    'AWM 命中玻璃螯 · 削盾 72，扣血 88',
  )
  expect(snipeResult({ kind: 'crab', hp: 80, shield: 80 }, { tick: 10, damage: 80, shield: 80 })).toBe(
    'AWM 击倒玻璃螯 · 削盾 80，扣血 80',
  )
})

test('只扣除命中当步先结算的灼伤，不把这部分报成狙击伤害', () => {
  const hit = { tick: 10, damage: 160, shield: 0 }
  expect(snipeResult({ kind: 'turtle', hp: 180, burn: 20, burnNext: 10 }, hit)).toBe(
    'AWM 击倒岩甲龟 · 打掉最后 160 点血',
  )
  expect(snipeResult({ kind: 'turtle', hp: 180, burn: 20, burnNext: 11 }, hit)).toBe(
    'AWM 命中岩甲龟 · 扣血 160',
  )
})
