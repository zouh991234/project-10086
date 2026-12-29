import { afterEach, expect, it, vi } from 'vitest'
import { evaluateAchievements } from '../src/achievements'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { Finale } from '../src/ui/finale'
import { hud } from '../src/ui/hud'
import { prismProofs } from '../tools/achievement-trials'

function plaque() {
  const percent = { textContent: '' }
  const classes = new Set<string>()
  const button = {
    dataset: { phase: '' },
    classList: {
      add(...keys: string[]) {
        for (const key of keys) classes.add(key)
      },
      remove(...keys: string[]) {
        for (const key of keys) classes.delete(key)
      },
    },
    style: { setProperty: vi.fn() },
    insertAdjacentHTML: vi.fn(),
    querySelector: (name: string) => (name === '.finale-percent' ? percent : null),
    setAttribute: vi.fn(),
  }
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'threat' ? button : null) })
  return { button, classes, percent }
}

const sanctum = LEVELS.find((level) => level.id === 'sanctum')
if (!sanctum) throw new Error('缺少星灯古树')

afterEach(() => vi.unstubAllGlobals())

it('十二秒接星全程保持原始输入、击杀与召援顺序，首领条只在生命或阶段变化时更新', () => {
  const proof = prismProofs().find((p) => p.levelId === sanctum.id)
  if (!proof) throw new Error('缺少终章挑战输入')
  const game = new Battle(sanctum, proof.seed)
  const finale = new Finale()
  const { button, classes, percent } = plaque()
  let cursor = 0
  let changes = 0
  let previousHp = -1
  const stages: string[] = []
  for (let t = 0; t < proof.tick; t++) {
    while (proof.record[cursor]?.tick === t) {
      expect(game.command(proof.record[cursor++].command).ok).toBe(true)
    }
    game.step()
    finale.render(game, false)
    // 多个刷新帧共享同一逻辑步时，不能重复写入或截走游戏事件。
    finale.render(game, false)
    const boss = game.enemies.find((e) => e.kind === 'moth')
    const events = game.drain()
    for (const event of events) {
      if (event.enemy === 'moth' && ['boss', 'rage', 'split', 'kill'].includes(event.type)) {
        stages.push(event.type)
      }
    }
    if (events.some((e) => e.type === 'boss')) {
      expect(classes.has('finale-arrival')).toBe(true)
      expect(percent.textContent).toBe('100%')
    }
    if (events.some((e) => e.type === 'rage')) {
      expect(events.find((e) => e.type === 'split' && e.enemy === 'moth')?.amount).toBe(4)
      expect(classes.has('finale-call')).toBe(true)
    }
    if (boss && boss.hp !== previousHp) {
      previousHp = boss.hp
      changes++
      expect(button.dataset.phase).toBe(boss.enraged ? 'summoned' : 'approach')
      expect(button.style.setProperty).toHaveBeenLastCalledWith('--moth-life', String(boss.hp / boss.maxHp))
      expect(button.setAttribute).toHaveBeenLastCalledWith(
        'aria-description',
        expect.stringContaining(`${boss.hp} / ${boss.maxHp}`),
      )
    }
  }
  expect(game.phase).toBe('won')
  expect(game.stars).toBe(3)
  expect(game.record).toEqual(proof.record)
  expect(evaluateAchievements({}, game)[proof.id]).toBe(1)
  expect(stages).toEqual(['boss', 'rage', 'split', 'kill'])
  expect(changes).toBeGreaterThan(1)
  expect(button.insertAdjacentHTML).toHaveBeenCalledTimes(1)
  expect(button.insertAdjacentHTML).toHaveBeenCalledWith(
    'beforeend',
    expect.stringContaining('finale-meter'),
  )
  expect(button.style.setProperty).toHaveBeenCalledTimes(changes)
  expect(button.setAttribute).toHaveBeenCalledTimes(changes)
  expect(hud(sanctum.name)).toContain('id="threat" data-act="boss"')
})

it('半血前不提前报 50%，切换低动态不重播，残血续玩不补播登场与召援', () => {
  const game = new Battle({
    ...sanctum,
    waves: [{ title: '终战', groups: [{ kind: 'moth', path: 0, count: 1, at: 0, gap: 1 }] }],
  })
  const finale = new Finale()
  const { button, classes, percent } = plaque()
  finale.render(game, false)
  game.command({ op: 'launch' })
  game.step()
  const moth = game.enemies[0]
  moth.hp = 1351
  finale.render(game, false)
  expect(percent.textContent).toBe('51%')
  expect(button.dataset.phase).toBe('approach')
  moth.hp = 1350
  moth.enraged = true
  finale.render(game, true)
  expect(percent.textContent).toBe('50%')
  expect(button.dataset.phase).toBe('summoned')
  finale.render(game, false)
  expect([...classes]).toEqual(['finale'])
  moth.hp = 1
  game.command({ op: 'pause' })
  const resumed = new Finale()
  const next = plaque()
  resumed.render(game, false)
  game.command({ op: 'resume' })
  resumed.render(game, false)
  expect(next.percent.textContent).toBe('1%')
  expect(next.button.dataset.phase).toBe('summoned')
  expect([...next.classes]).toEqual(['finale'])
  expect(next.button.insertAdjacentHTML).toHaveBeenCalledTimes(1)
  expect(next.button.style.setProperty).toHaveBeenCalledTimes(1)
})
