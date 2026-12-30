import { expect, test, vi } from 'vitest'
import { Battle } from '../src/core/battle'
import { chapterIndex, CLASSIC_LEVELS, LEVELS } from '../src/core/content'
import { beforeWave, openingOf } from '../src/core/opening'
import type { Command } from '../src/core/types'
import { Checkpoints } from '../src/storage/checkpoint'
import { campaign } from '../tools/campaign-plans'
import { simulate } from '../tools/strategies'
import { classicFinale, classicPrisms } from './classic-records'

const key = 'project10086.run'
const profile = 'project10086.profile'

function storage(raw?: string) {
  const data = new Map([[profile, '星级和设置']])
  if (raw !== undefined) data.set(key, raw)
  return {
    data,
    getItem: vi.fn((name: string) => data.get(name) ?? null),
    setItem: vi.fn((name: string, value: string) => {
      data.set(name, value)
    }),
    removeItem: vi.fn((name: string) => {
      data.delete(name)
    }),
  }
}

function issue(game: Battle, ...commands: Command[]) {
  for (const command of commands) expect(game.command(command)).toEqual({ ok: true })
}

const launch = { op: 'launch' } as const
const pause = { op: 'pause' } as const
const resume = { op: 'resume' } as const

function opened() {
  const game = new Battle(LEVELS[0])
  issue(game, launch)
  return game
}

test('营地连续重绘只复演一次，续玩后只读存档不能跟着战场变化', () => {
  const store = storage()
  const game = opened()
  for (let i = 0; i < 160; i++) game.step()
  const other = new Checkpoints(store)
  other.save(game, 2, 'one-variety')
  const slot = new Checkpoints(store)
  const shown = slot.preview()
  expect(shown?.game.wave).toBe(1)
  expect(slot.preview()?.game).toBe(shown?.game)
  // 另一页只更改了奖章，战斗原文没有变化。
  other.save(game, 2, 'prism-meadow')
  const resumed = slot.load()
  if (!resumed) throw new Error('无法继续营地展示的战斗')
  expect(resumed.game).toBe(shown?.game)
  expect(resumed.tracking).toBe('prism-meadow')
  resumed.game.step()
  const fresh = slot.load()
  expect(fresh?.game).not.toBe(resumed.game)
  expect(fresh?.game.tick).toBe(160)
  expect(fresh?.speed).toBe(2)
})

test('营地预览不能跳过关卡解锁、他页改动和存储异常复核', () => {
  const store = storage()
  const other = new Checkpoints(store)
  const game = opened()
  other.save(game, 1)
  const slot = new Checkpoints(store)
  slot.preview()
  expect(slot.load(() => false)).toBeUndefined()
  expect(slot.warning).toContain('尚未解锁')
  const shown = slot.preview()
  game.step()
  other.save(game, 2)
  expect(slot.changedSinceLoad()).toBe(true)
  const next = slot.preview()
  expect(next?.game).not.toBe(shown?.game)
  expect(slot.changedSinceLoad()).toBe(false)
  store.getItem.mockImplementationOnce(() => {
    throw new Error('断点暂时不可读')
  })
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('无法读取')
  expect(slot.load()?.game).not.toBe(next?.game)
  slot.preview()
  other.clear(game)
  expect(slot.load()).toBeUndefined()
})

function recover(checkpoints: Checkpoints, expected: Battle, speed: 1 | 2) {
  const run = checkpoints.load()
  if (!run) throw new Error(checkpoints.warning || '找不到战斗进度')
  expect(run.speed).toBe(speed)
  expect(run.game.drain()).toEqual([])
  expected.drain()
  expect(run.game).toEqual(expected)
  return run.game
}

test('只存开波后的成功指令，零步内重复建卖、清障和暂停恢复保持原顺序', () => {
  const store = storage()
  const checkpoints = new Checkpoints(store)
  expect(checkpoints.load()).toBeUndefined()
  expect(checkpoints.warning).toBe('')
  const game = new Battle(LEVELS[0], 0)
  const build = { op: 'build', site: 2, kind: 'pod' } as const
  issue(game, build, { op: 'upgrade', site: 2 }, { op: 'sell', site: 2 }, build)
  expect(game.command(build).ok).toBe(false)
  issue(game, { op: 'focus', target: { type: 'crystal', site: 8 } }, pause)
  checkpoints.save(game, 1)
  expect(store.setItem).not.toHaveBeenCalled()
  issue(game, resume, launch, pause)
  checkpoints.save(game, 2)
  checkpoints.save(game, 2)
  expect(store.setItem).toHaveBeenCalledTimes(1)
  expect(JSON.parse(store.data.get(key) ?? '')).toEqual({
    version: 5,
    guardian: null,
    levelId: 'meadow',
    seed: 0,
    tick: 0,
    speed: 2,
    record: game.record,
  })
  expect(game.paused).toBe(true)
  expect(game.drain().some((event) => event.type === 'wave')).toBe(true)
  issue(game, resume)
  const other = new Checkpoints(store)
  const recovered = recover(other, game, 2)
  expect(store.setItem).toHaveBeenCalledTimes(1)
  recovered.step()
  expect(recovered.tick).toBe(1)
  expect(recovered.shots).toHaveLength(1)
  expect(recovered.drain().map((event) => event.type)).toEqual(['fire'])
  other.save(recovered, 1)
  recover(new Checkpoints(store), recovered, 1)
  other.clear(recovered)
  expect(store.data).toEqual(new Map([[profile, '星级和设置']]))
})

test('追踪与断点分开保存，布阵与写入失败保留原目标，正在续玩的本局才能取消', () => {
  const store = storage()
  const watch = 'project10086.watch'
  const slot = new Checkpoints(store)
  const start = opened()
  slot.save(start, 2, 'one-variety')
  const original = store.data.get(key)
  expect(store.data.get(watch)).toMatch(/^meadow:one-variety:10086:0:1:\d+$/)
  expect(Object.keys(JSON.parse(original ?? '{}'))).toHaveLength(7)
  expect(slot.load()?.tracking).toBe('one-variety')
  const other = new Battle(LEVELS[1])
  slot.save(other, 1, 'quill-row')
  expect(store.data.get(watch)).toMatch(/^meadow:one-variety:10086:0:1:\d+$/)
  issue(other, launch)
  store.setItem.mockImplementationOnce(() => {
    throw new Error('设备已满')
  })
  slot.save(other, 1, 'quill-row')
  expect(store.data.get(key)).toBe(original)
  expect(store.data.get(watch)).toMatch(/^meadow:one-variety:10086:0:1:\d+$/)
  const later = new Checkpoints(store)
  const run = later.load()
  if (!run) throw new Error('缺少进度')
  run.game.step()
  later.save(run.game, 2, 'prism-meadow')
  slot.save(other, 1)
  expect(slot.warning).toContain('其他页面')
  expect(store.data.get(watch)).toMatch(/^meadow:prism-meadow:10086:1:1:\d+$/)
  later.save(run.game, 2)
  expect(store.data.has(watch)).toBe(false)
  later.save(run.game, 2, 'one-variety')
  later.clear(run.game)
  expect(store.data.has(watch)).toBe(false)
  expect(store.data.has(key)).toBe(false)
})

test('回退旧版重开同关时，上一局的追踪不会附到新的操作上', () => {
  const store = storage()
  const current = new Checkpoints(store)
  const game = new Battle(CLASSIC_LEVELS[0], 10086, 'classic')
  issue(game, { op: 'build', site: 2, kind: 'pod' }, launch)
  current.save(game, 1, 'one-variety')
  for (let i = 0; i < 50; i++) game.step()
  issue(game, pause)
  current.save(game, 2, 'one-variety')
  const oldMark = store.data.get('project10086.watch')
  expect(oldMark).toBeTruthy()
  // 0.5.2 清除或重写的只有 run。正常续玩可增加指令和步号。
  issue(game, resume)
  game.step()
  const replaceRun = (run: Battle) => {
    const legacy = storage()
    new Checkpoints(legacy).save(run, 1)
    const raw = legacy.data.get(key)
    if (!raw) throw new Error('旧版没有生成断点')
    store.data.set(key, raw)
    return new Checkpoints(store).load()
  }
  expect(replaceRun(game)?.tracking).toBe('one-variety')
  const other = new Battle(CLASSIC_LEVELS[0], 10086, 'classic')
  issue(other, { op: 'build', site: 2, kind: 'pod' }, launch)
  expect(replaceRun(other)?.tracking).toBeUndefined()
  for (let i = 0; i < 60; i++) other.step()
  issue(other, { op: 'sell', site: 2 }, pause)
  const fresh = replaceRun(other)
  expect(fresh?.tracking).toBeUndefined()
  expect(fresh?.game.towers).toHaveLength(0)
  expect(fresh?.game.tick).toBe(60)
  expect(store.data.get('project10086.watch')).toBe(oldMark)
})

test('相同战斗记录下，自动保存不改写另一页面刚选的奖章', () => {
  const device = storage()
  const first = new Checkpoints(device)
  const game = opened()
  first.save(game, 1, 'one-variety')
  const stale = new Checkpoints(device)
  const preview = stale.load()
  if (!preview) throw new Error('缺少进度')
  first.save(game, 1, 'honey-harvest')
  expect(preview.tracking).toBe('one-variety')
  stale.save(preview.game, 1, preview.tracking)
  expect(new Checkpoints(device).load()?.tracking).toBe('honey-harvest')
  first.save(game, 1)
  stale.save(preview.game, 1, preview.tracking)
  expect(new Checkpoints(device).load()?.tracking).toBeUndefined()
})

test('损坏或不可写的追踪不妨碍断点恢复，旧版声音写入不会带走目标', () => {
  const store = storage()
  const watch = 'project10086.watch'
  const slot = new Checkpoints(store)
  const game = opened()
  slot.save(game, 1, 'one-variety')
  store.data.set(profile, '旧版仍只改主档')
  expect(new Checkpoints(store).load()?.tracking).toBe('one-variety')
  store.data.set(watch, 'mill:quill-row')
  expect(new Checkpoints(store).load()?.tracking).toBeUndefined()
  store.data.set(watch, 'meadow:<x>')
  expect(new Checkpoints(store).load()?.tracking).toBeUndefined()
  store.setItem.mockImplementationOnce(() => {
    throw new Error('无剩余配额')
  })
  slot.save(game, 1, 'pod-pair')
  expect(slot.warning).toBe('')
  expect(slot.watchWarning).toContain('无法保存奖章追踪')
  expect(new Checkpoints(store).load()?.speed).toBe(1)
  slot.save(game, 1, 'pod-pair')
  expect(slot.watchWarning).toBe('')
  expect(new Checkpoints(store).load()?.tracking).toBe('pod-pair')
})

test('当前步刚发出的点名、在途弹道和随机出场时间可复原，波间暂停后可提前开波', () => {
  const slot = new Checkpoints(storage())
  const game = new Battle(LEVELS[0], 0xffffffff)
  issue(game, { op: 'build', kind: 'pod', site: 0 }, launch)
  for (let i = 0; i < 8; i++) game.step()
  expect(game.shots).toHaveLength(1)
  const focus = { op: 'focus', target: { type: 'enemy', id: game.enemies[0].id } } as const
  issue(game, focus, { op: 'focus', target: null }, focus)
  slot.save(game, 1)
  const recovered = recover(slot, game, 1)
  for (let i = 0; i < 1000 && game.phase !== 'break'; i++) {
    game.step()
    recovered.step()
  }
  expect(game.phase).toBe('break')
  expect(recovered).toEqual(game)
  issue(game, pause)
  slot.save(game, 2)
  issue(game, resume)
  const rest = recover(slot, game, 2)
  issue(rest, launch)
  slot.save(rest, 2)
  expect(recover(slot, rest, 2).wave).toBe(2)
})

test('终章点灯后续玩，完成余下指令仍与原三星战斗同一步结算，结算不能覆盖在途栏', () => {
  const level = LEVELS[LEVELS.length - 1]
  const plan = simulate(level, campaign[level.id][0])
  const store = storage()
  const slot = new Checkpoints(store)
  let game = new Battle(level, plan.seed)
  let cursor = 0
  const checkpoint = plan.lights[0].tick
  for (let i = 0; i < plan.ticks; i++) {
    while (plan.record[cursor]?.tick === i) issue(game, plan.record[cursor++].command)
    if (i === checkpoint) {
      slot.save(game, 2)
      game = recover(new Checkpoints(store), game, 2)
    }
    game.step()
    game.drain()
  }
  expect(game.phase).toBe('won')
  expect(game.tick).toBe(plan.ticks)
  expect(game.stars).toBe(3)
  expect(game.stats).toEqual(plan.stats)
  expect(game.gold).toBe(plan.gold)
  expect(game.record).toEqual(plan.record)
  slot.save(game, 1)
  const lost = opened()
  for (let i = 0; i < 2000 && lost.phase !== 'lost'; i++) lost.step()
  expect(lost.phase).toBe('lost')
  slot.save(lost, 2)
  expect(store.setItem).toHaveBeenCalledTimes(1)
  expect(slot.load()?.game.tick).toBe(checkpoint)
})

const start = { tick: 0, command: launch }
const valid = { version: 1, levelId: 'meadow', seed: 10086, tick: 1, speed: 1, record: [start] }

test('原版 M14 在第 22 步出手，v1 续写 v2 后提前点名仍无普攻，保持原版 v4', () => {
  const store = storage(JSON.stringify({ ...valid, tick: 20, speed: 2 }))
  const slot = new Checkpoints(store)
  const preview = slot.preview((level) => chapterIndex(level) === 0)
  expect(preview?.game.level).toBe(CLASSIC_LEVELS[0])
  const first = slot.load()
  if (!first) throw new Error(slot.warning)
  expect(first.game.rules).toBe('classic')
  first.game.step()
  first.game.step()
  slot.save(first.game, 2)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toEqual({ ...valid, tick: 22, speed: 2 })
  issue(first.game, { op: 'hero', hero: 'king' })
  first.game.step()
  first.game.step()
  slot.save(first.game, 2)
  expect(JSON.parse(store.data.get(key) ?? '{}').version).toBe(2)
  const second = slot.load()
  if (!second) throw new Error(slot.warning)
  expect(second.game.enemies[0]).toMatchObject({ id: 1, hp: 37 })
  issue(second.game, { op: 'focus', target: { type: 'enemy', id: 1 } })
  slot.save(second.game, 2)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toMatchObject({ version: 4, guardian: null })
  const fourth = slot.load()
  if (!fourth) throw new Error(slot.warning)
  expect(fourth.game.hero.guard).toBeUndefined()
  for (let i = 24; i < 402; i++) fourth.game.step()
  expect(fourth.game.enemies[0]).toMatchObject({ id: 1, hp: 37 })
  slot.save(fourth.game, 2)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toMatchObject({ version: 4, guardian: null })
})

test('守灯 v4 保留出枪步号、当步释放的狙击和续玩后的普攻节奏', () => {
  const focus = (id: number) => ({ op: 'focus', target: { type: 'enemy', id } })
  const raw = JSON.stringify({
    ...valid,
    version: 4,
    guardian: 'king',
    tick: 402,
    speed: 2,
    record: [start, { tick: 20, command: focus(1) }, { tick: 402, command: pause }],
  })
  const store = storage(raw)
  const slot = new Checkpoints(store)
  const run = slot.load()
  if (!run) throw new Error(slot.warning)
  expect(store.data.get(key)).toBe(raw)
  expect(run.game.enemies[0].hp).toBe(57)
  issue(run.game, { op: 'focus', target: { type: 'enemy', id: 2 } }, { op: 'hero', hero: 'king' })
  slot.save(run.game, 2)
  const armed = slot.load()
  if (!armed) throw new Error(slot.warning)
  armed.game.step()
  armed.game.step()
  expect(armed.game.gold).toBe(187)
  for (let i = 404; i < 418; i++) armed.game.step()
  expect(armed.game.enemies[0]).toMatchObject({ id: 1, hp: 49 })
  slot.save(armed.game, 2)
  const again = slot.load()
  if (!again) throw new Error(slot.warning)
  for (let i = 418; i < 432; i++) again.game.step()
  expect(again.game.enemies[0]).toMatchObject({ id: 1, hp: 41 })
  expect(again.game.hero.casts).toBe(1)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toMatchObject({ version: 4, guardian: 'king' })
})

test('旧局重打末两波沿用原规则，沿用开局按新版塔池重新购买，不能只买半套', () => {
  const meadow = classicPrisms[0]
  const raw = JSON.stringify({
    ...valid,
    version: 4,
    guardian: 'king',
    tick: meadow.tick - 1,
    record: [{ tick: 0, command: { op: 'guard', resting: true } }, ...meadow.record],
  })
  const store = storage(raw)
  const slot = new Checkpoints(store)
  const run = slot.load()
  if (!run) throw new Error(slot.warning)
  expect(run.tracking).toBe('prism-meadow')
  const prefix = beforeWave(run.game, 9)
  if (!prefix) throw new Error('未能恢复旧局末两波')
  expect(prefix.rules).toBe('classic')
  expect(prefix.level).toBe(CLASSIC_LEVELS[0])
  expect(prefix.hero.guard).toMatchObject({ leader: 'king', resting: true, shots: 0 })
  slot.save(prefix, 1, run.tracking)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toMatchObject({ version: 4, guardian: 'king' })
  const restart = openingOf(run.game, 'xu')
  if (!restart) throw new Error('草甸开局应能沿用')
  expect(restart.level).toBe(LEVELS[0])
  expect(restart.rules).toBe('current')
  issue(restart, launch)
  slot.save(restart, 1)
  expect(JSON.parse(store.data.get(key) ?? '{}')).toMatchObject({ version: 5, guardian: 'xu' })

  const previous = new Battle(CLASSIC_LEVELS[9], 10086, 'classic')
  issue(previous, { op: 'build', kind: 'nut', site: 2 }, { op: 'build', kind: 'wax', site: 0 }, launch)
  expect(openingOf(previous)).toBeUndefined()
  expect(previous.towers.map((tower) => tower.kind)).toEqual(['nut', 'wax'])
})

test('换版时相同的开波指令不能接走另一代的追踪，旧页也不能清理新局', () => {
  const store = storage(JSON.stringify({ ...valid, tick: 0 }))
  const old = new Checkpoints(store)
  const first = old.load()
  if (!first) throw new Error(old.warning)
  old.save(first.game, 1, 'one-variety')
  const watch = 'project10086.watch'
  const original = store.data.get(watch)
  if (!original) throw new Error('缺少旧版追踪')
  const current = new Checkpoints(store)
  current.load()
  const game = opened()
  current.save(game, 1, 'one-variety')
  expect(store.data.get(watch)).not.toBe(original)
  store.data.set(watch, original)
  old.clear(first.game)
  old.save(first.game, 2)
  const run = new Checkpoints(store).load()
  expect(run?.game.level).toBe(LEVELS[0])
  expect(run?.tracking).toBeUndefined()
  expect(run?.speed).toBe(1)
})

test.each([
  ['非法 JSON', '{'],
  ['旧版技能局缺少出招', JSON.stringify({ ...valid, version: 2 })],
  ['旧版无守灯也未预选', JSON.stringify({ ...valid, version: 4, guardian: null })],
  ['新版缺少出战字段', JSON.stringify({ ...valid, version: 5 })],
  ['新版不识别的英雄', JSON.stringify({ ...valid, version: 5, guardian: 'missing' })],
  ['未来版本', JSON.stringify({ ...valid, version: 6, guardian: null })],
  ['未登记的关卡', JSON.stringify({ ...valid, levelId: 'missing' })],
  ['种子溢出', JSON.stringify({ ...valid, seed: 2 ** 32 })],
  ['小数步号', JSON.stringify({ ...valid, tick: 1.5 })],
  ['错误倍速', JSON.stringify({ ...valid, speed: '1' })],
  ['超长文本', ' '.repeat(262144) + JSON.stringify(valid)],
  ['步数过大', JSON.stringify({ ...valid, tick: 1e12 })],
  ['多余状态', JSON.stringify({ ...valid, gold: 999 })],
])('%s 留在原处，不能被自动保存和清理覆盖', (_, raw) => {
  const store = storage(raw)
  const slot = new Checkpoints(store)
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('已保留原档')
  const fresh = opened()
  slot.save(fresh, 1)
  slot.clear(fresh)
  expect(store.setItem).not.toHaveBeenCalled()
  expect(store.removeItem).not.toHaveBeenCalled()
  expect(store.data.get(key)).toBe(raw)
})

test('拒绝步号错乱、无法执行的指令和无法抵达的局面，暂停或提前终局不会卡住恢复', () => {
  const at = (tick: number, command: unknown) => ({ tick, command })
  const cancel = { op: 'focus', target: null }
  for (const record of [
    [],
    [null],
    [at(0, { op: 'unknown' }), start],
    [at(0, { op: 'build', site: '0', kind: 'pod' }), start],
    [at(0, { op: 'build', site: 2, kind: 'wax' }), start],
    [at(0, { op: 'focus' }), start],
    [at(0, { op: 'focus', target: { type: 'rock', site: 8 } }), start],
    [at(0, { op: 'sell', site: 0 }), start],
    [start, at(1, cancel), at(0, cancel)],
    [start, at(2, cancel)],
    [start, at(0, pause), at(1, resume)],
    [at(1, launch)],
    [start, start],
    [start, ...Array(4096).fill(at(0, cancel))],
  ]) {
    const slot = new Checkpoints(storage(JSON.stringify({ ...valid, record })))
    expect(slot.load()).toBeUndefined()
    expect(slot.warning).toContain('已保留原档')
  }
  const ended = new Checkpoints(storage(JSON.stringify({ ...valid, tick: 5000 })))
  expect(ended.load()).toBeUndefined()
  expect(ended.warning).toContain('已保留原档')
})

test('另一页刚保存或清理的进度不会被旧页面删除、倒退或重新写回', () => {
  const store = storage()
  const first = new Checkpoints(store)
  const second = new Checkpoints(store)
  const game = opened()
  first.save(game, 1)
  const other = recover(second, game, 1)
  other.step()
  second.save(other, 2)
  const newest = store.data.get(key)
  first.clear(game)
  expect(first.warning).toContain('其他页面')
  first.save(game, 1)
  expect(store.data.get(key)).toBe(newest)
  recover(first, other, 2)
  expect(first.warning).toBe('')
  second.clear(other)
  first.save(other, 2)
  expect(first.warning).toContain('其他页面')
  expect(store.data.has(key)).toBe(false)
})

test('打开后才出现的新版记录不会被新一局覆盖，重新读到空栏后可再保存', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const game = opened()
  expect(slot.load()).toBeUndefined()
  const future = JSON.stringify({ ...valid, version: 99 })
  store.data.set(key, future)
  slot.save(game, 1)
  slot.clear(game)
  expect(slot.warning).toContain('其他页面')
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('已保留原档')
  expect(store.data.get(key)).toBe(future)
  store.data.delete(key)
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toBe('')
  slot.save(game, 1)
  recover(slot, game, 1)
})

test('尚未解锁的关卡保留原档，首关开波和结算不能覆盖，恢复解锁后可续玩', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const game = new Battle(LEVELS[1])
  issue(game, launch)
  slot.save(game, 2)
  const raw = store.data.get(key)
  expect(slot.load((level) => level === LEVELS[0])).toBeUndefined()
  expect(slot.warning).toContain('尚未解锁')
  const fresh = opened()
  slot.save(fresh, 1)
  slot.clear(fresh)
  expect(store.data.get(key)).toBe(raw)
  expect(store.setItem).toHaveBeenCalledTimes(1)
  expect(store.removeItem).not.toHaveBeenCalled()
  const run = slot.load((level) => level === LEVELS[1])
  if (!run) throw new Error('应恢复已解锁的关卡')
  expect(run.game.level).toBe(LEVELS[1])
  expect(slot.warning).toBe('')
  slot.clear(run.game)
  expect(store.data.has(key)).toBe(false)
})

test.each([0, 1])('新局无法写入时不能清理上一局，关卡下标 %i', (index) => {
  const store = storage()
  const slot = new Checkpoints(store)
  const previous = opened()
  previous.step()
  slot.save(previous, 2)
  const raw = store.data.get(key)
  const restored = recover(slot, previous, 2)
  const fresh = new Battle(LEVELS[index], previous.seed)
  issue(fresh, launch)
  store.setItem.mockImplementationOnce(() => {
    throw new Error('容量不足')
  })
  slot.save(fresh, 1)
  expect(slot.warning).toContain('无法保存')
  slot.clear(fresh)
  expect(store.removeItem).not.toHaveBeenCalled()
  expect(store.data.get(key)).toBe(raw)
  expect(slot.warning).toContain('无法保存')

  // 空间恢复并成功落盘后，只有这次保存的新局有权清除。
  slot.save(fresh, 1)
  expect(slot.warning).toBe('')
  slot.clear(restored)
  expect(store.removeItem).not.toHaveBeenCalled()
  recover(new Checkpoints(store), fresh, 1)
  slot.clear(fresh)
  expect(store.data.has(key)).toBe(false)
})

test.each(['原页结算', '原页续打', '第三页接替', '已经发现冲突'] as const)(
  '换关首次写入失败，%s 后只在原断点已清空时补存同一新局',
  (action) => {
    const store = storage()
    const previous = new Checkpoints(store)
    const other = new Checkpoints(store)
    const first = opened()
    previous.save(first, 1, 'one-variety')
    expect(other.preview()?.game.level.id).toBe('meadow')
    const next = new Battle(LEVELS[1])
    issue(next, launch)
    store.setItem.mockImplementationOnce(() => {
      throw new Error('暂时无法写入')
    })
    other.save(next, 2)
    expect(other.warning).toContain('无法保存新战斗')
    next.step()
    if (action === '原页续打' || action === '已经发现冲突') {
      first.step()
      previous.save(first, 1)
      if (action === '已经发现冲突') {
        other.save(next, 2)
        expect(other.warning).toContain('其他页面')
        previous.clear(first)
      }
    } else {
      previous.clear(first)
      if (action === '第三页接替') new Checkpoints(store).save(opened(), 2, 'one-variety')
    }
    const before = [...store.data]
    other.save(next, 2, 'quill-row')
    if (action === '原页结算') {
      expect(other.warning).toBe('')
      const run = new Checkpoints(store).load()
      expect(run?.game.level.id).toBe('mill')
      expect(run?.game.tick).toBe(next.tick)
      expect(run?.speed).toBe(2)
      expect(run?.tracking).toBe('quill-row')
    } else {
      expect(other.warning).toContain('其他页面')
      expect([...store.data]).toEqual(before)
    }
  },
)

test('续玩原局或另一场新局不得利用首次拒写复活已经被别页清理的断点', () => {
  for (const resume of [true, false]) {
    const store = storage()
    const original = new Checkpoints(store)
    const other = new Checkpoints(store)
    const game = opened()
    original.save(game, 1)
    const run = other.load()
    if (!run) throw new Error('缺少首关断点')
    const fresh = resume ? run.game : opened()
    fresh.step()
    store.setItem.mockImplementationOnce(() => {
      throw new Error('暂时无法保存')
    })
    other.save(fresh, 2)
    expect(other.warning).toContain('无法保存')
    original.clear(game)
    other.save(resume ? fresh : opened(), 2)
    expect(other.warning).toContain('其他页面')
    expect(store.data.has(key)).toBe(false)
  }
})

test('回到营地时读取失败，新开的战斗不能顶掉没有展示给玩家的旧局', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const previous = opened()
  slot.save(previous, 2)
  const raw = store.data.get(key)
  store.getItem.mockImplementationOnce(() => {
    throw new Error('读取失败')
  })
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('无法读取')
  const fresh = opened()
  slot.save(fresh, 1)
  slot.clear(fresh)
  expect(store.data.get(key)).toBe(raw)
  expect(store.removeItem).not.toHaveBeenCalled()
  recover(slot, previous, 2)
})

test('同一局暂时写入失败，已恢复的断点仍可由本局在结束时清除', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const previous = opened()
  slot.save(previous, 2)
  const current = recover(slot, previous, 2)
  current.step()
  store.setItem.mockImplementationOnce(() => {
    throw new Error('容量不足')
  })
  slot.save(current, 2)
  slot.clear(current)
  expect(store.data.has(key)).toBe(false)
  expect(slot.warning).toBe('')
})

test('大量点名超过记录体积或指令数上限，仍可读取上一次有效进度', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const game = opened()
  issue(game, { op: 'build', site: 2, kind: 'pod' })
  slot.save(game, 1)
  const focus = { op: 'focus', target: { type: 'crystal', site: 8 } } as const
  for (let i = 0; i < 3800; i++) game.command(focus)
  expect(game.record.length).toBeLessThan(4096)
  expect(JSON.stringify(game.record).length).toBeGreaterThan(262144)
  slot.save(game, 1)
  expect(slot.warning).toContain('过长')
  const other = opened()
  for (let i = 0; i < 4096; i++) other.command({ op: 'focus', target: null })
  expect(JSON.stringify(other.record).length).toBeLessThan(262144)
  slot.save(other, 1)
  expect(slot.warning).toContain('过长')
  expect(store.setItem).toHaveBeenCalledTimes(1)
  expect(slot.load()?.game.record).toHaveLength(2)
})

test('读取、写入和清理失败均有提示，重试保留最近一次成功写入的进度', () => {
  const store = storage()
  const slot = new Checkpoints(store)
  const game = opened()
  const fail = () => {
    throw new Error('本机存储暂不可用')
  }
  store.getItem.mockImplementationOnce(fail)
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('无法读取')
  slot.save(game, 1)
  expect(slot.warning).toBe('')
  const original = store.data.get(key)
  game.step()
  store.getItem.mockImplementationOnce(fail)
  slot.save(game, 2)
  expect(slot.warning).toContain('无法读取')
  expect(store.data.get(key)).toBe(original)
  store.setItem.mockImplementationOnce(fail)
  slot.save(game, 2)
  expect(slot.warning).toContain('无法保存')
  expect(store.data.get(key)).toBe(original)
  slot.save(game, 2)
  expect(slot.warning).toBe('')
  store.removeItem.mockImplementationOnce(fail)
  slot.clear(game)
  expect(slot.warning).toContain('无法清除')
  recover(new Checkpoints(store), game, 2)
  slot.clear(game)
  expect(slot.warning).toBe('')
  expect(store.data.has(key)).toBe(false)
})

test('0.4 漏王后仍在进行的有效断点只重打末波，原档等下一次保存才替换', () => {
  const old = new Battle(CLASSIC_LEVELS[9], 10086, '0.4.0')
  const record = classicFinale
  let pos = 0
  const sales = new Map([
    [5750, 2],
    [5815, 0],
    [5880, 3],
  ])
  for (let tick = 0; tick < 6560; tick++) {
    while (record[pos]?.tick === tick) issue(old, record[pos++].command)
    const site = sales.get(tick)
    if (site !== undefined) issue(old, { op: 'sell', site })
    old.step()
  }
  expect(old.phase).toBe('active')
  expect(old.stats.lastLeak).toBe('moth')
  expect(old.hearts).toBe(4)
  issue(old, pause)
  const device = storage()
  new Checkpoints(device).save(old, 2)
  const raw = device.data.get(key)
  const checkpoints = new Checkpoints(device)
  const run = checkpoints.load()
  expect(run?.restartedFinale).toBe(true)
  expect(run?.game.rules).toBe('classic')
  expect(run?.game.level).toBe(CLASSIC_LEVELS[9])
  expect(run?.game.wave).toBe(10)
  expect(run?.game.tick).toBe(old.launchedAt)
  expect(run?.game.hearts).toBe(10)
  expect(run?.game.towers.map((tower) => tower.site)).toEqual(old.towers.map((tower) => tower.site))
  expect(run?.speed).toBe(2)
  expect(checkpoints.warning).toBe('')
  expect(device.data.get(key)).toBe(raw)
  expect(device.data.get(profile)).toBe('星级和设置')
  if (!run) throw new Error('应恢复旧局')
  run.game.step()
  checkpoints.save(run.game, 2)
  expect(device.data.get(key)).not.toBe(raw)
  expect(JSON.parse(device.data.get(key) ?? '{}').version).toBe(1)
  const same = checkpoints.load()
  expect(same?.restartedFinale).toBeUndefined()
  expect(same?.game.tick).toBe(old.launchedAt + 1)
  const current = run.game
  for (let i = 0; i < 1200 && current.phase === 'active'; i++) current.step()
  expect(current.phase).toBe('lost')
  expect(current.hearts).toBe(0)

  // 原版不支持提前点名。漏王之前或之后混入新规则都不能借末波回退跳过验证。
  for (const [tick, id] of [
    [1, 1],
    [6540, 253],
  ]) {
    const modified = JSON.parse(raw ?? '')
    modified.record.push(
      { tick, command: { op: 'focus', target: { type: 'enemy', id } } },
      { tick, command: { op: 'focus', target: null } },
    )
    modified.record.sort((a: { tick: number }, b: { tick: number }) => a.tick - b.tick)
    const unsupported = storage(JSON.stringify(modified))
    const reader = new Checkpoints(unsupported)
    expect(reader.load()).toBeUndefined()
    expect(reader.warning).toContain('已保留原档')
    expect(unsupported.setItem).not.toHaveBeenCalled()
  }

  // 最后一条指令损坏时，不得只取合法的前九波而忽略损坏。
  const broken = JSON.parse(raw ?? '')
  broken.record.push({ tick: 6560, command: { op: 'launch' } })
  const bad = storage(JSON.stringify(broken))
  const slot = new Checkpoints(bad)
  expect(slot.load()).toBeUndefined()
  expect(slot.warning).toContain('已保留原档')
  slot.save(opened(), 1)
  expect(bad.setItem).not.toHaveBeenCalled()
})
