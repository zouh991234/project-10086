import { afterEach, expect, test, vi } from 'vitest'
import { Sound } from '../src/audio/sound'
import * as synth from '../src/audio/synth'
import { Battle } from '../src/core/battle'
import { LEVELS } from '../src/core/content'
import { enemyProfile } from '../src/core/matchups'
import { type EnemyKind, HZ, type TowerKind } from '../src/core/types'
import { createProfile } from '../src/storage/profile'

function probe() {
  const tone = vi.spyOn(synth, 'tone').mockImplementation(() => {})
  const clock = { now: 0 }
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running'
      get currentTime() {
        return clock.now
      }
      createGain() {
        return { gain: { setTargetAtTime() {} }, connect() {}, disconnect() {} }
      }
      async suspend() {}
      async resume() {}
    },
  )
  const sound = new Sound()
  const settings = { ...createProfile().settings, music: false }
  sound.configure(settings)
  sound.music('battle')
  sound.unlock()
  return { tone, clock, sound, settings }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function wave(level: number, index: number) {
  const source = LEVELS[level - 1]
  const game = new Battle({ ...source, waves: [source.waves[index - 1]] })
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  return game
}

function advance(game: Battle, steps: number) {
  const before = game.tick
  for (let i = 0; i < steps; i++) game.step()
  return before
}

test.each([1, 2])('第一章 %i 倍速跨步推进，每个飞行编队只在首次来袭奏一对上行音', (speed) => {
  const { tone, clock, sound } = probe()
  for (const [level, stage] of LEVELS.entries()) {
    for (const [index, { groups }] of stage.waves.entries()) {
      const flyers = groups.filter((g) => enemyProfile(g.kind).layer === 'air')
      if (!flyers.length) continue
      sound.music('battle')
      const game = wave(level + 1, index + 1)
      const first = Math.min(...flyers.map((g) => g.at))
      const last = Math.max(...flyers.map((g) => g.at + g.gap * (g.count - 1)))
      clock.now += 2
      let notes = 0
      const end = Math.max(last + 3, first + speed * 2 * HZ)
      for (let step = 0; step < end; step += 3) {
        const before = advance(game, 3)
        clock.now += 3 / (speed * HZ)
        for (const event of game.drain()) {
          sound.event(event)
          if (event.type === 'boss') sound.music('boss')
        }
        tone.mockClear()
        sound.matchups(game, before)
        if (!tone.mock.calls.length) continue
        expect(game.tick).toBeGreaterThan(first)
        expect(tone.mock.calls.every(([, , pitch, , , , end]) => end && end > pitch)).toBe(true)
        notes += tone.mock.calls.length
      }
      expect(notes, `${stage.name}第${index + 1}波`).toBe(2)
    }
  }
})

test('续玩不为同波后来的露珠医补响', () => {
  const { tone, sound } = probe()
  const resumed = wave(6, 5)
  advance(resumed, 46)
  sound.matchups(resumed, advance(resumed, 112))
  expect(resumed.enemies.filter((e) => e.kind === 'medic')).toHaveLength(2)
  expect(tone).not.toHaveBeenCalled()
})

test('岩甲龟和露珠医混编，飞行提示不缩短物抗到魔抗的间隔，下一波重新听辨', () => {
  const { tone, clock, sound } = probe()
  const mixed = {
    title: '龟队与露珠医',
    groups: [
      { kind: 'turtle' as const, count: 1, at: 30, gap: 1, path: 0 },
      { kind: 'medic' as const, count: 1, at: 42, gap: 1, path: 0 },
    ],
  }
  const game = new Battle({
    ...LEVELS[5],
    gold: 300,
    sites: [
      { x: 215, y: 155 },
      { x: 215, y: 45 },
    ],
    paths: [
      [
        { x: 100, y: 100 },
        { x: 900, y: 100 },
      ],
    ],
    waves: [mixed, mixed],
    breakTicks: 0,
  })
  expect(game.command({ op: 'build', site: 0, kind: 'pod' }).ok).toBe(true)
  expect(game.command({ op: 'build', site: 1, kind: 'volt' }).ok).toBe(true)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  const notes: { pitch: number; at: number }[] = []
  for (let i = 0; i < 24 * HZ && game.phase === 'active'; i++) {
    const before = advance(game, 1)
    clock.now = game.tick / HZ
    for (const event of game.drain()) sound.event(event)
    tone.mockClear()
    sound.matchups(game, before)
    const first = tone.mock.calls[0]
    if (first) notes.push({ pitch: first[2], at: clock.now })
  }
  expect(notes.map((n) => n.pitch)).toEqual([66, 74, 76, 66, 74, 76].map(synth.hz))
  expect(notes[2].at - notes[0].at).toBeGreaterThanOrEqual(2.5)
  expect(notes[5].at - notes[3].at).toBeGreaterThanOrEqual(2.5)
})

test.each(['正常', '静音', '音量归零', '挂起', '暂停'])('蛾王先奏低音，等待期间%s', (mode) => {
  const { tone, clock, sound, settings } = probe()
  const game = wave(10, 10)
  const before = advance(game, 48)
  for (const event of game.drain()) {
    sound.event(event)
    if (event.type === 'boss') sound.music('boss')
  }
  tone.mockClear()
  sound.matchups(game, before)
  clock.now = 0.96
  sound.matchups(game, advance(game, 1))
  expect(tone).not.toHaveBeenCalled()
  if (mode === '静音') sound.configure({ ...settings, sfx: false })
  if (mode === '音量归零') sound.configure({ ...settings, sfxVolume: 0 })
  if (mode === '挂起') sound.suspend()
  if (mode === '暂停') sound.music('silent')
  sound.configure(settings)
  sound.unlock()
  sound.music('boss')
  clock.now = 1.06
  sound.matchups(game, advance(game, 1))
  expect(tone).toHaveBeenCalledTimes(mode === '正常' ? 2 : 0)
})

function attack(enemy: EnemyKind, tower: TowerKind, count = 1) {
  const groups = [{ kind: enemy, count, at: 0, gap: 0, path: 0 }]
  const game = new Battle({
    ...LEVELS[0],
    available: [tower],
    sites: [{ x: 100, y: 180 }],
    paths: [
      [
        { x: 100, y: 100 },
        { x: 1500, y: 100 },
      ],
    ],
    waves: [{ title: '齐射', groups }],
  })
  expect(game.command({ op: 'build', site: 0, kind: tower }).ok).toBe(true)
  expect(game.command({ op: 'launch' }).ok).toBe(true)
  game.step()
  game.drain()
  return game
}

test('爆栗群伤只敲一次木音，连锁遇魔抗时双音收拢，玻璃螯保留独立三音', () => {
  const { tone, sound, clock } = probe()
  const crowd = attack('turtle', 'nut', 36)
  sound.matchups(crowd, advance(crowd, 6))
  expect(crowd.stats.hits).toBe(36)
  expect(tone.mock.calls.map((note) => note[5])).toEqual(['triangle', 'sine'])
  clock.now += 3
  sound.matchups(crowd, advance(crowd, 48))
  expect(crowd.stats.hits).toBe(72)
  expect(tone).toHaveBeenCalledTimes(2)
  tone.mockClear()
  const healers = attack('medic', 'volt', 3)
  sound.matchups(healers, advance(healers, 5))
  expect(healers.stats.hits).toBe(3)
  expect(tone.mock.calls.map((note) => note[6])).toEqual([synth.hz(74), synth.hz(74)])
  tone.mockClear()
  clock.now += 3
  const crab = attack('crab', 'pod')
  const before = advance(crab, 5)
  for (const event of crab.drain()) if (event.type === 'shield') sound.event(event)
  sound.matchups(crab, before)
  expect(tone.mock.calls.map((note) => note[2])).toEqual([86, 81, 74].map(synth.hz))
})

test('护甲、未触发的抗性和旧规则不响，英雄出招与漏怪不被抗性提示覆盖', () => {
  const { tone, sound, clock } = probe()
  for (const game of [attack('snail', 'pod'), attack('medic', 'pod'), attack('turtle', 'bell')]) {
    sound.matchups(game, advance(game, 6))
    expect(game.stats.hits).toBeGreaterThan(0)
  }
  const legacy = wave(6, 5)
  legacy.level.affinities = undefined
  sound.matchups(legacy, advance(legacy, 46))
  expect(tone).not.toHaveBeenCalled()
  for (const cue of ['hero', 'leak']) {
    const game = attack('turtle', 'pod')
    if (cue === 'hero') sound.hero('egg')
    else sound.event({ type: 'leak', x: 0, y: 0 })
    tone.mockClear()
    sound.matchups(game, advance(game, 5))
    expect(game.enemies[0].resistedType).toBe('physical')
    clock.now++
    sound.matchups(game, advance(game, 1))
    expect(tone).not.toHaveBeenCalled()
  }
})
