import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { Board } from '../src/rendering/board'
import { pickTarget } from '../src/rendering/hit'
import { Viewport } from '../src/rendering/viewport'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'

// 取自可重复的第十波画面。鼻尖与身后小兽的中心重叠，外露的龟甲仍须可点。
const tall = new Viewport(390, 844, { top: 64, bottom: 182 })
const wide = new Viewport(1280, 720, { top: 84, bottom: 182, landscapeTop: 6 })
const idle = { site: null, lighting: false, kind: null }

test.each([
  { tick: 5140, view: tall, face: [251, 145], shell: [245, 161] },
  { tick: 5178, view: tall, face: [221, 170], shell: [238, 206] },
  { tick: 5140, view: wide, face: [225, 248], shell: [249, 248] },
])('晴风草甸 $tick 步 $view.width 宽，鼻尖点名后可取消，旁边的龟仍可选', ({ tick, view, face, shell }) => {
  const level = LEVELS[0]
  const run = simulate(level, campaign.meadow[0])
  const game = new Battle(level, run.seed)
  const board = new Board(level, {})
  let cursor = 0
  while (game.tick < tick) {
    while (run.record[cursor]?.tick === game.tick) {
      expect(game.command(run.record[cursor++].command).ok).toBe(true)
    }
    game.step()
    game.drain()
  }
  const target = ([x, y]: number[]) => pickTarget(game, board, view, { x, y }, idle, 0).enemy
  const crown = game.enemies.find((e) => e.kind === 'crown')
  if (!crown) throw new Error('取样时刻没有暮冠兽')
  expect(target(face)).toBe(crown.id)
  expect(game.command({ op: 'focus', target: { type: 'enemy', id: crown.id } }).ok).toBe(true)
  expect(target(face)).toBe(crown.id)
  expect(game.command({ op: 'focus', target: null }).ok).toBe(true)
  const shellId = target(shell)
  expect(game.enemies.find((e) => e.id === shellId)?.kind).toBe('turtle')
})
