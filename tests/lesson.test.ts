import { expect, test } from 'vitest'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import type { Command } from '../src/core/types'
import type { Preview } from '../src/rendering/board'
import { hint } from '../src/ui/hud'
import { firstUpgrade, lampAdvice, nextLesson } from '../src/ui/lesson'

const meadow = LEVELS[0]
const target = (site: number | null = null): Preview => ({ site, lighting: false, kind: null })
function send(game: Battle, ...choices: Command[]) {
  for (const cmd of choices) expect(game.command(cmd)).toEqual({ ok: true })
}

test('追踪三哨守双桥时，没有萤火只建议清晶，有萤火时说明本局挑战限制', () => {
  const game = new Battle(LEVELS[2])
  send(game, { op: 'build', site: 2, kind: 'nut' }, { op: 'launch' })
  expect(lampAdvice(game, 'bridge-watch')).toBe('点蜜晶，打碎后获得金币和塔位')
  expect(lampAdvice(game)).toContain('点灯让塔射速翻倍')
  send(game, { op: 'focus', target: { type: 'crystal', site: 6 } })
  while (!game.sparks && game.tick < 600) game.step()
  expect(game.sparks).toBeGreaterThan(0)
  expect(lampAdvice(game, 'bridge-watch')).toContain('全程不点灯')
  send(game, { op: 'light', site: 2 })
  expect(game.stats.lights).toBe(1)
})

test('木台和蜜晶指路以当前局面为准，升级后不用额外点空地', () => {
  const game = new Battle(meadow)
  const view = (sel: Preview = target()) => nextLesson(game, sel, 'begin', false)
  expect(view()?.anchor).toBe('#targets [data-site="2"]')
  expect(view(target(2))?.id).toBe('seed')
  expect(view({ ...target(2), hover: 'nut' })).toBeUndefined()
  send(game, { op: 'build', site: 2, kind: 'pod' })
  expect(view()?.id).toBe('built')
  expect(view(target(2))?.id).toBe('upgrade')
  send(game, { op: 'upgrade', site: 2 })
  const goal = view(target(2))
  expect(goal?.anchor).toBe('#targets [data-site="8"]')
  expect(goal?.benefit).toContain('45 金')
  send(game, { op: 'focus', target: { type: 'crystal', site: 8 } })
  expect(view()?.id).toBe('start')
  send(game, { op: 'launch' })
  expect(view()).toBeUndefined()
  for (let i = 0; i < 68; i++) game.step()
  expect(view()?.id).toBe('spark')
  expect(view()?.tower).toBe(2)
  expect(view({ ...target(), lighting: true })).toBeUndefined()
  expect(view(target(2))?.benefit).toContain('最多 3 座塔 · 双倍射速 6 秒')
  expect(game.gold).toBe(55)
  expect(game.sparks).toBe(1)
  expect(game.stats.lights).toBe(0)
  expect(game.record).toHaveLength(4)
})

test('最后一只仍可能漏过，一级豆荚此时点灯能守住首波', () => {
  for (const light of [false, true]) {
    const game = new Battle(meadow)
    send(
      game,
      { op: 'build', kind: 'pod', site: 2 },
      { op: 'focus', target: { type: 'crystal', site: 8 } },
      { op: 'launch' },
    )
    while (game.tick < 392) game.step()
    expect(game.stats.kills).toBe(5)
    expect(game.enemies).toHaveLength(1)
    expect(nextLesson(game, target(2), 'begin', false)?.id).toBe('spark')
    if (light) send(game, { op: 'light', site: 2 })
    while (game.phase === 'active' && game.tick < 720) game.step()
    expect(game.phase).toBe('break')
    expect(game.hearts).toBe(light ? 10 : 9)
  }
})

test('草甸空场收起拖动手势，等下波出现再示范，不自动扣萤火', () => {
  const game = new Battle(meadow)
  send(
    game,
    { op: 'build', kind: 'pod', site: 2 },
    { op: 'upgrade', site: 2 },
    { op: 'focus', target: { type: 'crystal', site: 8 } },
    { op: 'launch' },
  )
  const view = (site: number | null) => nextLesson(game, target(site), 'begin', false)
  while (game.tick < 300) game.step()
  expect(game.enemies).toHaveLength(1)
  expect(view(2)?.id).toBe('spark')
  while (game.tick < 350) game.step()
  expect(game.phase).toBe('break')
  expect(view(null)?.id).toBe('reserve')
  expect(view(2)?.id).toBe('reserve')
  send(game, { op: 'build', kind: 'pod', site: 8 }, { op: 'focus', target: { type: 'crystal', site: 7 } })
  expect(view(8)?.id).toBe('spark')
  send(game, { op: 'focus', target: null })
  expect(view(2)?.id).toBe('reserve')
  while (game.tick < 490) game.step()
  expect(game.wave).toBe(2)
  expect(view(2)?.id).toBe('spark')
  expect(game.sparks).toBe(1)
  expect(game.stats.lights).toBe(0)
})

test('换台、主动跳过、出售、暂停时不误指一个已不存在的操作', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', kind: 'pod', site: 1 }, { op: 'upgrade', site: 1 })
  expect(nextLesson(game, target(1), 'begin', false)?.id).toBe('start')
  expect(nextLesson(game, target(1), 'off', false)).toBeUndefined()
  expect(nextLesson(game, target(1), 'begin', true)).toBeUndefined()
  send(game, { op: 'sell', site: 1 }, { op: 'build', kind: 'nut', site: 3 })
  expect(nextLesson(game, target(), 'begin', false)?.anchor).toBe('#targets [data-site="9"]')
  send(game, { op: 'pause' })
  expect(nextLesson(game, target(), 'lamp', false)).toBeUndefined()
})

test('萤火提示适配补塔与不同射程，金线预览不消耗资源', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', kind: 'pod', site: 1 })
  expect(nextLesson(game, target(), 'lamp', false)?.anchor).toBe('#targets [data-site="2"]')
  send(
    game,
    { op: 'build', kind: 'pod', site: 2 },
    { op: 'focus', target: { type: 'crystal', site: 8 } },
    { op: 'launch' },
  )
  for (let i = 0; i < 98; i++) game.step()
  expect(game.sparks).toBe(1)
  for (const site of [1, 2]) expect(nextLesson(game, target(site), 'lamp', false)?.tower).toBe(site)
  expect(game.links(1)).toEqual([1, 2])
  expect(game.sparks).toBe(1)
})

test('2 号台升级后仍够不到蜜晶，新手有钱补塔时不会建议先升级', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', kind: 'pod', site: 1 })
  expect(firstUpgrade(game, false)).toBeUndefined()
  expect(nextLesson(game, target(), 'begin', false)?.anchor).toBe('#targets [data-site="2"]')
  expect(nextLesson(game, target(2), 'begin', false)?.id).toBe('seed')
  send(game, { op: 'upgrade', site: 1 }, { op: 'launch' })
  expect(lampAdvice(game)).toContain('先攒到 90 金')
  expect(hint(game, target(), false, false)).not.toContain('点蜜晶')
})

test('草甸进入第八波就分清下波混编总数与龟群只数，选中防御塔仍优先展示该塔信息', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', site: 2, kind: 'pod' }, { op: 'launch' })
  game.wave = 8
  expect(hint(game, target(), true, false, 'one-variety')).toBe('波间打碎蜜晶，攒萤火拦龟群')
  expect(hint(game, target(2), true, false)).toContain('射程')
  game.phase = 'break'
  expect(hint(game, target(), true, false, 'one-variety')).toContain('攒萤火拦龟群')
  game.wave = 9
  expect(hint(game, target(), true, false)).not.toContain('岩甲龟')
})

test('三哨守双桥只数实际射程内尚在场的蜜晶，长按可分辨升级后才覆盖的木台', () => {
  const game = new Battle(LEVELS[2])
  const preview = (site: number, hover: 'nut' | 'quill' | 'pod') =>
    hint(game, { ...target(site), hover }, true, false, 'bridge-watch')
  expect(preview(2, 'nut')).toContain('能打 2 颗蜜晶')
  expect(preview(3, 'nut')).toContain('能打 1 颗蜜晶')
  expect(preview(5, 'quill')).toContain('能打 0 颗蜜晶，满级 1 颗')
  expect(preview(2, 'pod')).toContain('能打 1 颗蜜晶，满级 2 颗')
  game.crystals = game.crystals.filter((crystal) => crystal.site !== 9)
  expect(preview(2, 'nut')).toContain('能打 1 颗蜜晶')
})

test('追踪禁点灯的挑战不再推荐使用萤火', () => {
  const game = new Battle(LEVELS[2])
  send(game, { op: 'build', kind: 'pod', site: 2 }, { op: 'launch' })
  game.sparks = 1
  expect(hint(game, target(), false, false, 'bridge-watch')).not.toContain('点灯')
  expect(hint(game, target(2), false, false, 'bridge-watch')).toContain('不点灯')
})

test('手动重看可以在点名小兽期间指路，不改变集火对象', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', kind: 'pod', site: 2 }, { op: 'launch' })
  while (!game.enemies.length && game.tick < 100) game.step()
  game.sparks = 1
  game.focus = { type: 'enemy', id: game.enemies[0].id }
  expect(nextLesson(game, target(), 'lamp', false)?.id).toBe('spark')
  expect(game.focus?.type).toBe('enemy')
})

test('单座霜铃先守路，不鼓励替怪物让路去抢清障', () => {
  const game = new Battle(meadow)
  send(game, { op: 'build', site: 2, kind: 'bell' })
  expect(nextLesson(game, target(), 'begin', false)?.id).toBe('start')
  send(game, { op: 'launch' })
  expect(nextLesson(game, target(), 'begin', false)).toBeUndefined()
})
